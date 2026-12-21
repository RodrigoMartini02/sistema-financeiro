# Plano de Implementação: separar os contratos do PNCP e gravar o log de cada tarefa

## Origem

- Diagnóstico da conversa de 21/12/2026: os contratos do PNCP não concluem desde 19/12 (26 tentativas, 0 sucesso em 24 h); a última queda foi nativa (0xC0000409) sem erro na saída guardada, e o monitor de memória descartou falta de RAM (processo com ~430 MB, 1,6–1,9 GB livres).
- Data do planejamento: 2026-12-21
- Classificação: `backend + database` (migration pequena) + script do PC

## Resumo

A tarefa `PNCP_DIARIA` roda a rotina inteira (editais e contratos). Quando os contratos caem, a tarefa falha e volta à fila, e as fontes municipais (que não rodam junto com o PNCP) ficam paradas. A rotina passa a ter duas partes, com um tipo de tarefa novo para os contratos, e o executor grava a saída completa de cada tarefa num arquivo, para diagnosticar a queda.

## Escopo

### Dentro do escopo

- `dailyRoutineCli --parte editais|contratos` (sem opção: rotina inteira, como hoje).
- Tipo `PNCP_CONTRATOS` (prioridade 10, fonte `pncp`), planejado uma vez por dia.
- Grupos exclusivos: `[PNCP_DIARIA, FONTE_MUNICIPAL]` e `[PNCP_CONTRATOS, DIARIO_PUBLICACAO]`.
- `municipal-history` com a trava ocupada sai com 75 (adiada sem gastar tentativa).
- Aviso do supervisor para contratos do PNCP atrasados.
- Log completo por tarefa com rotação e limpeza; caminho nos detalhes e no erro.
- Migration `0033_contract_job_kind.sql`.

### Fora do escopo

- Corrigir a causa da queda dos contratos (segundo plano, com o log).
- Limite de memória do DuckDB; limpeza das execuções órfãs.

## Impacto por área

### Backend

- `dailyRoutineSteps.ts`: `DailyRoutinePart`, `CONTRACT_STEPS`, `dailyJobSteps(now, recoverSweep, part)`.
- `dailyRoutine.ts`/`dailyRoutineCli.ts`: parte escolhida; trava de orquestração própria da parte de contratos.
- `repository.ts`: `COLLECTOR_LOCK_KEYS.contractsOrchestration = 7_274_007`.
- `domains.ts`, `jobQueue.ts`, `jobPlanner.ts`, `jobRunner.ts`, `jobCommands.ts`, `cli.ts`, `queueSupervisor.ts`, `queueCli.ts`.
- Log: `jobLogs.ts` (arquivo, rotação a 32 MB, limpeza de 14 dias).

### Banco de dados

- `0033_contract_job_kind.sql`: troca `coleta_tarefa_tipo_check` para aceitar `PNCP_CONTRATOS`. Só amplia; aplicar antes de publicar a versão nova no PC.

Atenção: migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

- `run-collector-on-pc.ps1` define `TENDERS_COLLECTOR_JOB_LOG_DIR` (`<WorkDir>\logs\tarefas`). Sem a variável, nada é gravado.
- Ordem no PC: migration → release → registrar tarefas → reiniciar a fila.

## Testes necessários

- Etapas por parte; planejador com as duas tarefas; comando de cada tipo; grupos exclusivos; código 75 com trava ocupada; aviso de contratos atrasados; log (arquivo, rotação, limpeza, caminho no erro).

## Riscos

- Queda nativa abrupta pode perder as últimas linhas no tubo.
- Contratos e TCEs passam a rodar juntos (memória do PC).
- A queda dos contratos continua até o segundo plano; só deixa de bloquear o resto.

## Critérios de aceite

- `PNCP_DIARIA` conclui sem depender dos contratos; `PNCP_CONTRATOS` roda à parte e não bloqueia `FONTE_MUNICIPAL`.
- Toda tarefa no PC deixa um log completo, cujo caminho aparece no erro.
- Supervisor avisa quando os contratos passam de 36 h sem concluir.
- Testes e typecheck passam.
