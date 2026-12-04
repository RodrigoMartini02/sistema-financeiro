# Plano de implementação da coleta municipal

## Origem e resumo

Plano aprovado na conversa em 04/12/2026. Implementação no módulo de Licitações e na operação do coletor. A VPS Linux executa a rotina que hoje depende do Windows, com o Postgres no Render e os arquivos no R2.

## Escopo

- Ativar cobertura municipal em produção com opção explícita de voltar à cobertura nacional. Aplicar o recorte à ingestão do PNCP, buscas, painel, alertas e contagens relacionadas. Preservar acesso ao acervo por seus vínculos existentes e preservar o índice e os arquivos publicados.
- Pausar a coleta suplementar do Compras.gov.br e os vencedores em modo municipal. Filtrar o fluxo nacional do PNCP antes do arquivo bruto, das consultas de termos e da gravação. Registrar a cobertura das execuções e separar o avanço nacional do municipal.
- Permitir reprocessar intervalos pontuais nas duas consultas de contratos. Identificar janelas incompletas e repetir a etapa após uma espera quando houver falha da fonte. A VPS agenda a rotina independentemente de login, com logs de execução e estado de falha.
- Publicar pelo fluxo autorizado em `main`. Instalar o coletor na VPS quando houver um servidor acessível e desligar o agendamento do PC na troca, após validação.

## Impacto e critérios de aceite

Leitura de contexto em `AGENT.md`, `CLAUDE.md` e no README e código de Licitações. API, coletor, interface de busca e configuração Linux são afetados. A validação cobre filtros, compatibilidade nacional, retomada, reparo e os comandos Linux em ambiente de teste. A troca requer confirmar a publicação no R2 e o avanço das duas consultas em dois ciclos.
