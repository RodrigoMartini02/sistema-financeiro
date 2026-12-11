import { useState } from 'react';
import { SOLUTION_NAMES } from '../../brand';
import { formatPriceCents, TENDERS_PRICE } from '../../utils/sitePricing';
import { PublicFilm, PublicGallery } from './components/PublicMedia';
import { ProductActions } from './components/ProductActions';

export function TendersPage() {
  const [teamSize, setTeamSize] = useState<number>(TENDERS_PRICE.includedUsers);
  const total = TENDERS_PRICE.baseCents + Math.max(0, teamSize - TENDERS_PRICE.includedUsers) * TENDERS_PRICE.extraUserCents;

  return (
    <>
      <section className="public-tenders">
        <div className="public-wrap public-tenders-opening">
          <div>
            <p className="public-byline">{SOLUTION_NAMES.tenders}</p>
            <h1>Do rastreamento à documentação.</h1>
            <p className="public-lead">Encontre editais do seu ramo, acompanhe contratos de concorrentes e organize os documentos de habilitação da sua empresa.</p>
            <ProductActions solution="tenders" />
          </div>
          <PublicFilm name="licitacoes" label="Visão geral do rastreamento de editais e contratos" />
        </div>
      </section>
      <section className="public-wrap public-split">
        <div>
          <h2>Da busca à participação</h2>
          <ol className="public-tender-steps">
            <li>
              <strong>Rastreie licitações do seu ramo</strong>
              <p>Salve as palavras que descrevem o que sua empresa fornece e acompanhe as novas publicações que atendem aos filtros.</p>
            </li>
            <li>
              <strong>Acompanhe contratos e concorrentes</strong>
              <p>Consulte quem contratou cada fornecedor e quando termina a vigência dos contratos que interessam à equipe.</p>
            </li>
            <li>
              <strong>Prepare a documentação</strong>
              <p>Reúna certidões, contrato social e atestados no Cofre de documentos. Os avisos de vencimento mostram o que precisa ser renovado.</p>
            </li>
          </ol>
        </div>
        <div className="public-sanctions">
          <h3>Consultas de sanções</h3>
          <p>Consulte CEIS, CNEP e CEPIM para a empresa e as pessoas cadastradas no Cofre.</p>
          <PublicGallery solution="tenders" />
        </div>
      </section>
      <section id="preco" className="public-tenders-price">
        <div className="public-wrap public-split">
          <div>
            <h2>Licitações para sua equipe</h2>
            <p>{formatPriceCents(TENDERS_PRICE.baseCents)} por mês para até {TENDERS_PRICE.includedUsers} pessoas. Cada pessoa a mais custa {formatPriceCents(TENDERS_PRICE.extraUserCents)} por mês.</p>
          </div>
          <div className="public-estimate">
            <label htmlFor="tenders-team-size">Pessoas na equipe</label>
            <small id="tenders-price-label">Estimativa mensal</small>
            <input id="tenders-team-size" type="number" min={1} step={1} defaultValue={TENDERS_PRICE.includedUsers}
              aria-describedby="tenders-price-label" onChange={(event) => setTeamSize(event.currentTarget.valueAsNumber)} />
            <output htmlFor="tenders-team-size" aria-live="polite">
              {Number.isSafeInteger(teamSize) && teamSize > 0 && Number.isSafeInteger(total)
                ? <>{formatPriceCents(total)} <small>/mês</small></>
                : <small>Informe uma quantidade inteira a partir de 1.</small>}
            </output>
          </div>
        </div>
      </section>
    </>
  );
}
