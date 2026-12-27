# Plano de Implementação: tarefas duplicadas no lote municipal

## Origem

- Arquivo de especificação: achado de 27/12/2026 (conversa), só leitura no banco de produção
- Data do planejamento: `2026-12-27`
- Classificação: `backend-only` (coletor de Licitações; sem migration)

## Resumo

O tratador do `municipal-batch` ([jobCommands.ts:324-371](../apps/tenders/api/src/collector/jobCommands.ts)) guarda uma só tarefa por janela (`byWindow`). Quando duas tarefas FONTE_MUNICIPAL do mesmo lote resolvem para a mesma janela, só a última recebe o resultado; a outra cai em "O lote terminou sem resultado para esta tarefa." ([jobRunner.ts:432](../apps/tenders/api/src/collector/jobRunner.ts)) e gasta tentativa. Isso acontece com as rodadas semanais do ano corrente: a de uma semana ainda aberta (retentando) encontra a da semana seguinte, com outra chave (`day=`), no mesmo lote.

Caso real: São Luís 2111300/2026, tarefas 15659 (`day=2026-12-14`) e 89585 (`day=2026-12-21`) no mesmo lote; a leitura concluiu (execuções 21811 e 21829), a 89585 concluiu e a 15659 terminou FALHOU na 5ª tentativa sem erro real. Das 9 tarefas FALHOU com esse erro em 27/12 (tce-ma 1, tce-pr 4, tce-rj 3, tce-rn 1), só a 15659 é o caso puro; nas outras 8 a irmã também falhou por erro de leitura da fonte, e a duplicata só fez as duas gastarem tentativas juntas. Nenhum par duplicado aberto em 27/12.

A correção tem duas partes: (1) no lote, todas as tarefas da mesma janela recebem o mesmo resultado; (2) no plano, a rodada semanal nova não entra na fila enquanto a anterior da mesma janela estiver aberta.

## Escopo

### Dentro do escopo

- Lote: `byWindow` guarda uma lista de tarefas por janela; a janela vai uma vez no `--windows`; cada tarefa recebe o próprio `municipalBatchItem`.
- Plano: leitura das tarefas abertas de FONTE_MUNICIPAL e filtro que tira do plano a rodada do ano corrente cuja janela já tem tarefa aberta com outra chave.
- Log de quantas rodadas o plano deixou de enfileirar.
- Testes do lote, do filtro e da leitura de banco (pulada sem banco de teste).
- Uma linha no README de Licitações.

### Fora do escopo

- Falhas de leitura do TCE-PR, TCE-RJ e TCE-RN (as 8 duplas com erro real).
- Devolver à fila as 9 tarefas FALHOU (a 15659 já tem os dados; as outras falhariam pelo erro da fonte).
- Editais do TCE-MA sem `objeto` (2100105/2022, tarefa 14551).
- Rodadas diárias de diários e do PNCP (não usam o lote municipal).
- Apagar ou fechar tarefas duplicadas existentes (nenhuma aberta).

## Leitura de contexto

- `/AGENT.md`
- `CLAUDE.md`
- `apps/tenders/api/src/collector/jobCommands.ts` (tratador do lote, `municipalJobWindow`, `jobCoverage`, `municipalBatchItem`)
- `apps/tenders/api/src/collector/jobRunner.ts` (`executeBatch`, reserva das companheiras)
- `apps/tenders/api/src/collector/jobQueue.ts` (`enqueueCollectionJobs`, `reserveCollectionJobs`, chaves)
- `apps/tenders/api/src/collector/jobPlanner.ts` (`plannedCollectionJobs`, `weekStart`)
- `apps/tenders/api/src/collector/queueCli.ts` (`planQueue`, `onNewDay`)
- `apps/tenders/api/src/collector/municipalBatch.test.ts`, `jobRunner.test.ts`, `jobQueue.db.test.ts`

## Impacto por área

### Frontend

Sem impacto esperado.

### Backend

- `municipalBatchHandler`: `byWindow: Map<string, CollectionJob[]>`; erro de recorte incompleto continua por tarefa; o comando recebe `[...byWindow.keys()]`; no fim, cada tarefa da lista recebe `municipalBatchItem(job, lines.get(window), childError, details, logPath)`. `municipalBatchItem` não muda (a cobertura sai de cada tarefa).
- `jobQueue.ts`: `openCollectionJobs(db, kind)` em Drizzle — `key`, `source`, `slice` das tarefas em PENDENTE, AGUARDANDO ou EXECUTANDO do tipo pedido.
- `jobPlanner.ts`: função pura `withoutOpenMunicipalRounds(planned, open)` — tira do plano a tarefa FONTE_MUNICIPAL com `slice.day` (ano corrente) quando existe tarefa aberta da mesma janela (fonte, município, ano, órgão) com chave diferente. A comparação usa chave local, sem `municipalJobWindow` (que lança em recorte incompleto). Anos fechados (sem `day`) e outros tipos passam sem mudança.
- `queueCli.ts` (`planQueue`): ler as abertas com `withDbRetry`, filtrar, enfileirar; o log "fila planejada" ganha `skippedOpenRounds`. Vale para o plano da partida e para o `onNewDay`.
- Sem rota, permissão ou dado de conta envolvido.

### Banco de dados

Sem impacto esperado no schema. Uma leitura a mais por plano em `licitacoes.coleta_tarefa` (tarefas abertas de FONTE_MUNICIPAL, cerca de 9 mil linhas em 27/12).

Atenção: migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

- Sem env var nova e sem mudança no Render ou no `collector.env`.
- Vale no PC só depois de publicar uma release nova do coletor (`publish-collector-release.ps1`) e registrar as tarefas do Windows (`register-collection-tasks.ps1`), cada passo com OK do usuário.

## Arquivos provavelmente afetados

- `apps/tenders/api/src/collector/jobCommands.ts`
- `apps/tenders/api/src/collector/jobQueue.ts`
- `apps/tenders/api/src/collector/jobPlanner.ts`
- `apps/tenders/api/src/collector/queueCli.ts`
- `apps/tenders/api/src/collector/municipalBatch.test.ts`
- `apps/tenders/api/src/collector/jobRunner.test.ts`
- `apps/tenders/api/src/collector/jobQueue.db.test.ts`
- `apps/tenders/api/README.md`

## Estratégia de implementação

1. `jobCommands.ts`: trocar `byWindow` por mapa de listas; manter a ordem da primeira ocorrência de cada janela; distribuir o resultado da linha (ou o erro do filho, ou "sem resultado para o município") para todas as tarefas da janela; ajustar o comentário do tratador.
2. `jobQueue.ts`: adicionar `openCollectionJobs(db, kind)` em Drizzle, reaproveitando os estados abertos (`RESERVABLE_STATES` mais `EXECUTANDO`).
3. `jobPlanner.ts`: adicionar `withoutOpenMunicipalRounds(planned, open)`, com chave local de janela e retorno do plano filtrado e da contagem do que saiu.
4. `queueCli.ts`: em `planQueue`, ler as abertas com `withDbRetry`, filtrar antes de `enqueueCollectionJobs` e incluir `skippedOpenRounds` no log.
5. Testes (seção abaixo).
6. README de Licitações: uma linha dizendo que a rodada semanal do ano corrente espera a anterior da mesma janela fechar.
7. Rodar typecheck e suíte da API.

## Regras de negócio identificadas

- Tarefas da mesma janela no mesmo lote fecham com o mesmo resultado (concluída, adiada, fonte fora do ar ou falha).
- A janela é fonte, município, ano e, quando existe, órgão (TCE-RN).
- A rodada semanal do ano corrente não entra na fila enquanto houver tarefa aberta da mesma janela com outra chave.
- O histórico dos anos fechados e as rodadas de PNCP e diários seguem como hoje.
- Planejar de novo continua seguro: chave repetida segue ignorada pelo `onConflictDoNothing`.

## Regras multi-tenant e segurança

- Sem dados de conta: a fila da coleta é global e não tem `conta_id`.
- Logs sem dados de banco nem segredos; só contagens.
- Nenhuma escrita nova no banco além do enfileiramento que já existe.

## Validações necessárias

- O filtro ignora tarefas abertas com recorte incompleto (sem município ou ano) em vez de lançar.
- O filtro só considera tarefas FONTE_MUNICIPAL.
- Tarefa aberta com a mesma chave da planejada não tira outra tarefa do plano.

## Testes necessários

### Frontend

- Não aplicável.

### Backend

- Lote, `municipalBatch.test.ts`:
  - duas tarefas da mesma janela (`day` 14/12 e 21/12) → janela uma vez no `--windows`, as duas `ok` com os mesmos `runIds` e a cobertura do município;
  - janela duplicada com `failed` e com `deferred` → as duas recebem o mesmo tipo de erro;
  - janela duplicada sem linha → as duas recebem o erro do filho ou "sem resultado para o município";
  - o teste atual continua passando sem mudança.
- Plano, junto dos testes do planejador em `jobRunner.test.ts`:
  - rodada aberta de 14/12 → a de 21/12 da mesma janela sai do plano e conta em `skippedOpenRounds`;
  - órgão diferente (TCE-RN) não bloqueia;
  - outro ano não bloqueia;
  - anos fechados e outros tipos continuam no plano;
  - tarefa aberta com a mesma chave não tira nada além dela;
  - recorte incompleto na lista aberta é ignorado.
- Banco, `jobQueue.db.test.ts`: `openCollectionJobs` devolve só as abertas do tipo pedido (pulado sem banco de teste).

### E2E

- Não aplicável.

## Comandos de validação sugeridos

```bash
export PATH="/c/tmp/coletor/node-v22.17.0/node-v22.17.0-win-x64:$PATH"
cd apps/tenders/api
node ./node_modules/typescript/bin/tsc --noEmit -p .
node ./node_modules/tsx/dist/cli.mjs --test 'src/*.test.ts' 'src/**/*.test.ts'
```

## Riscos e pontos de atenção

- Se a rodada antiga concluir no meio da semana, o plano do dia seguinte enfileira a da semana e a janela é lida de novo. Hoje isso já ocorre desde segunda-feira; registrar no README.
- Com a fonte falhando por muito tempo, a rodada nova espera a antiga esgotar as 5 tentativas (comportamento desejado).
- Tarefa que fecha enquanto o plano roda: a rodada nova entra no próximo plano (dia seguinte).
- Uma consulta a mais por plano (cerca de 9 mil linhas), uma vez por dia.
- Uma falha da janela continua gastando tentativa de todas as tarefas dela, como hoje.

## Perguntas em aberto

Nenhuma pergunta em aberto identificada.

## Critérios de aceite do plano

- Duas tarefas da mesma janela no lote terminam com o mesmo resultado; nenhuma recebe "O lote terminou sem resultado para esta tarefa." por causa da outra.
- A rodada semanal não entra na fila com a anterior da mesma janela aberta; anos fechados e outras fontes seguem como hoje.
- Typecheck e suíte da API passam.

## Observações para a skill implementar

- Trabalhar no worktree `C:\tmp\coletor\worktrees\repo-coleta-estruturada`, a partir da `main` atualizada, em branch `fix/R/lote-municipal-tarefas-duplicadas`.
- Não executar migrations e não escrever no banco de produção.
- Não alterar `.env`, `collector.env` nem o Render.
- Seguir `/AGENT.md`: Drizzle na leitura nova, sem `any`, sem strings mágicas novas de domínio.
- Não fazer commit, push nem publicar release; isso fica para `/finalizar` e confirmações seguintes.
