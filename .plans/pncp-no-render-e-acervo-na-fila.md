# Plano de Implementação: PNCP diário no Render e carga retroativa na fila do PC

## Origem

- Arquivo de especificação: conversa de 21/12/2026 (diagnóstico da fila única após `b54e2d00`)
- Data do planejamento: `2026-12-21`
- Classificação: `backend + database` com `infra/deploy` (Cron Job do Render)

## Resumo

A coleta diária do PNCP (editais, contratos, lembretes, avisos, ciclo federal, reparo de contratos e a varredura de domingo) volta para o Cron Job do Render, uma vez por dia às 06:00 de Brasília, sem depender do PC ligado. As cargas retroativas (editais, contratos, federais e vencedores) saem da rotina diária e viram um tipo próprio na fila do PC, de prioridade baixa e com tempo máximo por rodada.

Motivo: medido em 21/12, o PNCP em si é rápido (editais novos: média 12 min, máx. 36; contratos novos: média 10 min, máx. 136), mas a tarefa `PNCP_DIARIA` / `PNCP_CONTRATOS` roda horas porque as cargas retroativas de contratos e federais usam todo o tempo restante da rotina (prazo de 690 min). Enquanto isso a trava de coleta fica ocupada e os TCEs municipais não andam (2 de ~10.560 tarefas concluídas desde 20/12 13:38). Nenhum dia de PNCP concluiu pela fila até agora.

## Escopo

### Dentro do escopo

- Partes novas do `daily-jobs`: `acervo` e `pncp`; redefinição de `editais` e `contratos` sem as cargas retroativas.
- Tempo máximo da parte `acervo` por rodada (padrão 120 min, configurável).
- Tipo de fila `PNCP_ACERVO` (fonte `pncp-acervo`) e migration 0041 ampliando `coleta_tarefa_tipo_check` (revisão de 27/12/2026: a 0034 deste plano foi ocupada por `0034_drop_sanctions.sql`; 0041 era a próxima livre, conferir de novo ao implementar).
- Interruptor `TENDERS_COLLECTOR_PNCP_DAILY=render` (parâmetro do `run-collector-on-pc.ps1`) que faz o PC deixar de planejar `PNCP_DIARIA` e `PNCP_CONTRATOS`.
- Supervisor medindo o atraso do PNCP pelas execuções (`coleta_execucao`), não só pelas tarefas da fila.
- README: comando, horário e variáveis do Cron, ordem da troca e rollback.
- Testes.

### Fora do escopo

- Queda nativa (0xC0000409) dos contratos no PC.
- Vazão e erros dos TCEs municipais (TCE-RJ, TCE-PE).
- Colisão da chave de trava `7274006` (diaryArchives × contractNotifications).
- Executar no Render pelo agente: a configuração do Cron é feita pelo usuário no painel.

## Leitura de contexto

- `CLAUDE.md` da raiz
- `apps/tenders/api/README.md` (Agendamento, Histórico municipal, Fila única)
- `apps/tenders/api/src/collector/dailyRoutine.ts`, `dailyRoutineSteps.ts`, `dailySchedule.ts`, `dailyRoutineCli.ts`
- `apps/tenders/api/src/collector/jobPlanner.ts`, `jobQueue.ts`, `jobRunner.ts`, `jobCommands.ts`, `queueSupervisor.ts`, `municipalRefresh.ts`, `config.ts`
- `apps/tenders/api/scripts/run-collector-on-pc.ps1`, `register-collection-tasks.ps1`
- `.plans/separar-contratos-pncp-e-log-das-tarefas.md`

## Impacto por área

### Frontend

Sem impacto esperado.

### Backend

- `dailyRoutineSteps.ts`:
  - `editais`: `tenders-incremental`, `tenders-deadline-reminders`, `tenders-sweep` (domingo ou recuperação).
  - `contratos`: `tenders-contracts-daily`, `tenders-federal-cycle`, `tenders-contract-reminders`, `tenders-winners-daily`, `tenders-contracts-repair`.
  - `acervo` (nova): `tenders-municipal-refresh`, `tenders-municipal-history`, `tenders-notices-backfill`, `tenders-contracts-backfill`, `tenders-federal-backfill`, `tenders-winners-backfill`.
  - `pncp` (nova): `editais` seguida de `contratos`, no mesmo processo, cada rodada com a sua trava de orquestração (`orchestration` / `contractsOrchestration`).
  - Sem parte: rotina inteira, inalterada (uso manual).
- `dailyRoutine.ts`: prazo da parte `acervo` = `min(690 min, TENDERS_ACERVO_MINUTES ?? 120)`; trava de orquestração própria para o acervo (nova chave livre, conferida com grep de `7_?274_?0[0-9]{2}` antes de escolher) ou reaproveitar a de contratos — decidir na implementação pelo que evita bloquear a parte diária.
- `dailySchedule.ts`: `parseDailyJobsArgs` aceita as quatro partes; mensagem de uso atualizada.
- `domains.ts`, `jobQueue.ts`, `jobPlanner.ts`, `jobCommands.ts`, `jobRunner.ts`:
  - `PNCP_ACERVO`, fonte `pncp-acervo`, prioridade abaixo dos TCEs do ano corrente, uma por dia; comando `daily-jobs --parte acervo`.
  - Com `TENDERS_COLLECTOR_PNCP_DAILY=render`, o planejador não cria `PNCP_DIARIA` / `PNCP_CONTRATOS`. Sem o interruptor, comportamento atual.
  - Grupos exclusivos revistos: o acervo não roda junto com as partes diárias do PNCP quando estas ainda estão no PC.
- `queueSupervisor.ts`: atraso de editais e de contratos lido da última execução bem-sucedida (`INCREMENTAL` e `CONTRATOS_DIARIA`) em `coleta_execucao`, independentemente de quem rodou; limite de 36 h mantido.
- Sem impacto multi-tenant: dados públicos do acervo, sem `conta_id`.

### Banco de dados

- Migration `0041_pncp_backfill_job_kind.sql`: troca `coleta_tarefa_tipo_check` acrescentando `PNCP_ACERVO`. Sem alteração de dados.
- Precisa ser aplicada antes da versão do PC que planeja `PNCP_ACERVO`.

Atenção: migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

- Cron Job existente `rotinas-diarias-planos-licitações` (suspenso, deploy automático desligado):
  - Root Directory `apps/tenders/api`, Build `npm ci --include=dev && npm run build`.
  - Horário `0 9 * * *` (06:00 de Brasília), comando `npm run daily-jobs -- --parte pncp`.
  - Variáveis: `TENDERS_COLLECTOR_DATABASE_URL`, as do R2, `R2_STORAGE_PREFIX=producao`, `PNCP_BASE_URL`, `TENDERS_COVERAGE=national`, `TENDERS_FEDERAL_ENABLED=1`, `TENDERS_FEDERAL_MINUTES=30`, `TENDERS_DUCKDB_MEMORY_MB` compatível com a instância. Disco temporário pelo padrão de 1,6 GB.
  - Instância com memória acima de 512 MB (os contratos usaram ~430 MB no PC).
  - Deploy manual após o merge.
- PC: parâmetro novo no `run-collector-on-pc.ps1` (e no `register-collection-tasks.ps1`) para ligar o interruptor; nova versão publicada e tarefas registradas.
- Custo: o Render cobra o Cron pelo tempo de execução (rodadas de 20 min a ~2 h).

## Arquivos provavelmente afetados

- `apps/tenders/api/src/collector/dailyRoutineSteps.ts`, `dailyRoutine.ts`, `dailySchedule.ts`, `dailyRoutineCli.ts`
- `apps/tenders/api/src/domains.ts`
- `apps/tenders/api/src/collector/jobQueue.ts`, `jobPlanner.ts`, `jobCommands.ts`, `jobRunner.ts`, `queueSupervisor.ts`, `config.ts`
- `apps/tenders/api/migrations/0041_pncp_backfill_job_kind.sql`
- `apps/tenders/api/scripts/run-collector-on-pc.ps1`, `register-collection-tasks.ps1`
- `apps/tenders/api/README.md`
- Testes: `dailyRoutineSteps.test.ts`, `dailySchedule.test.ts`, `jobRunner.test.ts`, `queueSupervisor.test.ts`, `src/db/collectionQueueSchema.test.ts`

## Estratégia de implementação

1. Partes da rotina e prazo do acervo, com testes.
2. Parte `pncp` encadeando editais e contratos.
3. Tipo `PNCP_ACERVO`, fonte, prioridade, comando e grupos; migration 0041; teste do schema.
4. Interruptor `TENDERS_COLLECTOR_PNCP_DAILY` no planejador e nos scripts do PC.
5. Supervisor lendo `coleta_execucao`.
6. README (Agendamento, Fila única, troca e rollback).
7. `tsc --noEmit` e suíte completa.
8. Commit local; push e merge só com confirmação.

## Regras de negócio identificadas

- Editais e contratos novos do PNCP entram todo dia, mesmo com o PC desligado.
- A carga retroativa não pode segurar a rotina diária nem a trava dos TCEs por horas.
- Render e PC nunca rodam a mesma parte ao mesmo tempo (travas de orquestração no banco).
- Voltar atrás = desligar o interruptor no PC e suspender o Cron.

## Regras multi-tenant e segurança

- Sem dados por conta; nada de `conta_id`.
- Nenhum segredo no repositório nem em log; as variáveis do Cron são cadastradas pelo usuário no painel.
- O agente não altera `.env`, `collector.env` nem o Render.

## Validações necessárias

- `parseDailyJobsArgs`: só `editais`, `contratos`, `acervo`, `pncp`; `--scheduled-at` continua exclusivo.
- `TENDERS_ACERVO_MINUTES`: inteiro positivo, limitado a 690.
- `TENDERS_COLLECTOR_PNCP_DAILY`: só `render` ou ausente; valor diferente recusado.

## Testes necessários

### Backend

- Etapas de cada parte, na ordem; rotina inteira inalterada sem parte.
- `pncp` roda editais e depois contratos, cada um com a sua trava.
- Prazo do acervo respeitado.
- Planejador com e sem o interruptor; `PNCP_ACERVO` planejado uma vez por dia.
- Comando de `PNCP_ACERVO`; grupos exclusivos.
- Supervisor: atraso medido pelas execuções, com e sem tarefas na fila.
- Schema: tipo aceito pela 0041; 0033 intacta.

### E2E

Sem impacto esperado.

## Comandos de validação sugeridos

```bash
npm --prefix apps/tenders/api run build
npm --prefix apps/tenders/api test
```

## Riscos e pontos de atenção

- Custo do Cron por tempo de execução.
- Falta de memória no Render com instância pequena.
- Acervo e TCEs disputando a trava de coleta no PC (já tratado: TCE adiado sem gastar tentativa; espera de trava até 30 min).
- Tarefa 9228 (PNCP 20/12) deixa de rodar com o interruptor ligado; o Render retoma da última janela confirmada.
- Avisos de editais novos chegam uma vez por dia, após 06:00.
- Durante a transição, Render e PC podem disputar a trava de orquestração; uma das partes é adiada, sem perda.

## Perguntas em aberto

- Plano e memória da instância do Cron no Render (o usuário confere no painel).
- Se o acervo usa trava de orquestração própria ou a de contratos (decidir na implementação; registrar no README).

## Critérios de aceite do plano

- `daily-jobs --parte pncp` roda só as etapas diárias do PNCP e termina sem as cargas retroativas.
- Com o interruptor ligado, o PC não planeja `PNCP_DIARIA` / `PNCP_CONTRATOS` e planeja `PNCP_ACERVO`.
- O supervisor avisa quando editais ou contratos ficam 36 h sem execução bem-sucedida, venha ela do Render ou do PC.
- Build e testes passando.
- README com o roteiro do Cron e o rollback.

## Ordem da troca (cada passo com OK do usuário)

1. Merge, migration 0041 e versão nova no PC, com o PNCP ainda no PC (interruptor desligado).
2. Usuário ativa o Cron com o comando e as variáveis acima e dispara uma execução manual.
3. Acompanhar dois ciclos: duração, memória, disco temporário até 1,6 GB, janelas confirmadas.
4. Ligar o interruptor no PC (registrar tarefas com o parâmetro) e reiniciar a fila.

## Decisões aplicadas

- Frequência do Cron: uma vez por dia, às 06:00 de Brasília (`0 9 * * *`).

## Observações para a skill implementar

- Usar este plano como fonte principal.
- Não executar migrations, não publicar versão, não reiniciar a fila e não mexer no Render sem confirmação explícita.
- Grep completo das chaves de trava antes de escolher uma nova.
- Editar com o helper que preserva CRLF; commit com `git commit -F`; nunca `git add .`.
- Fetch/merge antes de qualquer push.
