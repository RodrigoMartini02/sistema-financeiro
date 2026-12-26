# Plano de Implementação: publicação de contratos sem revarrer o armazém

## Origem

- Arquivo de especificação: diagnóstico da sessão de 26/12/2026, a partir do primeiro lote de TCEs na versão `bd96fa7e2ce8`.
  - Log: `C:\tmp\coletor\logs\tarefas\20261226-115925-11531-FONTE_MUNICIPAL-t1.log`.
  - Execução do lote: 16731.
- Data do planejamento: `2026-12-26`
- Classificação: `backend-only`

## Resumo

O primeiro lote de 25 municípios do TCE-PR levou 48 minutos, e 39 deles foram gastos em uma única publicação no armazém de contratos. Essa publicação alterou 3.544 contratos e gravou 117 arquivos (354 MB). Durante ela, o processo leu mais de 43 GB do disco, para um armazém de cerca de 1 GB.

A causa está em `rewriteActiveDataset`, a etapa que reescreve os contratos vigentes. Para cada parte de vencimento afetada, o código percorre o armazém inteiro duas vezes: uma para contar e outra para gravar. Os vigentes têm uma parte por semana no próximo ano, uma por mês no segundo ano e uma por ano até 10 anos. Os arquivos do armazém estão ordenados por UF e número, não por vencimento, então o DuckDB não consegue pular blocos.

A correção é ler o armazém uma vez só nessa etapa e gravar cada parte a partir de uma tabela temporária com os vigentes das partes afetadas. Os arquivos gerados continuam iguais.

## Escopo

### Dentro do escopo

- Tempo de cada etapa e número de partes reescritas no resumo "Armazém de contratos publicado".
- Reproduzir o problema com o ensaio de volume que já existe (`writerVolume.test.ts`), usando alterações espalhadas por muitas semanas de vencimento.
- `rewriteActiveDataset` com uma única leitura do armazém.
- Testes de equivalência e o ensaio de volume medido antes e depois.
- Parágrafo no README de Licitações.
- Etapa de fornecedor (download dos arquivos de cada parte do R2), só se a medição mostrar que ela pesa.

### Fora do escopo

- Mudar a organização do armazém (ordem dos arquivos ou partes): isso reescreveria todo o acervo.
- Mudar o tamanho do lote dos TCEs (25). A revisão fica para depois da medição em produção.
- Banco de dados, migrations, `.env`, Render e frontend.
- Commit, push, release, registro de tarefas e reinício da fila: cada um com OK próprio do usuário.

## Leitura de contexto

- `/CLAUDE.md`
- `apps/tenders/api/src/contractStore/writer.ts`:
  - `publishChanges`
  - `rewriteSlicedDataset`
  - `rewriteActiveDataset`
  - `writeParts`
  - `writeFile`
  - `currentRows`
  - `openWorkDatabase`
- `apps/tenders/api/src/contractStore/layout.ts`: `activeBandExpression`, `MAX_ROWS_PER_FILE`, `ROW_ORDER`, `PART_KEY`.
- `apps/tenders/api/src/contractStore/writer.test.ts`: 29 testes.
- `apps/tenders/api/src/contractStore/writerVolume.test.ts`: ensaio opcional, ligado com `TENDERS_VOLUME_TESTS=1`. Usa cerca de 2 milhões de contratos e um bucket em disco, sem banco nem rede.
- `apps/tenders/api/src/collector/runContractStore.ts`.
- `apps/tenders/api/src/collector/municipalBatch.ts`.

## Impacto por área

### Frontend

Sem impacto esperado.

### Backend

- `contractStore/writer.ts`:
  - `rewriteActiveDataset` faz uma passada só sobre o armazém atual (`currentRows`: mudanças + `atual_contratos` sem as mudadas).
    - A passada cruza os vigentes com as faixas afetadas (partes existentes e partes novas) e grava o resultado numa tabela temporária, por exemplo `vigentes_afetados`, com o índice da faixa de cada linha.
    - Cada faixa é gravada com `writeParts` a partir dessa tabela.
    - A tabela é apagada no fim, inclusive em caso de erro.
  - Os totais (`count` geral, vigentes e sem vencimento) continuam numa única passada sobre a coluna `vencimento`.
  - Medição: tempo de cada etapa e quantidade de partes reescritas por conjunto, no `PublishSummary` e no log "Armazém de contratos publicado". As etapas são chaves antigas, contratos, fornecedor, vigentes, primeira página e envio/manifesto.
- Fornecedor, condicional à medição: baixar juntos os arquivos de fornecedor afetados, com concorrência limitada, em vez de um por vez dentro do laço.

### Banco de dados

Sem impacto esperado.

Atenção: migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

- Sem env vars novas.
- A tabela temporária usa o banco de trabalho do DuckDB (`<diretório>\trabalho`, com `tempDirectory` e o orçamento de recursos que já existem). É preciso reservar o espaço com `prepareWork` antes de criá-la.
- Para entrar em uso, a correção precisa de nova release no PC, registro das tarefas e reinício da fila, cada passo com OK do usuário.

## Arquivos provavelmente afetados

- `apps/tenders/api/src/contractStore/writer.ts`
- `apps/tenders/api/src/contractStore/writer.test.ts`
- `apps/tenders/api/src/contractStore/writerVolume.test.ts`
- `apps/tenders/api/README.md`

## Estratégia de implementação

1. Medição: registrar o tempo de cada etapa e as partes reescritas no resumo da publicação. Teste unitário com campos novos no resumo.
2. Linha de base: no ensaio de volume, criar um cenário com alterações em muitas semanas de vencimento (centenas a milhares de contratos). Rodar com `TENDERS_VOLUME_TESTS=1` e registrar o tempo e os bytes lidos, se a medição permitir.
3. Correção em `rewriteActiveDataset`: uma passada em tabela temporária e cada faixa a partir dela. Manter as faixas, partes novas, limites de linhas e ordem (`ROW_ORDER.vigentes`).
4. Teste de equivalência: publicação com alterações espalhadas por muitas semanas e meses, incluindo a virada do dia. Conferir que:
   - os vigentes regravados têm exatamente os contratos esperados;
   - as partes não afetadas são reaproveitadas;
   - o banco de trabalho fica vazio entre publicações.
5. Rodar o ensaio de volume de novo e comparar com a linha de base.
6. Avaliar a etapa de fornecedor pelos números da medição. Se pesar, otimizar o download e testar. Senão, registrar no README que ficou fora.
7. README com a mudança e os números medidos.
8. Validação: `tsc --noEmit` e a suíte completa da API de Licitações.

## Regras de negócio identificadas

- Um contrato vigente (vencimento a partir do dia da publicação) aparece em exatamente uma parte de `vigentes`, pela faixa de vencimento e pela chave.
- Partes sem contrato alterado são reaproveitadas como estão.
- Na virada do dia, contratos vencidos saem da origem, e uma mudança de granularidade (semana, mês ou ano) atinge a origem e o destino.
- Nenhum arquivo passa do limite de linhas do conjunto (30 mil nos vigentes).

## Regras multi-tenant e segurança

- O armazém guarda dados públicos de contratos, sem dado de conta. Não há impacto multi-tenant.
- Chaves do R2 e credenciais não aparecem nos logs novos de medição, que levam só tempos e contagens.

## Validações necessárias

- Reservar espaço com `prepareWork` antes da tabela temporária, com uma estimativa baseada nas partes afetadas.
- Apagar a tabela temporária no `finally`.

## Testes necessários

### Frontend

- Nenhum.

### Backend

- Os 29 testes de `writer.test.ts` passam sem mudança de expectativa.
- Teste novo: alterações em muitas semanas e meses de vencimento, com conteúdo e reaproveitamento de partes corretos.
- Teste novo: virada do dia com o mesmo resultado de antes.
- Resumo da publicação com o tempo de cada etapa e as partes reescritas.
- Ensaio de volume (opcional) antes e depois, com os números no README.

### E2E

- Não aplicável.

## Comandos de validação sugeridos

```bash
# em apps/tenders/api, com o Node 22 na frente do PATH
node ./node_modules/typescript/bin/tsc --noEmit -p .
node --import tsx --test src/contractStore/writer.test.ts
TENDERS_VOLUME_TESTS=1 node --import tsx --test src/contractStore/writerVolume.test.ts
node ./node_modules/tsx/dist/cli.mjs --test 'src/*.test.ts' 'src/**/*.test.ts'
```

## Riscos e pontos de atenção

- Correção dos vigentes: um erro tira ou duplica contratos da lista de vencimentos. A mitigação são os testes de equivalência e o ensaio comparando o conteúdo.
- Tamanho da tabela temporária: na virada do dia, muitas partes podem ser afetadas, e a tabela pode chegar a centenas de MB. O DuckDB despeja no disco dentro do orçamento, e ainda assim é uma leitura no lugar de dezenas.
- O gravador é comum às publicações de contratos do PNCP, dos TCEs e dos diários. Um defeito afetaria todas, por isso a suíte do gravador precisa passar inteira.
- O ensaio de volume demora (timeout de 5 min) e roda só localmente.

## Perguntas em aberto

Nenhuma pergunta em aberto identificada.

## Critérios de aceite do plano

- No ensaio de volume com alterações espalhadas, a etapa dos vigentes lê o armazém uma vez e fica bem mais rápida que a linha de base.
- Os testes atuais e os novos passam, e `tsc --noEmit` também.
- O resumo da publicação mostra o tempo de cada etapa e as partes reescritas.
- Em produção, depois da release, o próximo lote de TCEs mostra uma publicação de poucos minutos.

## Observações para a skill implementar

- Usar este plano como fonte principal de contexto.
- Trabalhar no worktree `C:\tmp\coletor\worktrees\repo-coleta-estruturada`, branch `feat/R/coleta-estruturada`, atualizada com o `origin/main` antes de começar.
- Não executar migrations nem alterar `.env`.
- Não fazer commit, push, release, registro de tarefas ou reinício da fila sem OK explícito.
- Manter a saída do gravador idêntica: mudar como as partes são calculadas, não o que elas contêm.
