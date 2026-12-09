# Plano para simplificar a busca em Licitações

## Origem

- Ajustes discutidos nas telas locais de Editais e Contratos.
- Classificação `frontend-only`.

## Resumo

Simplificar as duas telas de busca. Em Editais, usar uma lista única e concentrar a alteração das etapas no detalhe e em Meus editais.

## Escopo

### Dentro do escopo

- Remover a faixa **Minhas buscas** de Editais e Contratos, incluindo **Gerenciar buscas** e **Salvar esta busca**.
- Remover o texto de ajuda sobre aspas, hífen e CNPJ das duas telas. Manter os modos **Todas as palavras** e **Qualquer palavra**, a sintaxe de busca e a navegação pelo CNPJ.
- Retirar **Acompanhar** dos cartões de resultados de Editais e remover a coluna **Meus editais** da visualização em tabela.
- Substituir **Abertos** e **Histórico** por uma lista única, ordenada inicialmente pela publicação mais recente, com os filtros existentes.
- Limpar imports, estados, handlers, diálogos e componentes exclusivos dos controles removidos após conferir as referências.

### Fora do escopo

- Alterações em Vigentes e Histórico de Contratos.
- Novos filtros e alterações de comportamento da sintaxe de busca.
- Mudanças nas páginas de buscas salvas, no detalhe do edital, em Meus editais e nos cartões da página de CNPJ.
- Mudanças de API, banco, configuração ou publicação.

## Leitura de contexto

- `AGENT.md` e `CLAUDE.md` definem o fluxo de implementação.
- As duas telas usam `MySearches`. Contratos também consulta buscas salvas para compor resultados.
- `NoticeCard` é usado na busca de Editais e na página de CNPJ. `TrackAction` também é usado no detalhe e em Meus editais.
- A aba Histórico atual aplica a ordenação por publicação decrescente. Links que pedem apenas abertos passam por filtros de busca existentes.

## Impacto por área

### Frontend

Telas de busca de Licitações e componentes que elas consomem. A aba selecionada deixa de determinar a consulta de Editais. A entrada genérica usa todos os editais e ordenação por publicação decrescente.

### Backend

As chamadas continuam usando a API de busca atual.

### Banco de dados

As buscas salvas, as etapas e os vínculos existentes são preservados.

### Infra e publicação

A validação é local. Publicação exige a confirmação prevista no fluxo do projeto.

## Arquivos provavelmente afetados

- `apps/tenders/web/src/screens/SearchScreen.tsx`
- `apps/tenders/web/src/screens/ContractsScreen.tsx`
- `apps/tenders/web/src/components/NoticeCard.tsx`
- `apps/tenders/web/src/components/MySearches.tsx`, se a retirada da faixa eliminar todos os consumidores.
- `apps/tenders/web/src/utils/searchFilters.ts`, se a consulta padrão de Editais precisar ser ajustada no estado da URL.

## Estratégia de implementação

1. Retirar a faixa e o texto de ajuda das duas telas. Remover o fluxo de salvar que era acionado pela faixa e preservar as consultas de buscas salvas que ainda alimentam resultados ou links.
2. Ocultar a ação de acompanhamento nos cartões da tela de Editais e retirar sua coluna da tabela. Preservar a ação nas demais entradas que usam os mesmos componentes.
3. Remover as abas de Editais e usar a consulta geral como padrão. Preservar o recorte quando um link existente pedir editais em aberto, inclusive nos atalhos do painel e em buscas salvas. Revisar o estado vazio e os textos que mencionam as abas.
4. Conferir referências antes de excluir código sem consumidores.

## Segurança, dados e multi-tenant

Manter as permissões e o isolamento por conta das consultas e do acompanhamento. A implementação atua nos pontos de entrada visuais e no estado da busca.

## Validações necessárias

- Executar `npm run typecheck` e os testes existentes do frontend.
- Conferir Editais em cartão e tabela e Contratos em desktop e mobile.
- Conferir os dois modos de busca, os filtros, as URLs que pedem abertos, os links de buscas salvas e a consulta de Contratos baseada em buscas salvas.
- Alterar uma etapa pelo detalhe e conferir a etapa em Meus editais.
- Conferir que os cartões na página de CNPJ continuam com suas ações atuais.

## Testes recomendados

Usar os testes existentes de estado e filtros. A verificação visual deve usar exemplos de edital com prazo futuro e vencido para distinguir a entrada genérica dos links que pedem abertos.

## Riscos e pontos de atenção

- A lista padrão fica mais ampla. A ordenação por publicação prioriza os registros mais recentes.
- Remover uma consulta junto da faixa pode afetar os resultados de Contratos. Manter as dependências consumidas pela consulta e pelos atalhos.
- O cartão é compartilhado com a página de CNPJ. Limitar a remoção do seletor aos resultados de Editais.

## Perguntas em aberto

Nenhuma para o escopo deste plano.

## Critérios de aceite

- Editais e Contratos exibem os dois modos de busca sem a faixa Minhas buscas e sem o texto auxiliar.
- A busca de Editais abre em lista única, ordenada por publicação decrescente, e respeita os links que pedem abertos.
- Cartões e tabela da busca de Editais ficam sem o seletor Acompanhar. O detalhe e Meus editais continuam permitindo alterar a etapa.
- Contratos continua usando buscas salvas onde elas fazem parte da consulta.

## Instruções para /implementar

Aplicar o escopo acima no frontend de Licitações. Executar as validações e registrar o que foi verificado. Seguir o fluxo do projeto para finalização e publicação.
