# Plano de Implementação: publicação de diários adiada fica visível e volta à fila

## Origem

- Contexto: primeira execução da fila única em 20/12/2026. A publicação do Acre falhou por um erro de banco cuja causa ficou cortada, e as publicações adiadas pela trava do PNCP terminaram como concluídas.
- Data do planejamento: 2026-12-20
- Classificação: `backend-only` (sem banco)

## Resumo

Quando a trava está ocupada (PNCP rodando) ou faltam recursos, a publicação de diários adia os atos e termina sem erro. A fila marca a tarefa como concluída, e o trabalho adiado fica para a tarefa do dia seguinte. Já os erros de banco da publicação chegam à fila cortados em 240 caracteres e sem a causa do Postgres.

## Escopo

### Dentro do escopo

1. Causa visível:
   - a publicação usa `errorMessage` do coletor, com a causa, limitada a 1.000 caracteres;
   - a fila guarda até cerca de 1.600 caracteres da saída de erro do filho.
2. `diaryArchiveCli` sai com o código 75 quando algo ficou adiado (trava ocupada ou recursos) e nada falhou. Uma falha continua saindo com código 1.
3. A fila trata o código 75 como tarefa adiada:
   - a tarefa fica `AGUARDANDO` por 15 minutos, sem gastar tentativa, com o motivo gravado em `erro`;
   - não conta como falha para o supervisor.

### Fora do escopo

- Corrigir o erro de banco do Acre. Antes é preciso ver a causa.
- Históricos dos TCEs (`FONTE_MUNICIPAL`) e os grupos exclusivos.

## Estratégia de implementação

1. Em `diaryArchiveRuns.ts`:
   - trocar o `errorMessage` local pelo do coletor;
   - incluir `waitingLock` nos totais.
2. Em `diaryArchiveCli.ts`: criar a função pura `diaryExitCode(result)`, que devolve 1, 75 ou 0.
3. Em `jobCommands.ts`:
   - o código 75 vira `DeferredJobError`;
   - o trecho da saída de erro guardado na mensagem passa de 500 para 1.600 caracteres.
4. Em `jobQueue.ts`:
   - criar `deferralOutcome`, função pura;
   - criar `deferCollectionJob`, que grava `AGUARDANDO` daqui a 15 minutos e devolve a tentativa (`tentativas - 1`), só se a tarefa ainda pertence ao executor.
5. Em `jobRunner.ts`: tratar `DeferredJobError` com `deferCollectionJob`, gerando o evento `deferred` no log.
6. Testes: `diaryExitCode`, o código 75 em `jobCommands`, `deferralOutcome` e o teste de banco de `deferCollectionJob`.
7. Validação, envio, publicação da versão e reapontamento das tarefas, sem interromper a execução em andamento.

## Riscos e pontos de atenção

- Uma tarefa adiada pode rodar a cada 15 minutos enquanto o PNCP segurar a trava. O progresso fica no R2, então o custo é baixo.
- Uma trava que nunca é liberada mantém a tarefa adiada indefinidamente, sem aviso do supervisor.
- `diaries --apply` rodado manualmente passa a poder sair com o código 75.

## Critérios de aceite

- Uma publicação com atos adiados fica `AGUARDANDO` por 15 minutos, com as tentativas inalteradas e o motivo gravado.
- Um erro de publicação mostra a causa do Postgres.
- Typecheck, testes e build passam. A versão é publicada e as tarefas apontam para ela.
