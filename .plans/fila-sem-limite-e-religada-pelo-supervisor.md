# Plano de Implementação: fila sem limite de 20 h e religada pelo supervisor

## Origem

- Especificação: diagnóstico da conversa de 23/12/2026 (a fila parou às 21h07 de 22/12).
- Data do planejamento: 2026-12-23
- Classificação: `backend-only` (CLI da fila + scripts PowerShell do PC). Sem banco, sem frontend.

## Resumo

O Windows encerrou a fila porque a tarefa agendada "Licitacoes - fila de coleta" tem limite de execução de 20 h. A fila
foi iniciada à mão à 1h07 de 22/12 e morreu às 21h07. O disparo das 19h foi ignorado (`MultipleInstances IgnoreNew`),
e ela ficou parada até 23/12 às 15h50, sem o PNCP de 23/12. Mesmo partindo sempre às 19h, ela cairia às 15h do dia
seguinte, deixando 4 h por dia sem coleta.

Correção:

1. Tirar o limite de execução da tarefa da fila.
2. Fazer o supervisor, que já roda a cada 10 min, religar a tarefa da fila quando ela não estiver rodando e houver
   trabalho a fazer. Ele cobre qualquer motivo: encerramento pelo Windows, queda, PC acordando, fila que saiu ociosa e
   depois ganhou trabalho vencido ou um dia novo.

## Escopo

### Dentro do escopo

- `register-collection-tasks.ps1`: tarefa da fila sem limite de execução e nome da tarefa repassado ao supervisor.
- Novo comando `queue demand`, que responde se há trabalho para a fila.
- `run-collector-on-pc.ps1 -Mode supervise`: depois da passada atual, religa a tarefa da fila quando for preciso,
  com proteção contra religar em laço e notificação do Windows.
- Testes e README.

### Fora do escopo

- A disputa pela trava de contratos entre os TCEs e as publicações de diários (plano próprio).
- O PNCP no Render (`.plans/pncp-no-render-e-acervo-na-fila.md`).
- A queda nativa 0xC0000409.
- Mudar o limite de 5 min da tarefa do supervisor ou o horário das 19h.

## Leitura de contexto

- `apps/tenders/api/scripts/register-collection-tasks.ps1`: linha 81, `-ExecutionTimeLimit (New-TimeSpan -Hours 20)`;
  `$QueueTask = 'Licitacoes - fila de coleta'`.
- `apps/tenders/api/scripts/run-collector-on-pc.ps1`: `Invoke-Supervise` (roda `queue supervise`, avisa pelo
  Windows, código 3 significa "problemas avisados") e `Invoke-Queue` (`queue plan --seed-coverage`, depois
  `queue run --exit-when-idle`).
- `apps/tenders/api/src/collector/queueCli.ts`: comandos `plan|run|supervise|status|gaps|pause|resume|retry`.
- `apps/tenders/api/src/collector/jobQueue.ts`: `nextDueCollectionJobAt`, `collectionJobKey`, `runningCollectionJobs`.
- `apps/tenders/api/src/collector/queueSupervisor.ts`: `superviseCollectionQueue`, `QueueProblem`.

## Impacto por área

### Frontend

Sem impacto esperado.

### Backend

`queue demand`, um comando novo que só lê o banco. Ele responde "há trabalho" quando qualquer uma destas vale:

- existe tarefa reservável (PENDENTE ou AGUARDANDO, de fonte não pausada) com `proxima_tentativa_em <= agora`;
- ainda não existe a tarefa `PNCP_DIARIA` do dia de Brasília (`collectionJobKey('PNCP_DIARIA', 'pncp', { day })`).
  Isso significa que o dia virou com a fila parada, e só o `plan` da fila cria as tarefas do dia.

Saída:

- uma linha JSON `{"level":"info","msg":"demanda da fila","due":N,"todayPlanned":bool}`;
- código 0 quando há trabalho, código 4 quando não há.

A decisão fica numa função pura `queueDemand({ dueJobs, todayPlanned })`, testável sem banco. A consulta reutiliza o
filtro de estados reserváveis de `jobQueue.ts` e a regra de fonte pausada já usada na reserva.

### Banco de dados

Sem impacto esperado: só leitura. Nenhuma migration.

### Infra/Deploy (PC)

`register-collection-tasks.ps1`:

- a tarefa da fila passa a usar `-ExecutionTimeLimit ([TimeSpan]::Zero)` (sem limite);
- os argumentos do supervisor ganham `-QueueTaskName "<nome da tarefa da fila>"`.

`run-collector-on-pc.ps1`:

- novo parâmetro `-QueueTaskName`, padrão `'Licitacoes - fila de coleta'`;
- `Invoke-Supervise`, depois da passada atual, chama `Invoke-QueueRestartIfNeeded`.

`Invoke-QueueRestartIfNeeded`:

1. Se a tarefa não existe, ou o host não é Windows: não faz nada.
2. Se a tarefa está `Running`: não faz nada.
3. Se a tarefa está desativada (`Disabled`): não religa. Registra no log que a fila está desativada (sem notificação:
   foi o usuário que desativou).
4. Roda `queue demand`. Com código 4, não religa.
5. **Proteção contra laço.** Lê `<WorkDir>\supervisor-religou.json` (hora da última religada). Se a última religada
   foi há menos de 30 min e a fila já não está rodando, ela caiu logo depois de subir. Nesse caso não religa:
   notifica "A fila caiu logo após ser religada; veja o log <último queue-*.log>" e fica nesse estado até passar a
   janela de 30 min.
6. Senão: `Start-ScheduledTask -TaskName $QueueTaskName`, grava `supervisor-religou.json` e notifica "Fila de coleta
   religada pelo supervisor (estava parada; N tarefa(s) vencida(s))".
7. Uma falha ao religar é registrada no log e notificada, mas não muda o código de saída da passada do supervisor
   (vale o código atual: 0, ou 3 convertido em 0).

Duplicidade: `MultipleInstances IgnoreNew` continua impedindo duas filas ao mesmo tempo. A conferência de `Running`
evita o pedido inútil.

## Arquivos provavelmente afetados

- `apps/tenders/api/src/collector/queueCli.ts` (comando `demand`, uso, parse)
- `apps/tenders/api/src/collector/jobQueue.ts` (contagem de tarefas vencidas e existência da tarefa do dia, ou função
  nova ao lado de `nextDueCollectionJobAt`)
- `apps/tenders/api/src/collector/queueSupervisor.ts` (função pura `queueDemand`, se couber melhor aqui)
- `apps/tenders/api/src/collector/queueCli.test.ts` ou `jobQueue.test.ts`, e `jobQueue.db.test.ts`
- `apps/tenders/api/scripts/run-collector-on-pc.ps1`
- `apps/tenders/api/scripts/register-collection-tasks.ps1`
- `apps/tenders/api/README.md`

## Estratégia de implementação

1. `jobQueue.ts`: `countDueCollectionJobs(db, now)` (reserváveis, fonte não pausada, vencidas) e
   `collectionJobExists(db, key)`.
2. Função pura `queueDemand` e comando `queue demand` em `queueCli.ts` (saída JSON, códigos 0 e 4, uso atualizado).
3. Testes unitários: parse de `demand`; `queueDemand` com e sem tarefas vencidas, com e sem o dia planejado.
4. Teste de banco (`TENDERS_DB_TESTS`): tarefa futura não conta, tarefa de fonte pausada não conta, tarefa vencida
   conta, o dia sem `PNCP_DIARIA` gera demanda.
5. `run-collector-on-pc.ps1`: parâmetro `-QueueTaskName`, `Invoke-QueueRestartIfNeeded` (passos 1 a 7) e a linha
   "Rodaria" do `-DryRun` do modo supervise.
6. `register-collection-tasks.ps1`: limite zero na fila; `-QueueTaskName` nos argumentos do supervisor; texto do
   resumo ("sem limite de duração; o supervisor religa").
7. README: seção da fila no PC (sem limite, supervisor religa, arquivo `supervisor-religou.json`, laço de 30 min).
8. Validar: `tsc`, testes da API e um `-DryRun` dos dois scripts.

## Regras de negócio identificadas

- A fila nunca deve ficar parada com trabalho vencido ou com o dia sem planejamento.
- O supervisor não religa uma fila desativada pelo usuário.
- Uma fila que cai logo depois de subir não é religada em laço: o usuário é avisado.

## Regras multi-tenant e segurança

Não se aplica a dados de conta. O comando novo só lê `licitacoes.coleta_tarefa`. A notificação não mostra URL do
banco nem segredos.

## Validações necessárias

- O parse de `queue demand` rejeita argumentos extras, como os outros comandos.
- `-QueueTaskName` vazio volta ao padrão.

## Testes necessários

### Backend

- `queueDemand`: as quatro combinações.
- Parse do comando `demand`.
- Teste de banco das regras de contagem e do dia planejado.

### E2E

Não se aplica. Conferência manual depois da publicação: rodar o supervisor com a fila parada e ver a religada.

## Comandos de validação sugeridos

```bash
npm --prefix apps/tenders/api run typecheck   # ou tsc --noEmit, conforme o manifest
npm --prefix apps/tenders/api test
powershell -NoProfile -ExecutionPolicy Bypass -File apps/tenders/api/scripts/register-collection-tasks.ps1   # sem -Apply
powershell -NoProfile -ExecutionPolicy Bypass -File apps/tenders/api/scripts/run-collector-on-pc.ps1 -Mode supervise -DryRun
```

## Riscos e pontos de atenção

- **Sem limite, uma fila travada não é encerrada pelo Windows.** Mitigação: o supervisor já devolve tarefas sem
  batimento há mais de 30 min e avisa. Uma fila travada por inteiro, com processo vivo e sem batimento, continua
  sendo avisada, mas não religada (a tarefa está `Running`).
- **Religar em laço** com erro de configuração: coberto pela janela de 30 min e pela notificação.
- A fila religada roda `plan --seed-coverage`, que leva de 1 a 2 min e escreve no banco (é idempotente:
  `onConflictDoNothing`).
- Entrar em vigor exige commit, push, nova versão publicada e tarefas registradas de novo. Cada passo precisa do OK
  do usuário. A rodada que começou às 15h50 de 23/12 ainda tem o limite de 20 h e cai por volta das 11h50 de 24/12,
  a menos que as tarefas sejam registradas de novo antes. Registrar não encerra a rodada em curso, mas ela continua
  com o limite antigo até ser reiniciada.
- **Migration 0036** (de outra sessão) segue pendente e não é tocada aqui.

## Perguntas em aberto

Nenhuma pergunta em aberto identificada.

## Critérios de aceite do plano

- A tarefa da fila é registrada sem limite de execução.
- Com a fila parada e trabalho vencido (ou o dia sem `PNCP_DIARIA`), a passada seguinte do supervisor religa a fila
  e notifica.
- Com a fila parada e sem trabalho, o supervisor não religa.
- Com a fila desativada, o supervisor não religa.
- Duas religadas em menos de 30 min não acontecem: a segunda vira aviso.
- `tsc` e os testes passam.

## Observações para a skill implementar

- Usar este plano como fonte principal.
- Não executar migrations. Não alterar `collector.env` nem o Render.
- Editar arquivos com o helper que preserva CRLF e commitar com `git commit -F`, como nos planos anteriores.
- Commit, push, publicação da versão, novo registro das tarefas e reinício da fila: cada um com OK explícito.
