# Plano: Reorganizar os filtros de Editais

## Origem

- Task: `.plans/tasks/reorganizar-filtros-de-editais.md`
- Classificação: fullstack
- Plano apresentado no chat e aprovado antes da implementação.

## Resumo

Concentrar a busca e os filtros no topo de Editais e ampliar a área de resultados. Usar o prazo de propostas para a situação principal e manter o acesso a editais históricos pela barra principal.

## Escopo

### Dentro do escopo

- Agrupar Localidade, Período, Situação, Modalidade e Mais filtros. Manter os controles fixos com a rolagem na lista. Abrir os painéis de filtro por baixo no celular.
- Reunir UF e município em Localidade. Reunir ano da compra, publicação e encerramento em Período. Mostrar os recortes aplicados.
- Expor Todas, Recebendo propostas e Prazo encerrado. Manter situação administrativa, órgão/CNPJ e valor estimado nos filtros avançados. Mostrar a inclusão de editais sem valor quando houver uma faixa.
- Aceitar número isolado, número com ano, referência de processo e controle PNCP na barra principal. Preservar etiquetas, exclusões, modo da busca, links antigos, buscas salvas, ordenação, paginação e acesso pelo cartão.
- Remover o controle Em Meus editais da busca geral, o campo separado de número e o chip genérico de palavras-chave quando os termos estiverem visíveis.
- Manter consultas amplas no acervo e oferecer a troca de fonte com o mesmo recorte quando o PNCP estiver indisponível.

### Fora do escopo

- Redesenho de Contratos, Meus editais ou outras telas.
- Coleta histórica, novas fontes e publicação.

## Leitura de Contexto

O painel atual usa as listas de domínio de Licitações. A tela já tem controle de fonte e paginação. O campo lateral usa o parâmetro de número da API, que compara grupos de dígitos. Links antigos também usam o filtro de abertos e o prazo mínimo de três dias. O caso de referência é o pregão `90030/2024` de Governador Celso Ramos/SC, controle PNCP `82892373000189-1-000015/2024`.

## Impacto por Área

### Frontend

Reutilizar os seletores, campos de data e painéis flutuantes do projeto. Exibir os filtros ativos junto à barra de busca e dar a largura disponível aos cartões.

### Backend

Usar o prazo efetivo nos dois caminhos de consulta. Recebendo propostas exige encerramento futuro, abertura já iniciada quando informada e situação administrativa compatível. Prazo encerrado exige encerramento no passado ou no instante da consulta. Todas aceita data ausente. Preservar o significado dos filtros antigos.

### Banco de Dados

Usar as colunas vigentes de abertura, encerramento e situação. A mudança dispensa migrations.

### Infra/Deploy

A implementação é local.

## Arquivos Provavelmente Afetados

- Frontend: `SearchScreen.tsx`, `SearchFiltersPanel.tsx`, `TenderSearchForm.tsx`, `searchFilters.ts` e seus testes.
- API: `routes/requestReaders.ts`, `routes/validators.ts`, `services/noticeSearch.ts`, `services/pncpLiveSearch.ts` e seus testes.

## Estratégia de Implementação

1. Propagar a situação de prazo pela URL, pela validação e pelas consultas.
2. Levar referências digitadas para o parâmetro de número existente e manter os termos da busca.
3. Agrupar os filtros no topo e preservar o contexto da lista quando a fonte for trocada.
4. Verificar os cenários com testes existentes e casos de regressão focados.

## Segurança, Dados e Multi-Tenant

Preservar a resolução autenticada da conta e os filtros privados de busca salva e acompanhamento. Enviar ao PNCP somente critérios públicos. Operações de escrita no banco ficam condicionadas à autorização específica.

## Validações Necessárias

Executar os scripts existentes de tipos, testes e build do frontend e da API, com testes de banco desativados. Conferir o comportamento dos controles em desktop e celular.

## Testes Recomendados

- Combinar localidade, publicação, encerramento, modalidade e situação.
- Buscar um dígito, número com zeros iniciais, número e ano, processo e controle PNCP.
- Validar links antigos e casos de prazo antes, no instante e depois do encerramento, além de data ausente e abertura futura.
- Validar a distinção entre indisponibilidade, consulta parcial e pesquisa concluída sem resultados.

## Riscos e Pontos de Atenção

Consultas amplas podem exceder os limites da fonte oficial. Manter a possibilidade de consultar o acervo e o recorte atual. Datas de publicação e encerramento filtram dias de Brasília, enquanto a situação de propostas usa o instante da consulta.

## Perguntas em Aberto

Nenhuma para iniciar a implementação.

## Critérios de Aceite

- Busca e filtros permanecem visíveis durante a rolagem da lista.
- A barra principal cobre identificadores antes atendidos pelo campo separado.
- A situação de propostas considera a hora efetiva e inclui editais que encerram hoje quando o prazo continua aberto.
- A consulta ao acervo funciona sem localidade ou período obrigatórios.
- Links antigos, buscas salvas e acesso pelo cartão continuam funcionais.

## Instruções Para /implementar

Implementar localmente, com as regras de `AGENT.md` e `CLAUDE.md`. Registrar as validações e eventuais limitações.
