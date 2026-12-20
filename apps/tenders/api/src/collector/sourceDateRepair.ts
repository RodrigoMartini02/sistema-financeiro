import { sql } from 'drizzle-orm';
import type { TendersDb } from './database';

// Datas impossíveis gravadas antes do filtro de plausibilidade das fontes municipais (municipalSources:
// pastSourceDay/scheduledSourceDay): erros de digitação na origem, como 3023 ou 0002. O reparo não
// adivinha a data certa; só deixa a data vazia. As mesmas regras da leitura:
//   - data da fonte (edital_fonte.data_fonte): de 1990 até hoje + 366 dias (inclui datas agendadas);
//   - publicação do edital (edital.data_publicacao_pncp): de 1990 até hoje + 7 dias.

export interface ImplausibleSourceDates {
  source: string;
  sourceDates: number;
  publishedDates: number;
}

const badSourceDate = sql`(f.data_fonte < date '1990-01-01' or f.data_fonte > current_date + 366)`;
const badPublishedDate = sql`(e.data_publicacao_pncp < timestamptz '1990-01-01 00:00:00-03'
  or e.data_publicacao_pncp > now() + interval '7 days')`;

/** Quantas datas impossíveis há, por fonte (só leitura). */
export async function findImplausibleSourceDates(db: TendersDb): Promise<ImplausibleSourceDates[]> {
  const result = await db.execute<{ fonte: string; datas_fonte: number; datas_publicacao: number }>(sql`
    select f.fonte,
      count(*) filter (where ${badSourceDate})::int as datas_fonte,
      count(distinct e.id) filter (where ${badPublishedDate})::int as datas_publicacao
    from licitacoes.edital_fonte f
    join licitacoes.edital e on e.id = f.edital_id
    where ${badSourceDate} or ${badPublishedDate}
    group by f.fonte
    order by f.fonte`);
  return result.rows.map((row) => ({ source: row.fonte, sourceDates: row.datas_fonte, publishedDates: row.datas_publicacao }));
}

/** Deixa vazias as datas impossíveis dos editais vindos das fontes municipais. Escreve no banco. */
export async function repairImplausibleSourceDates(db: TendersDb): Promise<{ sourceDates: number; publishedDates: number }> {
  return db.transaction(async (tx) => {
    const published = await tx.execute(sql`
      update licitacoes.edital e set data_publicacao_pncp = null
      where ${badPublishedDate}
        and exists (select 1 from licitacoes.edital_fonte f where f.edital_id = e.id)`);
    const sources = await tx.execute(sql`
      update licitacoes.edital_fonte f set data_fonte = null where ${badSourceDate}`);
    return { sourceDates: sources.rowCount ?? 0, publishedDates: published.rowCount ?? 0 };
  });
}
