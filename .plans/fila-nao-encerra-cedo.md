# Plano de Implementação: a fila não encerra cedo com trabalho bloqueado ou prestes a vencer

## Origem

- Contexto: em 20/12/2026 às 14h56, a fila reiniciada encerrou de imediato. As tarefas deixadas `EXECUTANDO` pelo executor que caiu bloqueavam os grupos e as fontes delas.
- Data do planejamento: 2026-12-20
- Classificação: `backend-only` (sem banco)

## Resumo

Com `--exit-when-idle`, o executor encerra quando não reserva nada e não tem tarefa rodando. Isso acontece mesmo quando:

- há trabalho bloqueado por tarefas `EXECUTANDO` de outro executor, que o supervisor libera em até 30 minutos;
- a próxima tarefa vence em breve, como um adiamento de 15 minutos ou uma nova tentativa.

## Escopo

### Dentro do escopo

1. `idleDecision`, uma função pura. Ela decide:
   - esperar, se houver tarefa de outro executor em execução;
   - esperar, se a próxima tarefa vencer em até 30 minutos;
   - encerrar nos demais casos, ou depois de 60 minutos de espera ociosa.
2. `nextDueCollectionJobAt(db, kinds)`: o menor `proxima_tentativa_em` entre as tarefas `PENDENTE` e `AGUARDANDO` dos tipos que o executor atende.
3. O laço usa essa decisão no lugar do `break`. A consulta passa por `withDbRetry`. Qualquer reserva zera a contagem de espera.
4. Novo evento `idle-wait` no log, registrado uma vez a cada período de espera.
5. Testes de `idleDecision` e o teste de banco de `nextDueCollectionJobAt`.

### Fora do escopo

- O executor liberar sozinho as tarefas sem batimento.
- Os prazos do supervisor.
- O modo sem `--exit-when-idle`.

## Riscos e pontos de atenção

- Uma rodada sem trabalho útil pode ficar aberta por até 60 minutos.
- Se outro executor estiver vivo e demorar, a rodada agendada espera até 60 minutos e então encerra.

## Critérios de aceite

- Com tarefas bloqueadas por tarefas sem batimento, a rodada espera a liberação e então executa.
- Com uma tarefa adiada por 15 minutos, a rodada espera e a executa.
- Sem trabalho, ou com a próxima tarefa a mais de 30 minutos, a rodada encerra.
- Typecheck, testes e build passam. A versão é publicada sem interromper a rodada em andamento.
