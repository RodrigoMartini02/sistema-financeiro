# Task: Reorganizar os filtros de Editais

## Contexto

Editais tem uma barra de pesquisa com etiquetas, uma coluna lateral de filtros e chips sobre a lista. Localidade e Modalidade aparecem na lateral, enquanto Publicação, Ano da compra e Situação ficam em Mais filtros. Encerramento ocupa outra seção. A lista também exibe um chip genérico de palavras-chave quando as etiquetas aplicadas já estão na barra.

Em produção, a busca por `90030/2024` encontrou o pregão ao selecionar Governador Celso Ramos/SC. Somente com o número e o ano, a consulta ampla ao PNCP retornou indisponibilidade. O controle completo do PNCP permite consultar a contratação diretamente. [Pregão 90030/2024 no PNCP](https://pncp.gov.br/app/editais/82892373000189/2024/15)

## Problema

Os filtros que ajudam a encontrar uma oportunidade ou um edital conhecido estão espalhados. O usuário precisa percorrer a lateral para descobrir ou revisar o recorte. A Situação atual prioriza estados administrativos, como Divulgada e Suspensa. O prazo para enviar propostas é uma informação diferente que precisa estar acessível na mesma área.

## Objetivo

Deixar a busca e seus principais recortes visíveis no topo de Editais. Facilitar a consulta por objeto ou identificador e dar mais espaço à lista de resultados.

## Escopo

### Dentro do escopo

- Colocar **Localidade**, **Período**, **Situação**, **Modalidade** e **Mais filtros** logo abaixo da barra de busca. Mostrar as seleções atuais nos controles e manter a barra e os filtros visíveis durante a rolagem dos resultados.
- Reunir UF e município em **Localidade**, com pesquisa por nome de município. Quando o usuário selecionar um município, exibir também a UF correspondente.
- Reunir **Publicação**, **Encerramento** e **Ano da compra** em **Período**, com rótulos distintos. Preservar a possibilidade de combinar os recortes que hoje podem ser usados juntos.
- Dar destaque a **Todas**, **Recebendo propostas** e **Prazo encerrado** em **Situação**. Manter opções administrativas, como Suspensa, Revogada e Anulada, nos filtros avançados.
- Colocar **Órgão/CNPJ** e **Valor estimado** em **Mais filtros**. Mostrar **Incluir editais sem valor** dentro de Valor estimado quando houver uma faixa definida.
- Retirar a coluna lateral. Retirar da busca geral o controle **Em Meus editais**, pois o acompanhamento tem área própria. Retirar o chip genérico **Busca por palavras-chave** quando as etiquetas aplicadas já estiverem visíveis.
- Retirar o campo separado de **Número, processo ou controle** depois de validar que a barra principal cobre número isolado, número e ano, processo e controle completo do PNCP. Preservar os links existentes com os parâmetros de número e ano.
- Permitir consultas amplas pelo acervo. Quando a consulta ampla ao PNCP falhar, oferecer o recorte por localidade ou órgão como forma de refazer a pesquisa.
- Preservar as buscas salvas, as etiquetas, a ordenação e a abertura pelo cartão.

### Fora do escopo inicial

- Reformulação das telas Contratos e Meus editais.
- Novas fontes, coleta histórica e ampliação da cobertura nacional do acervo.
- Publicação em produção.

## Impacto Previsto

### Frontend

- Reorganização do cabeçalho de Editais e da área rolável de resultados. No celular, os recortes principais ficam acessíveis a partir do topo.
- Revisão dos estados e dos filtros ativos para concentrar cada ajuste em um único controle visível.

### Backend

- Verificar os ajustes necessários para reconhecer números isolados e filtrar pelo prazo efetivo de propostas na fonte oficial e no acervo.
- Preservar a compatibilidade dos parâmetros já usados por links do sistema.

### Banco de Dados

- Sem alteração de banco identificada inicialmente.

### Infra/Deploy

- Sem impacto de infra/deploy identificado inicialmente.

## Segurança e Dados

- Preservar o escopo da conta e do usuário nos favoritos, no acompanhamento e nas buscas salvas. Encaminhar ao PNCP somente os critérios públicos necessários à consulta.
- Migrations exigem confirmação explícita. Preservar os arquivos `.env` e as credenciais.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/screens/SearchScreen.tsx`
- `apps/tenders/web/src/components/SearchFiltersPanel.tsx`
- `apps/tenders/web/src/components/ResponsiveSearchFilters.tsx`
- `apps/tenders/web/src/components/TenderSearchForm.tsx`
- `apps/tenders/web/src/utils/searchFilters.ts`
- `apps/tenders/api/src/routes/requestReaders.ts`
- `apps/tenders/api/src/routes/notices.ts`
- `apps/tenders/api/src/services/pncpLiveSearch.ts`
- `apps/tenders/api/src/services/noticeSearch.ts`

## Critérios de Aceite

- Localidade, Período, Situação e Modalidade podem ser alterados no topo. O usuário identifica os recortes ativos sem abrir Mais filtros. A lista rola abaixo dos controles e usa o espaço antes ocupado pela lateral.
- **Período** distingue data de publicação, prazo de encerramento e ano da compra. **Recebendo propostas** e **Prazo encerrado** distinguem editais que vencem em horários diferentes no mesmo dia.
- O usuário consegue consultar `90030/2024` com Governador Celso Ramos/SC pela barra principal e localizar o mesmo pregão pelo controle `82892373000189-1-000015/2024`. A retirada do campo separado depende também da validação do número isolado e da abertura de links antigos.
- A busca geral apresenta as etiquetas aplicadas uma vez. O filtro **Em Meus editais** sai da busca geral, e a área de acompanhamento continua acessível pelo menu.
- O usuário consegue buscar no acervo sem preencher localidade ou período. Uma falha da consulta ampla ao PNCP apresenta a opção de refazer por UF, município ou órgão.

## Perguntas Para o Planejamento

- Como exibir a regra atual de prazo mínimo de três dias de modo que quem seleciona **Recebendo propostas** consiga ver também os editais que encerram hoje?
- Qual consulta atende melhor o número isolado na barra em comparação com o campo atual, e quais links existentes precisam de validação?
- Em quais falhas da consulta ampla ao PNCP a tela deve manter os resultados já disponíveis no acervo e em quais deve oferecer a troca de fonte?

## Instruções Para /planejar

- Usar esta task como entrada, ler `AGENT.md` e `CLAUDE.md` e inspecionar os arquivos citados.
- Gerar o plano em `.plans/` e aguardar aprovação antes da implementação.
- Usar o fluxo local do projeto na `main`.
