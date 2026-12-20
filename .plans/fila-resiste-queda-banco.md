# Plano de Implementação: a fila resiste a quedas passageiras do banco

## Origem

- Contexto: em 20/12/2026 às 14h29 e 14h31, o Postgres do Render derrubou conexões ("Connection terminated due to connection timeout"). O executor da fila encerrou o laço, as tarefas filhas ficaram sem acompanhamento e o supervisor perdeu uma passada.
- Data do planejamento: 2026-12-20
- Classificação: `backend-only` (sem banco)

## Resumo

Uma queda passageira de conexão encerra o laço do executor, deixa as tarefas filhas órfãs e pode perder em silêncio o resultado de uma tarefa (a gravação falha e a tarefa fica `EXECUTANDO` até o supervisor a devolver à fila).

## Escopo

### Dentro do escopo

1. `collector/dbRetry.ts`:
   - `isTransientDbError` reconhece queda de conexão em toda a cadeia de causas;
   - `withDbRetry` faz novas tentativas com esperas de 2, 5, 15, 30 e 60 s;
   - `outageDecision` decide entre continuar tentando e desistir.
2. Executor (`jobRunner.ts`):
   - a reserva e a leitura usam `withDbRetry`;
   - uma queda não encerra o laço: o executor registra `db-unavailable`, espera e tenta de novo;
   - só desiste após 10 minutos seguidos sem banco;
   - ao desistir, ou diante de um erro não passageiro, para de reservar, espera as tarefas em andamento e então sai com erro;
   - a gravação dos resultados (concluída, falha, adiada e cobertura) usa `withDbRetry`;
   - o log registra só a primeira falha de batimento de cada sequência.
3. `queueCli.ts`:
   - o `plan` usa `withDbRetry`;
   - o novo evento entra no log.
4. `database.ts`: `keepAlive: true` no pool do coletor.

### Fora do escopo

- Novas tentativas no supervisor.
- A conexão própria da rotina do PNCP.
- Os processos que já estão em execução.

## Riscos e pontos de atenção

- **Reserva confirmada sem resposta:** a nova tentativa pode reservar outra tarefa. A primeira fica sem batimento e o supervisor a devolve à fila em 30 minutos.
- **Conclusão confirmada sem resposta:** a nova tentativa não encontra mais a tarefa e registra "perdida" no log, mas no banco ela está concluída.
- **Desistência:** o executor espera as filhas terminarem, o que pode levar horas com o PNCP.

## Critérios de aceite

- Uma queda de até 10 minutos não encerra o executor.
- Os resultados não se perdem em quedas curtas.
- Não ficam processos órfãos.
- Typecheck, testes e build passam.
- A versão é publicada antes das 19h.
