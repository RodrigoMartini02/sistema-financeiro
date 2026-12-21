# Plano de Implementação: a rotina do PNCP espera a trava em vez de falhar

## Origem

- Arquivo de especificação: diagnóstico da conversa de 2026-12-20 (tarefa 9228 falhou às 22h03 com as etapas de contratos puladas por "coleta já em execução")
- Data do planejamento: 2026-12-20
- Classificação: `backend-only`

## Resumo

Na fila, a coleta do PNCP roda a rotina diária (`dailyRoutineCli.ts`). Uma etapa cuja trava do banco está ocupada é pulada com "coleta já em execução". Nos contratos diários, etapa pulada é falha: a tarefa gasta uma tentativa mesmo com a varredura de editais concluída. Desde bbcb35c5, a publicação de diários roda junto com o PNCP e pega por lotes curtos a trava dos contratos (contratos vindos de diários) e a das coletas (edital municipal novo). Passa a valer o seguinte: a etapa pulada por trava ocupada tenta de novo a cada 1 min, por até 30 min e dentro do prazo da rotina.

## Escopo

### Dentro do escopo

- `runWaitingForLock` em `dailyRoutine.ts`, aplicado a toda etapa de `TENDERS_RUNS`.
- Constante `COLLECTOR_LOCK_BUSY` exportada por `runs.ts`, no lugar da string repetida.
- Pausa injetável para os testes.
- README na seção da fila única.

### Fora do escopo

- Quedas de conexão do banco na coleta de contratos (plano separado).
- A tentativa da coleta de contratos com o PNCP incompleto, que fica como está.

## Impacto por área

### Backend

`dailyRoutine.ts` (espera pela trava) e `runs.ts` (constante).

### Banco de dados

Sem impacto esperado.

### Infra/Deploy

Nova versão do coletor. Reiniciar a fila sem PNCP em execução e retomar as fontes `diarios-r2` e `diarios-r2-acervo`.

## Testes necessários

- A trava ocupada duas vezes: a terceira tentativa conclui depois de duas pausas.
- A trava sempre ocupada: desiste em 30 min e devolve a etapa pulada.
- O prazo da rotina corta a espera.
- Uma etapa pulada por outro motivo não espera.

## Riscos e pontos de atenção

- O PNCP pode passar até 30 min a mais esperando. O executor da fila continua enviando o sinal de vida da tarefa.
- A rotina agendada no Render (suspensa) também passa a esperar antes de adiar.

## Critérios de aceite do plano

- Uma trava segurada por pouco tempo não derruba mais a coleta do PNCP.
- Os testes e o build passam.
