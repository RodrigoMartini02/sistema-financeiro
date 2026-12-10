# Task para padronizar a busca em Editais e Contratos

## Contexto

Editais e Contratos já têm um campo principal com o botão **Buscar**. A versão publicada de Editais acrescentou o botão **Palavras-chave do meu ramo**, que abre outro campo para cadastrar termos. Contratos ainda exibe os seletores **Todas as palavras** e **Qualquer palavra** abaixo da busca principal. As duas telas já consultam acervos paginados e reconhecem a entrada de um CNPJ válido.

A versão atual de Editais grava a preferência por usuário e conta. Seu recorte personalizado combina os termos com `OU`. Contratos usa critérios textuais próprios e também sabe combinar termos com `OU`. A sintaxe da busca principal hoje tem suporte a frases entre aspas e exclusões e não interpreta uma lista por vírgulas da mesma forma que o editor de Editais.

## Problema

A pessoa precisa descobrir qual controle usar para aplicar palavras-chave em Editais e encontra outra interação para a mesma finalidade em Contratos. A diferença dificulta reutilizar o que ela aprendeu em uma página na outra.

## Objetivo

Usar o campo principal existente de cada página como a entrada única para buscas textuais. A pessoa digita as palavras-chave e aplica a consulta com **Buscar** ou Enter. O formato e a regra de correspondência são iguais em Editais e Contratos.

## Escopo

### Dentro do escopo

- Reaproveitar o campo e o botão **Buscar** existentes em cada tela. Remover o editor separado, seus botões e os seletores visíveis de combinação de palavras nas listas.
- Aceitar uma palavra, uma frase ou vários termos separados por vírgulas. Uma entrada como `software, sistemas, tributário, escolar` corresponde a registros que contenham pelo menos um dos quatro termos. Uma entrada como `sistema de gestão escolar` é tratada como uma frase.
- Ao limpar o campo e executar a busca, retirar o recorte por palavras-chave da consulta atual. Filtros como esfera, UF, modalidade e vigência continuam participando quando aplicáveis.
- Preservar buscas salvas, links existentes, abertura pelo CNPJ e o recorte de fornecedor quando Contratos for exibido dentro da página de um concorrente.
- Manter o carregamento da primeira página e a navegação paginada, com a contagem total em segundo plano.

### Fora do escopo inicial

- Mudanças na coleta, nas fontes, nos downloads e nas buscas de Finanças.
- Alterações nas regras de alertas e notificações.
- Executar migrações ou publicar em produção na etapa de registro da task.

## Impacto Previsto

### Frontend

Simplificar as duas telas e revisar o comportamento ao enviar, limpar ou voltar no navegador. Avaliar o reaproveitamento dos padrões já usados pelos formulários locais.

### Backend

Verificar se o formato das entradas pode ser traduzido para os critérios que as duas APIs já aceitam. Garantir que página e total usem os mesmos termos e filtros no PostgreSQL de Editais e no leitor de Contratos.

### Banco de Dados

A preferência de Editais já existe. Avaliar seu reaproveitamento conforme a decisão sobre persistência. Preservar os termos cadastrados e as buscas salvas.

### Infra/Deploy

Validar a primeira carga e a latência de buscas com termos amplos dos dois acervos. Seguir o fluxo de confirmação para publicação no Render.

## Segurança e Dados

- Resolver preferências e buscas salvas por usuário autenticado e conta validada.
- Validar formato, tamanho e quantidade de termos seguindo os limites da API.
- Manter a aprovação específica para migrações e alterações de configuração.

## Arquivos Provavelmente Afetados

- Formulários e filtros das páginas em `apps/tenders/web/src/screens/SearchScreen.tsx`, `apps/tenders/web/src/screens/ContractsScreen.tsx`, `apps/tenders/web/src/utils/searchFilters.ts` e `apps/tenders/web/src/utils/contractFilters.ts`.
- Paginação compartilhada em `apps/tenders/web/src/hooks/useSearchListPage.ts`.
- Leitura das consultas e interpretação dos termos em `apps/tenders/api/src/routes/notices.ts`, `apps/tenders/api/src/routes/contracts.ts`, `apps/tenders/api/src/routes/requestReaders.ts` e `apps/tenders/api/src/services/searchText.ts`.
- Preferência já publicada em `apps/tenders/api/src/services/noticeInterests.ts`, se o planejamento concluir que o fluxo deve continuar gravando termos.

## Critérios de Aceite

- Cada página tem um campo de busca textual e o botão **Buscar** que já existe. A busca por palavras-chave funciona diretamente ali, sem abrir um segundo formulário.
- O mesmo texto com palavras separadas por vírgula usa o mesmo critério de correspondência nas duas páginas. As frases com espaços mantêm seu sentido.
- Digitar apenas atualiza o campo. **Buscar** e Enter executam a consulta e retornam à primeira página. Limpar e executar a busca volta ao acervo do recorte atual, com os demais filtros selecionados.
- A navegação por CNPJ, os links de buscas salvas e a lista contextual de contratos de um concorrente funcionam após a mudança.
- Editais e Contratos carregam os primeiros 30 registros no tamanho padrão. Os cartões e a navegação para a página seguinte ficam disponíveis enquanto o total é calculado.

## Perguntas Para o Planejamento

- **Buscar** aplica os termos somente à consulta atual ou também atualiza a preferência de entrada? Qual é o efeito de limpar o campo sobre os termos que já foram gravados?
- Se houver uma preferência de entrada nos dois acervos, a mesma lista vale para Editais e Contratos ou a pessoa pode ter listas independentes? Considerar a preferência de Editais que já está em uso.
- Como preservar as buscas com aspas e exclusões junto da entrada por vírgulas, inclusive em URLs que já carregam o modo de combinação?

## Instruções Para /planejar

- Usar esta task como entrada e considerar a decisão anterior em `.plans/licitacoes-palavras-chave-do-ramo.md` ao avaliar a persistência.
- Ler `AGENT.md` e `CLAUDE.md` e inspecionar os pontos afetados antes de propor o plano em `.plans/`.
- Resolver as perguntas sobre persistência e compatibilidade antes da implementação. Apresentar o plano para aprovação conforme o fluxo do projeto.
