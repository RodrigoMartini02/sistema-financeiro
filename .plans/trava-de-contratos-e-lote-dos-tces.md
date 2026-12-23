# Plano de Implementação: trava de contratos e publicação em lote nos TCEs

## Origem

- Especificação: diagnóstico da conversa de 23/12/2026, com logs da rodada de 22/12 (das 1h07 às 21h07) e os logs por
  tarefa em `C:\tmp\coletor\logs\tarefas`.
- Data do planejamento: 2026-12-23
- Classificação: `backend-only` (executor da fila, coletor de TCE e registro de execuções). Sem frontend e sem
  migration.

## Resumo

Na rodada de 22/12 (20 h), a fila iniciou 1.655 tarefas `FONTE_MUNICIPAL`. Só 129 foram concluídas e 1.398 (85%)
foram adiadas por "coleta já em execução": 1.163 pela trava de contratos e 242 pela trava de editais, contadas pelos
logs. A vazão foi de cerca de 6,5 municípios por hora, e restam cerca de 9.200.

Causas:

1. **Disputa.** Cada parte de um job de TCE exige uma trava global: os editais a `collection` e os contratos a
   `contracts`. Elas tropeçam nos contratos do PNCP (`PNCP_CONTRATOS`) e nas publicações de diários, que rodam ao lado.
   Correção na implementação: os grupos exclusivos já incluem o próprio tipo, então só um TCE roda por vez desde antes.
   Os TCEs não colidiam entre si, e o `perKind` previsto abaixo ficou dispensável e não foi feito. Quem perde é adiado 15 min e, na volta, coleta de novo os editais
   do município. Nas 20 h, os TCEs seguraram a trava de contratos por cerca de 5,4 h, e ela passou boa parte do resto
   do tempo ociosa.
2. **Custo fixo por município.** Cada município publica de novo o armazém de contratos no R2. Na medição, isso levou
   de 74 a 282 s e gravou de 9 a 109 MB, até com 1 contrato alterado. Um job de 828 contratos publicou em 55 s.
3. **Termos do PNCP.** Em 22/12, das 18h às 21h, a API principal do PNCP recusou conexões na consulta de termos. Isso
   custou até 2 min por job, com a trava ocupada (`refreshDueMunicipalRecords`, 4 tentativas por contrato).

A correção:

- **Fase 1:** acaba com a disputa (fila em vez de colisão).
- **Fase 2:** publica um lote de até 25 municípios da mesma fonte numa única publicação do armazém.

## Escopo

### Dentro do escopo

- Um grupo exclusivo novo, `[PNCP_CONTRATOS, FONTE_MUNICIPAL]`. O limite por tipo era redundante: os grupos já
  seguram um TCE por vez.
- Espera pela trava no `municipal-history` e no lote, conferindo a cada 15 s, por até 10 min, antes do código 75.
- Termos do PNCP pulados no resto do job depois de uma falha de conexão esgotada.
- Ciclo do registro de execução extraído de `withCollectionRun`, que continua com o mesmo comportamento.
- `runMunicipalContractsBatch` e o comando `municipal-batch --windows a,b,c`.
- Reserva em lote no executor: tarefa principal mais até 24 da mesma fonte, já vencidas, com o fechamento de cada
  tarefa como hoje.
- README e testes.

### Fora do escopo

- A queda nativa 0xC0000409.
- O SIGPub de MG que volta inconclusivo.
- O PNCP no Render (`.plans/pncp-no-render-e-acervo-na-fila.md`).
- A migration 0036, de outra sessão.
- Mudar a regra de quais municípios e anos são planejados (`jobPlanner.ts`).
- Mudar o formato do armazém de contratos ou o `RunContractStore`, além de usá-lo para mais de um município.

## Leitura de contexto

- `src/collector/jobRunner.ts`:
  - `defaultRunnerLimits`: `exclusiveGroups` = [[PNCP_DIARIA, FONTE_MUNICIPAL], [PNCP_CONTRATOS, DIARIO_PUBLICACAO]],
    `defaultPerSource: 2`;
  - `availableKinds`, `saturatedSources`, `execute` (batimento, conclusão, adiamento, fonte fora do ar, falha).
- `src/collector/jobQueue.ts`: `reserveCollectionJob` (FOR UPDATE SKIP LOCKED), `completeCollectionJob`,
  `deferCollectionJob`, `failCollectionJob`, `deferCollectionSource`.
- `src/collector/jobCommands.ts`:
  - `FONTE_MUNICIPAL` roda `cli.ts municipal-history --window W --dataset notices` e depois `--dataset contracts`;
  - os códigos 75 (adiado) e 69 (fonte fora do ar);
  - `childCommandHandler` e `jobCoverage`.
- `src/collector/cli.ts`: `municipal-history`, `deferredByBusyLock`, `SOURCE_UNAVAILABLE_EXIT_CODE`, `stoppedBySourceOutage`.
- `src/collector/runs.ts`: `withCollectionRun` (trava `pg_try_advisory_lock`, `runRecords.start` e `finish`,
  `RunTally`, `RunArchive`).
- `src/collector/municipalRuns.ts`:
  - `runMunicipalHistory`: trava por dataset, `RunContractStore.open`, `store.publish(archive, complete)`, depois
    `refreshDueMunicipalRecords`;
  - `readMunicipalHistoryQueue`.
- `src/collector/municipalProgress.ts`: o progresso por município sai das execuções (detalhes `window`, `dataset`,
  `completed`). Por isso cada município continua com execução própria.
- `src/collector/municipalRecordRuns.ts`: `refreshDueMunicipalRecords` (até 8 registros e 120 s;
  `fetchContractTerms` na API principal).
- `src/collector/runContractStore.ts`: `open`, `publish`, `close`, `writer.upsert`.
- `src/collector/dailyRoutine.ts`: `runWaitingForLock` (espera de 1 min por até 30 min), referência para a espera
  nova.

## Impacto por área

### Frontend

Sem impacto esperado.

### Backend

Fase 1:

1. `RunnerLimits.perKind?: Partial<Record<CollectionJobKind, number>>`, com padrão `{ FONTE_MUNICIPAL: 1 }`.
   `availableKinds` exclui o tipo que já está no seu limite. O grupo exclusivo `[PNCP_CONTRATOS, FONTE_MUNICIPAL]` é
   acrescentado aos grupos atuais.
2. Espera pela trava:
   - função `waitForCollectorLock(run, { intervalMs: 15_000, maxMs: 10 * 60_000, now, pause })`, testável com relógio
     falso. Repete enquanto `run()` devolver `skipped` com `COLLECTOR_LOCK_BUSY`;
   - `municipal-history` ganha `--lock-wait-minutes N` (0 = comportamento atual);
   - `jobCommands` passa `--lock-wait-minutes 10`;
   - a espera vai ao log uma vez por minuto, no máximo.
3. Em `refreshDueMunicipalRecords`, depois de um `fetchContractTerms` que falhe com erro de conexão ou tempo
   esgotado, os termos dos candidatos restantes são pulados:
   - `tally.addDetailCount('municipalTermsSkipped', n)`;
   - os registros continuam sendo revisados pelas outras fontes, como hoje quando o termo falha.

Fase 2:

4. `runs.ts`:
   - `openRunRecord(context, type, options)` devolve `{ runId, tally, archive, finish(error?) }`, com o mesmo log,
     a mesma regravação na queda do banco e os mesmos detalhes de arquivo e recursos de hoje;
   - `withCollectionRun` = trava + `openRunRecord` + `work` + `finish`;
   - os testes atuais de `withCollectionRun` passam sem mudança.
5. `municipalRuns.ts`:
   - o miolo de contratos de um município (leitura da fonte, `accept`, `findMunicipalContractMatches`, arquivo bruto,
     `writer.upsert`) vira `collectMunicipalContracts(context, window, store, tally, archive, deadlineAt)`;
   - `runMunicipalHistory` usa esse miolo, com o mesmo comportamento.
6. `runMunicipalContractsBatch(context, windows, { deadlineAt, lockWaitMs })`:
   1. Pega `COLLECTOR_LOCK_KEYS.contracts` uma vez, com espera. Se a trava continuar ocupada, todas as janelas saem
      como `deferred`.
   2. Abre uma execução do lote (`MANUAL`, detalhes `{ batch: true, windows: [...] }`), dona do `RunContractStore`.
   3. Para cada janela:
      - abre `openRunRecord` com os detalhes `window`, `dataset: 'contracts'` e `coverage: 'municipal'`, como hoje;
      - chama `collectMunicipalContracts`.
      Se a fonte cair (mesmo critério de `stoppedBySourceOutage`), a janela atual e as restantes saem como
      `source-unavailable`. Com uma falha só da janela, só ela sai como `failed`.
   4. Faz `store.publish` uma vez.
   5. Fecha as execuções das janelas lidas por inteiro como concluídas (`completed` true, com a mesma regra de
      `complete()` de hoje). Se a publicação falhar, todas as janelas lidas saem como `failed` (admite nova tentativa).
   6. Roda `refreshDueMunicipalRecords` uma vez, no `writer` do lote, e fecha o lote.
   7. Devolve `Map<chave da janela, 'completed' | 'failed' | 'deferred' | 'source-unavailable'>` e o motivo.
7. `cli.ts`: comando `municipal-batch --windows fonte:IBGE:ano[:agência],... [--lock-wait-minutes N]`.
   - Todas as janelas devem ser da mesma fonte, até 25.
   - Para cada janela, primeiro os editais, com `runMunicipalHistory(..., 'notices')`, na execução própria e com a
     espera da trava de editais. Uma janela com editais em falha fica fora dos contratos. A fonte `tce-ma-sacop` só
     tem editais.
   - Depois, os contratos do lote.
   - Uma linha JSON por janela: `{"level":"info","msg":"janela do lote","window":"...","result":"...","reason":"..."}`.
   - Código 0 quando o lote foi processado (os resultados vão nas linhas). Erro de uso ou de ambiente sai com 1.
8. Executor em lote (`jobRunner.ts`, `jobQueue.ts`):
   - `reserveCollectionJobs(db, { worker, now, kind, source, limit, excludeIds })` reserva tarefas vencidas da mesma
     fonte, com `SKIP LOCKED`;
   - o tratador pode declarar `batch: { size, run(jobs, ctx) => Promise<Map<jobId, JobBatchResult>> }`;
   - o executor reserva a tarefa principal como hoje e, quando o tratador tem lote, as companheiras;
   - cada tarefa tem batimento e fechamento próprios. O trecho de fechamento de `execute` (concluída, perdida,
     fonte fora do ar com `deferCollectionSource`, adiada, falha) vira uma função comum, usada pelo caminho atual e
     pelo lote.
9. `jobCommands.ts`:
   - tratador em lote para `FONTE_MUNICIPAL` (tamanho 25), que roda `municipal-batch` com as janelas das tarefas e um
     log por lote no diretório de logs de tarefa;
   - cada linha vira o resultado da tarefa: `completed` → conclusão com `jobCoverage`; `deferred` → `DeferredJobError`;
     `source-unavailable` → `SourceUnavailableJobError`; `failed` → `Error`;
   - tarefa sem linha (o filho caiu) → falha que admite nova tentativa, com o código e o fim do log;
   - os demais tipos ficam como estão.

### Banco de dados

Sem impacto esperado. Sem migration: o lote usa `FONTE_MUNICIPAL` e as colunas atuais de `coleta_tarefa` e
`coleta_execucao`.

Atenção: migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar
apontando para produção.

### Infra/Deploy (PC)

- Nenhuma variável nova obrigatória.
- Para valer: nova versão publicada (`publish-collector-release.ps1`), tarefas registradas de novo e a fila
  reiniciada. Uma rodada em curso só muda de versão quando a fila reinicia: pelo watcher, ou quando a rodada antiga
  cai e o supervisor a religa. Cada passo precisa do OK do usuário.

## Arquivos provavelmente afetados

- `apps/tenders/api/src/collector/jobRunner.ts`
- `apps/tenders/api/src/collector/jobQueue.ts`
- `apps/tenders/api/src/collector/jobCommands.ts`
- `apps/tenders/api/src/collector/cli.ts`
- `apps/tenders/api/src/collector/runs.ts`
- `apps/tenders/api/src/collector/municipalRuns.ts`
- `apps/tenders/api/src/collector/municipalRecordRuns.ts`
- um módulo pequeno novo para a espera pela trava (ou dentro de `runs.ts`)
- testes: `jobRunner.test.ts` (ou o existente do executor), `jobCommands.test.ts`, `cli.test.ts`,
  `jobQueue.db.test.ts`, `municipalRuns*.test.ts` e os testes de banco dos contratos municipais
- `apps/tenders/api/README.md`

## Estratégia de implementação

Commit 1 (fase 1):

1. `perKind` e o grupo exclusivo novo, com testes de `availableKinds`.
2. `waitForCollectorLock` e `--lock-wait-minutes`. `jobCommands` passa 10 min. Testes com relógio falso e de parse.
3. Termos pulados depois de falha de conexão, com teste unitário usando um cliente de termos falso.
4. README (seção da fila) e validação: checagem de tipos e os testes da API.

Commit 2 (fase 2):

5. `openRunRecord`, com `withCollectionRun` por cima. Os testes atuais passam.
6. `collectMunicipalContracts`, com `runMunicipalHistory` por cima. Os testes atuais passam.
7. `runMunicipalContractsBatch`, com teste de banco: dois municípios, uma revisão publicada, duas execuções
   concluídas e progresso por município conferido em `readMunicipalProgress`.
8. Comando `municipal-batch` (parse, mesma fonte, limite de 25, linhas JSON).
9. `reserveCollectionJobs` (teste de banco: mesma fonte, só vencidas, limite, sem roubar reservas de outro executor)
   e o fechamento comum em `jobRunner`.
10. Tratador em lote de `FONTE_MUNICIPAL` e conversão das linhas, com testes unitários dos quatro resultados e da
    tarefa sem linha.
11. README e validação completa: checagem de tipos, todos os testes da API e o dry-run de
    `run-collector-on-pc.ps1 -Mode queue`.

## Regras de negócio identificadas

- O progresso continua por município: cada município tem uma execução própria de editais e outra de contratos, como
  hoje. O lote só divide a trava e a publicação.
- Um município só é dado como concluído depois que a publicação do armazém com os contratos dele é confirmada.
- Adiamento por trava ocupada ou fonte fora do ar não gasta tentativa, como hoje.
- Um lote nunca mistura fontes: a fonte fora do ar adia o resto do lote e põe a fonte em espera.

## Regras multi-tenant e segurança

- Não envolve dados de conta: só a coleta pública. As linhas JSON do lote não levam URL do banco nem segredos.
- O CNPJ e o CPF de fornecedores continuam passando por `scrubSupplierDocument` antes de ir ao R2, também no lote.

## Validações necessárias

- `--windows`: de 1 a 25 janelas válidas (`fonte:IBGE:ano[:agência]`), todas da mesma fonte e sem repetidas.
- `--lock-wait-minutes`: inteiro de 0 a 60.
- `perKind`: inteiro positivo por tipo.

## Testes necessários

### Backend

- `availableKinds` com `perKind` e com o grupo novo.
- `waitForCollectorLock`: consegue na segunda tentativa; desiste no prazo; não espera quando o motivo não é a trava.
- Termos pulados depois de uma falha de conexão; nenhum termo pulado quando a falha é de outro tipo.
- Parse de `municipal-batch` e de `--lock-wait-minutes`.
- Conversão das linhas do lote nos resultados das tarefas, incluindo a tarefa sem linha.
- Banco: `reserveCollectionJobs`; fechamento por tarefa no lote; `runMunicipalContractsBatch` com uma publicação para
  dois municípios; `withCollectionRun` e `runMunicipalHistory` inalterados.

### E2E

Não se aplica. Conferência depois da publicação: ver nos logs `municipal-batch`, uma publicação do armazém por lote e
a vazão por hora.

## Comandos de validação sugeridos

```bash
node ./node_modules/typescript/bin/tsc --noEmit -p apps/tenders/api
npm --prefix apps/tenders/api test
powershell -NoProfile -ExecutionPolicy Bypass -File apps/tenders/api/scripts/run-collector-on-pc.ps1 -Mode queue -DryRun
```

## Riscos e pontos de atenção

- **Refatoração no centro do coletor** (registro de execuções, executor e contratos municipais). Mitigação: as
  funções antigas continuam por cima das novas, os testes atuais rodam sem mudança e o lote entra num commit separado.
- **Uma falha de publicação derruba o lote inteiro** (até 25 tarefas), que volta para nova tentativa.
- **Memória:** o lote junta mais contratos antes de publicar. A execução do lote registra o pico; se passar do
  orçamento, o `RunContractStore` já interrompe com `canContinue`, e as janelas restantes saem como `deferred`.
- **Prazo do supervisor** (30 min sem batimento): o batimento de cada tarefa do lote segue a saída do processo filho,
  como hoje. Um lote demorado precisa continuar escrevendo no log (a coleta e a publicação já registram o andamento).
- **Contratos do PNCP esperam o TCE em andamento** por causa do grupo exclusivo, no máximo um lote. A prioridade 10 os
  põe na frente do próximo TCE.
- Se a fase 2 empacar, a fase 1 pode subir sozinha (commit 1).
- Push, publicação da versão, novo registro das tarefas e reinício da fila: cada um com OK explícito.

## Perguntas em aberto

Nenhuma pergunta em aberto identificada.

## Critérios de aceite do plano

- No máximo uma tarefa `FONTE_MUNICIPAL` (ou um lote) roda por vez, e nunca junto de `PNCP_CONTRATOS`.
- Uma trava de contratos ocupada por pouco tempo é esperada, sem adiar a tarefa.
- Um lote de municípios da mesma fonte gera uma publicação do armazém e uma execução de contratos por município.
- O progresso por município (`readMunicipalProgress`) e o mapa de cobertura continuam corretos.
- Checagem de tipos e testes passam. Nos logs depois da troca, a vazão de municípios por hora sobe e os adiamentos
  por trava caem.

## Observações para a skill implementar

- Usar este plano como fonte principal.
- Não executar migrations. Não alterar `collector.env` nem o Render.
- Editar arquivos com o helper que preserva CRLF e commitar com `git commit -F`.
- Dois commits: fase 1 e fase 2.
- Push, publicação da versão, novo registro das tarefas e reinício da fila: cada um com OK explícito.
