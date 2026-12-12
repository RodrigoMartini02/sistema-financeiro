# Task: Refazer a tela de Documentação de Licitações

## Contexto

A rota `/documentacao` de Licitações reúne hoje o cofre da empresa, Pessoas e Sanções. O usuário informou que a tela atual é inviável para o uso pretendido e quer substituí-la pela interface do protótipo [index (11).html](<C:/Users/rodri/Downloads/index (11).html>). O protótipo apresenta Proposta de preço, Documentos de habilitação e Declarações.

## Problema

A tela atual não atende ao fluxo de trabalho pretendido. O protótipo demonstra a interface com dados fictícios e armazenamento no navegador. Para uso real, rascunhos e arquivos precisam estar disponíveis na conta autenticada e os fluxos de anexar e abrir documentos precisam ser verificados.

## Objetivo

Substituir a interface de Documentação por uma área funcional com três abas, independente de editais, tomando o HTML como referência visual e de interação.

## Escopo

### Dentro do escopo

- Proposta de preço. Criar, editar, salvar e reabrir rascunhos. Preencher os itens manualmente, editar quantidades e preços e calcular os totais.
- Documentos de habilitação. Anexar, organizar, buscar e consultar arquivos da empresa na grade. Mostrar categoria, situação e validade quando aplicáveis.
- Declarações. Anexar e abrir arquivos existentes e registrar manualmente o status da assinatura.
- Substituir a interface anterior na rota de Documentação. Identificar o código exclusivo da tela antiga para remoção e os serviços que podem atender à nova versão após validação.
- Definir, no planejamento, o destino de Pessoas e Sanções, seus acessos e os links que hoje apontam para as abas antigas.

### Fora do escopo inicial

- Qualquer vínculo com editais, importação de itens e seleção de documentos por edital.
- Geração de PDF, assinatura eletrônica, confirmação ou envio em portais e emissão automática de certidões.
- Exclusão de arquivos, registros ou cadastros existentes como consequência da troca da interface.

## Impacto Previsto

### Frontend

Refazer o conteúdo da rota de Documentação com as três abas, a grade de preços e as grades de arquivos. Usar a navegação e a sessão de Licitações.

### Backend

Validar upload, abertura e permissões do cofre antes de decidir o reaproveitamento. Identificar o que será necessário para salvar propostas e o status de declarações.

### Banco de Dados

Definir a persistência por conta de propostas, itens e status de declarações. Avaliar a compatibilidade com os registros e arquivos existentes.

### Infra/Deploy

Usar o armazenamento privado de arquivos do produto. A publicação no Render exige confirmação explícita.

## Segurança e Dados

- Restringir rascunhos, documentos e declarações à conta autenticada e validar permissões no backend.
- Armazenar arquivos privados no R2 com acesso temporário autorizado. Usar os dados reais da conta no lugar das informações de demonstração do protótipo.
- Preservar arquivos e cadastros existentes na transição. Qualquer exclusão de dados exige autorização própria.
- Preservar o `.env` e os segredos. Solicitar confirmação explícita antes de executar migrações.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/screens/DocumentationScreen.tsx`, `apps/tenders/web/src/utils/vault.ts` e `apps/tenders/web/src/components/VaultDocumentsTab.tsx`.
- `apps/tenders/web/src/components/VaultPeopleTab.tsx` e `apps/tenders/web/src/components/SanctionsTab.tsx`, conforme o destino definido no planejamento.
- `apps/tenders/web/src/services/vaultService.ts` e `apps/tenders/api/src/routes/vault.ts`, conforme o resultado da validação do cofre.

## Critérios de Aceite

- A rota de Documentação mostra Proposta de preço, Documentos de habilitação e Declarações conforme a referência do HTML.
- É possível criar e reabrir um rascunho com itens digitados manualmente e conferir os totais após editar quantidades e preços.
- É possível anexar um documento da empresa, encontrá-lo pelos controles da grade e abrir o arquivo com a permissão correta.
- É possível anexar e abrir uma declaração e recuperar o status manual da assinatura após recarregar a tela.
- Os três fluxos funcionam sem selecionar edital. Uma conta não consegue ler ou alterar os dados de outra.
- O destino de Pessoas e Sanções e o tratamento dos links antigos estão definidos antes da retirada das abas. A substituição da interface preserva os dados existentes.

## Perguntas Para o Planejamento

- Onde ficarão Pessoas e Sanções e como tratar os links e avisos que hoje abrem essas abas?
- Quais fluxos do cofre atual funcionam de ponta a ponta e quais precisam de correção ou substituição?
- Quais campos e regras de cálculo da grade de proposta, incluindo descontos e arredondamentos, devem entrar na primeira versão?
- Como guardar rascunhos e declarações e disponibilizar os arquivos já existentes na nova interface?

## Instruções Para /planejar

- Usar esta task e o HTML como entrada. Ler `AGENT.md` e `CLAUDE.md` e inspecionar os arquivos citados.
- Gerar o plano em `.plans/` após aprovação. Manter a etapa de planejamento dedicada ao escopo e às decisões técnicas.
- Seguir o fluxo local do FinGerence, com confirmação separada para publicação.
