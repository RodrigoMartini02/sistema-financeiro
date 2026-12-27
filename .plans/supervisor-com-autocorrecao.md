# Plano de Implementação: autocorreção no supervisor da fila de coleta

## Origem

- Arquivo de especificação: achados de 27/12/2026 (conversa), só leitura no banco de produção
- Data do planejamento: `2026-12-27`
- Classificação: `backend + database` (coletor de Licitações; migration 0042 só cria uma tabela)

## Resumo

O supervisor da fila (a cada 10 min no PC) já libera tarefas travadas, religa a fila parada e pausa a fonte com 5 falhas definitivas em 24 h sem nenhuma conclusão. Mas a fonte pausada só volta com `queue resume` manual, e o que fecha como FALHOU não volta mais (fora a rodada semanal seguinte do ano corrente).

Em 27/12/2026 o TCE-PE passou a responder HTTP 404 em todo o serviço de dados abertos às 09:12. 184 tarefas de 2026 falharam e às 09:22 o supervisor pausou as 1.110 restantes, que ficariam paradas indefinidamente. No mesmo dia, 19 tarefas do TCE-RJ caíram juntas numa queda nativa do lote (código 3221226505, 0xC0000409), e algumas ficaram com "O lote terminou sem resultado para esta tarefa." (corrigido na origem em 8f8288f6).

Este plano dá ao supervisor regras fixas, sem IA, para: testar a fonte pausada com uma tarefa real (canário) e retomá-la quando ela concluir; devolver à fila, com limites, as tarefas que falharam no surto ou por causa passageira; e avisar cada ação. Erro de dado continua parado para correção no código.

## Escopo

### Dentro do escopo

- Tabela `licitacoes.coleta_fonte_estado` (migration 0042) com o estado de pausa, canário e retomada por fonte.
- Causa estruturada nas falhas (`detalhes.failureCause`): queda nativa e lote sem resultado.
- Regra de pausa contando desde a última retomada; aviso de pausa uma vez só.
- Pausa manual (`queue pause`) respeitada; `queue resume` limpa o estado.
- Adoção da pausa antiga sem estado (TCE-PE de 27/12).
- Canário com espera crescente.
- Devolução automática do surto (na retomada) e das falhas passageiras, com limite por tarefa e teto diário.
- Avisos novos pela notificação do Windows e no painel (só leitura).
- Testes e README.

### Fora do escopo

- Corrigir as recusas nos contratos do TCE-RJ (leitura PARCIAL).
- Descobrir se o TCE-PE mudou de endereço.
- Tratar HTTP 404 como "fonte fora do ar" (decisão 3: continua falha).
- Resumo diário da carga.
- Gestor com IA.
- Aplicar a migration em produção (só com OK explícito).

## Leitura de contexto

- `/AGENT.md`
- `CLAUDE.md`
- `apps/tenders/api/src/collector/queueSupervisor.ts` (`QUEUE_SUPERVISION`, `failingSources`, `sourceHealth`, `superviseCollectionQueue`, `describeQueueProblem`, `readQueueAlerts`)
- `apps/tenders/api/src/collector/jobQueue.ts` (`setCollectionSourcePaused`, `retryFailedCollectionJob`, `failCollectionJob`, `deferCollectionJob`, `deferCollectionSource`)
- `apps/tenders/api/src/collector/jobRunner.ts` (`settle`, `executeBatch`, classes de erro, `SourceCooldowns`)
- `apps/tenders/api/src/collector/jobCommands.ts` (`childExitError`, `municipalBatchHandler`, `municipalJobWindow`)
- `apps/tenders/api/src/collector/sourceErrors.ts` (408/429/5xx, timeout e rede como fonte fora do ar)
- `apps/tenders/api/src/collector/jobLogs.ts` (`withJobLogPath` mantém a classe do erro)
- `apps/tenders/api/src/collector/queueCli.ts` (`supervise`, `pause`, `resume`, `retry`)
- `apps/tenders/api/scripts/run-collector-on-pc.ps1` (`Invoke-Supervise`: até 3 notificações do Windows por passada, das linhas `warn`)
- `apps/tenders/api/src/db/schema.ts` (`tenderCollectionJobs`)
- `apps/tenders/api/src/collector/queueSupervisor.test.ts`, `jobQueue.db.test.ts`, `jobRunner.test.ts`

## Impacto por área

### Frontend

Sem impacto esperado. O painel de administração já lê `readQueueAlerts` (`/collection/alert`); as frases novas aparecem por ele.

### Backend

- `jobQueue.ts`
  - `enum JobFailureCause { NativeCrash = 'native-crash', BatchResultMissing = 'batch-result-missing' }`.
  - `failCollectionJob` aceita `failureCause` e grava `detalhes.failureCause`.
  - Funções Drizzle para o estado da fonte (ler, gravar pausa, canário e retomada) e para a devolução automática (marca `detalhes.autoRequeues` e `detalhes.autoRequeuedAt`, zera tentativas, PENDENTE, `nextAttemptAt` agora).
  - `setCollectionSourcePaused(..., paused = true)` não pausa o canário da fonte.
- `jobRunner.ts`
  - `NativeCrashJobError` e `BatchResultMissingError`; `settle` passa a causa para `failCollectionJob`; o "sem resultado" de `executeBatch` usa `BatchResultMissingError`.
  - As duas continuam gastando tentativa (retentáveis).
- `jobCommands.ts`: `childExitError` devolve `NativeCrashJobError` para código de saída de queda nativa do Windows (`>= 0xC0000000`, por exemplo 3221226505); 69 e 75 seguem como hoje.
- `queueSupervisor.ts`, na passada com `repair: true`:
  1. Pausa: falhas e conclusões contadas desde `max(agora - 24 h, retomada_em)`. Ao pausar, grava `pausa_origem = supervisor`, `pausada_em`, `proximo_canario_em = agora + 1 h`; aviso `source-paused` só na pausa.
  2. Pausa antiga sem estado: fonte com tarefas PAUSADA e sem linha é adotada como pausa do supervisor se ainda cumpre a regra de falhas (canário já na primeira passada); senão, é tratada como manual.
  3. Canário (só `pausa_origem = supervisor`): na hora marcada, uma tarefa PAUSADA (menor `prioridade`, depois menor id) vira PENDENTE com `nextAttemptAt` agora; guarda id e tentativas. Concluiu: tira a pausa de todas, devolve o surto (FALHOU da fonte com fim desde `pausada_em - 24 h`), grava `retomada_em`, limpa o canário; aviso `source-resumed`. Gastou tentativa (FALHOU ou AGUARDANDO com mais tentativas): volta a PAUSADA, `canario_falhas + 1`, próximo em `min(1 h × 2^falhas, 24 h)`; aviso `source-canary-failed`. Adiado sem gastar tentativa: espera.
  4. Devolução de falhas passageiras (fontes não pausadas): FALHOU com `failureCause` em `native-crash`/`batch-result-missing`, ou com os textos exatos "saiu com código 3221226505" e "O lote terminou sem resultado para esta tarefa."; aviso `jobs-requeued`.
  5. Limites das devoluções (surto e passageiras): no máximo 1 automática por tarefa (`detalhes.autoRequeues`); teto de 500 por dia somando todas as fontes; tarefa cuja janela já tem outra tarefa aberta não volta.
  - Com `repair: false` (painel): só lê; mostra a pausa com o horário do próximo teste.
  - Prazos e limites em `QUEUE_SUPERVISION`: `canaryFirstDelayMs` 1 h, `canaryMaxDelayMs` 24 h, `autoRequeuesPerJob` 1, `autoRequeuesPerDay` 500, `burstWindowMs` 24 h.
- `queueCli.ts`: `pause` grava `pausa_origem = manual`; `resume` limpa a pausa e grava `retomada_em`.
- Sem dado de conta envolvido: a fila é global.

### Banco de dados

- Migration nova `apps/tenders/api/migrations/0042_collection_source_state.sql`, só criando `licitacoes.coleta_fonte_estado`:
  - `fonte` varchar(60) chave primária;
  - `pausa_origem` varchar(20) (`supervisor` ou `manual`), nulo quando não está pausada;
  - `pausada_em`, `retomada_em` timestamptz;
  - `canario_tarefa_id` bigint (referência a `coleta_tarefa.id`, `on delete set null`), `canario_tentativas` int;
  - `canario_falhas` int not null default 0, `proximo_canario_em` timestamptz;
  - `atualizada_em` timestamptz not null default now().
- Schema Drizzle correspondente em `src/db/schema.ts`, com nomes em inglês no código.
- Nenhuma tabela ou coluna existente muda. A 0041 está reservada pelo plano `.plans/pncp-no-render-e-acervo-na-fila.md`.

Atenção: migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

- Sem env var nova e sem mudança no Render, no `collector.env` ou nas tarefas do Windows.
- Ordem de ativação: aplicar a 0042 em produção (com OK) antes de publicar a release nova do coletor no PC; depois registrar as tarefas e reiniciar a fila (cada passo com OK).
- Sem a tabela, a passada do supervisor deve seguir com as regras antigas e registrar o aviso, como `readQueueAlerts` já faz com tabela ausente.

## Arquivos provavelmente afetados

- `apps/tenders/api/migrations/0042_collection_source_state.sql`
- `apps/tenders/api/src/db/schema.ts`
- `apps/tenders/api/src/collector/queueSupervisor.ts`
- `apps/tenders/api/src/collector/jobQueue.ts`
- `apps/tenders/api/src/collector/jobRunner.ts`
- `apps/tenders/api/src/collector/jobCommands.ts`
- `apps/tenders/api/src/collector/queueCli.ts`
- `apps/tenders/api/src/collector/queueSupervisor.test.ts`
- `apps/tenders/api/src/collector/jobQueue.db.test.ts`
- `apps/tenders/api/src/collector/jobRunner.test.ts`
- `apps/tenders/api/README.md`

## Estratégia de implementação

1. Migration 0042 e schema Drizzle da tabela de estado (sem aplicar).
2. `JobFailureCause`, `NativeCrashJobError`, `BatchResultMissingError`; `childExitError`, `executeBatch`, `settle` e `failCollectionJob` gravando a causa.
3. Funções de estado da fonte e de devolução automática em `jobQueue.ts` (Drizzle; fragmentos `sql` só para jsonb, como o arquivo já faz).
4. Regras puras exportadas e testáveis: espera do canário, janela de contagem, adoção da pausa antiga, escolha do canário, elegibilidade da devolução (causa, texto antigo, limite por tarefa, teto diário, janela aberta).
5. `superviseCollectionQueue`: pausa, adoção, canário, devolução, nesta ordem; tipos novos em `QueueProblem` e frases em `describeQueueProblem`; nada de escrita com `repair: false`.
6. `queueCli.ts`: `pause`/`resume` atualizando o estado.
7. Tolerância à tabela ausente na passada do supervisor.
8. Testes (seção abaixo).
9. README de Licitações: seção das regras do supervisor.
10. Typecheck e suíte da API.

## Regras de negócio identificadas

- Fonte pausada pelo supervisor é testada com uma tarefa real; só volta quando essa tarefa conclui.
- Espera entre canários: 1 h, 2 h, 4 h... até 24 h.
- Pausa manual nunca é desfeita pelo supervisor.
- A regra de pausa conta só desde a última retomada.
- Na retomada, voltam as tarefas da fonte que falharam desde 24 h antes da pausa.
- Queda nativa e lote sem resultado voltam sozinhos; as falhas antigas são reconhecidas pelos dois textos exatos.
- Cada tarefa volta sozinha no máximo uma vez; no máximo 500 devoluções por dia, todas as fontes.
- Tarefa cuja janela já tem outra tarefa aberta não volta.
- HTTP 404 continua sendo falha; erro de dado nunca volta sozinho.

## Regras multi-tenant e segurança

- Sem dados de conta: a fila e o estado das fontes são globais, sem `conta_id`.
- O supervisor escreve no banco de produção só dentro destas regras; a aprovação do plano autoriza essas escritas automáticas.
- Logs e avisos sem dados de banco nem segredos: fonte, contagens e horários.

## Validações necessárias

- Canário só para `pausa_origem = supervisor`.
- Devolução nunca para tarefa com `autoRequeues >= 1`, nem acima do teto diário.
- `childExitError`: só códigos `>= 0xC0000000` viram queda nativa; 69, 75 e os demais mantêm o comportamento.
- Passada com `repair: false` não escreve.

## Testes necessários

### Frontend

- Não aplicável.

### Backend

- Puros (`queueSupervisor.test.ts`, `jobRunner.test.ts`):
  - espera do canário (1 h, 2 h, 4 h, teto 24 h);
  - contagem desde a retomada (fonte que volta e cai de novo é pausada outra vez);
  - adoção da pausa antiga (cumpre a regra → supervisor; não cumpre → manual);
  - escolha do canário (menor prioridade, depois menor id);
  - elegibilidade da devolução: causa estruturada, texto antigo, limite por tarefa, teto diário, janela já aberta, erro de dado fora;
  - `childExitError` com 3221226505, 1, 69 e 75;
  - frases novas de `describeQueueProblem`.
- Banco (`jobQueue.db.test.ts`, pulados sem banco de teste):
  - pausa pelo supervisor e canário que conclui → retomada e devolução do surto;
  - canário que falha → volta à pausa com o próximo teste;
  - pausa manual intocada pelo canário;
  - teto diário e limite por tarefa;
  - `repair: false` sem escrita.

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

- Fonte que abre e fecha gera mais lotes; seguram isso o limite por tarefa, o teto diário e a contagem desde a retomada.
- Escritas automáticas no banco de produção, só dentro destas regras.
- Numeração: 0042 pressupõe a 0041 reservada; o executor das migrations aceita buracos.
- Queda nativa repetida na mesma janela ganha uma rodada a mais e depois fica parada.
- A release nova não pode rodar o supervisor antes da 0042 aplicada sem a tolerância à tabela ausente (passo 7).
- O canário roda como tarefa normal (pode ir em lote); companheiras pausadas não entram no lote porque não estão vencidas.

## Perguntas em aberto

Nenhuma pergunta em aberto identificada.

## Critérios de aceite do plano

- Fonte pausada pelo supervisor volta sozinha quando o canário conclui, e as tarefas do surto voltam à fila.
- Pausa manual nunca é desfeita sozinha.
- Queda nativa e "sem resultado" voltam no máximo uma vez por tarefa, dentro do teto diário.
- Erro de dado não volta sozinho.
- Typecheck e suíte da API passam; a migration só é aplicada com OK.

## Decisões aplicadas

- Decisão 1: canário com uma tarefa real.
- Decisão 2: tabela nova `coleta_fonte_estado` (migration 0042).
- Decisão 3: 404 continua falha; a queda da fonte é coberta por pausa, canário e devolução.
- Decisão 4: uma devolução automática por tarefa, até 500 por dia.
- Decisão 5: falhas antigas reconhecidas pelos dois textos exatos.

## Observações para a skill implementar

- Trabalhar no worktree `C:\tmp\coletor\worktrees\repo-coleta-estruturada`, a partir da `main` atualizada, em branch `feat/R/supervisor-com-autocorrecao`.
- Não aplicar a migration; não escrever no banco de produção; não alterar `.env`, `collector.env` nem o Render.
- Seguir `/AGENT.md`: Drizzle, sem `any`, identificadores em inglês, enum para as causas, textos ao usuário em português.
- Não fazer commit, push nem publicar release; isso fica para `/finalizar` e confirmações seguintes.
