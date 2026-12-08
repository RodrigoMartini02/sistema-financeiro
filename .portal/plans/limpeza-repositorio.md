# Limpeza do repositório FinGerence

## Origem e escopo

A auditoria e a lista de limpeza foram aprovadas na conversa de 8 de dezembro de 2026. O trabalho abrange arquivos locais, documentação, o frontend de Finanças e Licitações e imports das duas APIs.

## Execução

1. Arquivar o SQL local de staging, as sete cópias antigas de worktrees do Claude e as duas cópias da skill de execução obsoleta. Remover a instalação legada em `backend/node_modules` e o build gerado em `dist`.
2. Retirar os sete módulos de interface sem uso identificados na auditoria. Limpar os imports sem uso de `users.ts`, `financialAssistant.ts`, `financialCopilot.ts` e `repository.db.test.ts`.
3. Retirar o plano substituído do Início, as tasks entregues de conta e categorias PF e a prova temporária de hospedagem. Atualizar a referência do plano do dashboard e retirar os comandos e o teste exclusivos da prova. O histórico versionado permanece no Git.
4. Corrigir a memória local da coleta com o horário de Brasília, o disparo no logon e a situação confirmada da última rodada.

## Validação

Conferir a lista de exclusões e os arquivos arquivados. Rodar os testes e o build das duas APIs, os testes e a checagem de tipos da raiz e os três builds de frontend com os respectivos testes de publicação. Usar cópias isoladas e manter as suítes com banco de dados desativadas. A revisão de commit e a publicação seguem o fluxo de finalização do projeto.
