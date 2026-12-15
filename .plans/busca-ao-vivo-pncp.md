# Consulta de Editais e Contratos ao vivo no PNCP

## Objetivo

Consultar o PNCP ao pesquisar Editais e Contratos no FinGerence, inclusive para períodos históricos, e abrir os detalhes dos resultados pelo sistema. A pesquisa pode retornar um registro cuja coleta histórica ainda esteja pendente.

## Escopo aprovado

- Integrar a pesquisa interativa das duas telas à API pública do PNCP. Consultas vinculadas à atividade da conta continuam usando os registros e vínculos do FinGerence.
- Reaproveitar os controles de filtros e paginação das telas. Priorizar as consultas documentadas quando o recorte permitir e validar a busca do portal para palavra-chave, ano, município, modalidade e fornecedor.
- Diferenciar resposta vazia, cobertura parcial e indisponibilidade. Limitar tempo e volume das consultas interativas e apresentar a origem dos resultados.
- Abrir o detalhe de um resultado remoto pelo número de controle do PNCP. Preservar os fluxos de favoritos e acompanhamento na conta do solicitante.
- A atualização do coletor, a carga histórica, os Diários Oficiais e o envio ao Render pertencem a etapas próprias.

## Arquivos e contratos afetados

- `apps/tenders/api/src/routes/notices.ts` e `routes/contracts.ts` para as entradas da pesquisa na API de Licitações.
- Serviços de pesquisa e de detalhe de Editais e Contratos em `apps/tenders/api/src/services/` e cliente público compartilhado do PNCP.
- `SearchScreen.tsx`, `ContractsScreen.tsx`, serviços web e componentes de detalhe para os resultados consultados ao vivo.

## Estratégia e riscos

- Encaminhar somente os filtros públicos necessários ao PNCP. Montar as URLs em uma origem fixa e validar as respostas antes de usá-las.
- Cada modalidade pode exigir uma chamada na API documentada de editais. A API documentada de contratos filtra o órgão, com campos de fornecedor disponíveis nos registros retornados. Usar a pesquisa do portal para filtros compatíveis e aplicar os demais critérios ao conjunto retornado. Uma consulta limitada por tempo ou páginas precisa informar a cobertura parcial.
- Aplicar os estados privados da conta com o `accountId` e o usuário da sessão. O vínculo local de um edital remoto pode ser criado sob demanda quando o usuário o abre, pelo controle oficial, usando o esquema existente.
- Manter o acervo integrado disponível como alternativa identificada. Falhas técnicas de uma fonte não devem ser apresentadas como inexistência de resultados.

## Validações e aceite

- Consultar o Pregão 90030/2024 de Governador Celso Ramos/SC, controle `82892373000189-1-000015/2024`, em uma base local que ainda não o contenha. Conferir a presença na busca por município, ano e palavra-chave e a abertura do detalhe.
- Consultar contratos na origem por um recorte conhecido e conferir ano, órgão, fornecedor, paginação e abertura do detalhe.
- Cobrir resultado vazio, resultado parcial, indisponibilidade do portal e funcionamento das consultas já integradas ao acervo. Validar compilação e os testes da interface e da API.
