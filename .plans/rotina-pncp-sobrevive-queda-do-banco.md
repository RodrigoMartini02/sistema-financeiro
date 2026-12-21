# Plano de Implementação: a rotina do PNCP sobrevive a uma queda curta do banco

## Origem

- Arquivo de especificação: diagnóstico da conversa de 2026-12-20. A execução 10500, de contratos diários, caiu às 18h33 com "Connection terminated due to connection timeout". Na 2ª tentativa da tarefa 9228, às 23h30, os contratos diários ficaram com o registro 10967 eternamente "executando" e o reparo de contratos caiu ao inserir em `coleta_execucao`.
- Data do planejamento: 2026-12-20
- Classificação: `backend-only`

## Resumo

Uma queda de conexão do banco no meio de uma etapa da rotina diária derruba a tarefa do PNCP inteira e gasta uma tentativa. As mudanças:
- o registro da execução, no início e no fim, tenta de novo com as esperas da fila;
- a etapa que caiu por queda do banco roda de novo até 2 vezes, depois de 2 min e depois de 5 min;
- erro sem mensagem passa a mostrar o nome e o código.

## Escopo

### Dentro do escopo

- `runs.ts`: `startCollectionRun` e `finishCollectionRun` passam por `withDbRetry`, com o ponto de troca `runRecords` para os testes. A falha marcada como queda do banco fica nos detalhes.
- `dbRetry.ts`: `DB_DROP_DETAIL`, `markDatabaseDrop` e `droppedByDatabase`.
- `dailyRoutine.ts`: `runRetryingDbDrop`, que repete a etapa tanto na execução marcada quanto no erro que escapa, aplicado a toda etapa de `TENDERS_RUNS`.
- `logger.ts`: `errorMessage` de erro sem mensagem vira nome e código.
- README.

### Fora do escopo

- Investigar as quedas no Render, que pede o painel.
- Mudar o pool de conexões.
- Fechar os registros órfãos que já existem.

## Testes necessários

- O banco cai uma vez: a etapa conclui depois de uma pausa de 2 min.
- O banco cai três vezes: a etapa desiste.
- Uma falha por outro motivo não repete.
- O prazo da rotina corta as novas tentativas.
- O erro de banco que escapa da etapa faz a etapa rodar de novo.
- O início do registro cai uma vez e a execução segue.
- Um erro sem mensagem vira nome e código.

## Riscos e pontos de atenção

- Uma etapa que cai sempre leva até 7 min a mais antes de falhar.
- Um registro de início repetido depois de uma queda no meio do INSERT pode deixar uma linha órfã "executando", que é só informativa.

## Critérios de aceite do plano

- Uma queda curta do banco não derruba mais a tarefa do PNCP.
- Os testes e o build passam.
