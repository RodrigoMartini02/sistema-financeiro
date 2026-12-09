# Plano para alinhar as listas de Editais e Contratos

## Origem

- Discussão sobre a abertura de Contratos, as abas de vigência e a paginação das duas telas.
- Classificação `frontend-only`.
- Decisão aprovada. Contratos abre em **Todos**, por publicação mais recente.

## Resumo

Editais e Contratos usam a mesma estrutura de busca e paginação. Cada lista abre com 30 resultados e permite consultar 10, 30 ou 50 por página. Contratos consulta o acervo da esfera selecionada assim que abre.

## Escopo

### Dentro do escopo

- Substituir a rolagem infinita e o botão **Carregar mais** nas duas telas por **Anterior**, **Próxima** e a quantidade por página, tanto em cartões quanto em tabela.
- Abrir Editais e Contratos por publicação mais recente. Em Contratos, carregar **Todos** sem exigir uma busca salva ou palavras-chave.
- Trocar as abas de Contratos por **Vigência**, com **Todos**, **Vigentes** e **Encerrados**. Em Vigentes, usar vencimento mais próximo como ordenação padrão e carregar as contagens dos atalhos depois da primeira página.
- Preservar os filtros próprios de cada tela, as buscas salvas abertas por link, Monitorados, as ações nos detalhes e a esfera selecionada.

### Fora do escopo

- Download de documentos, tratado em `.plans/licitacoes-download-documentos.md`.
- Alterações em outras listas, nas regras de negócio, na API, no banco ou na configuração de produção.

## Leitura de Contexto

- `AGENT.md` e `CLAUDE.md` definem o fluxo de implementação.
- `SearchScreen.tsx` e `ContractsScreen.tsx` usam `useInfiniteList` com lotes de 50. As duas APIs já aceitam `page` e `perPage`.
- Contratos usa `savedTerms` e depende de termos cadastrados para a entrada genérica. Os links de buscas salvas informam o identificador da busca.
- A API de Contratos aceita o acervo geral com `includeClosed=true`. A tela anterior implementa Histórico restringindo também o vencimento a até ontem.

## Impacto por Área

### Frontend

As duas telas passam a exibir somente a página requisitada. Página e quantidade na URL permitem voltar dos detalhes para o mesmo recorte. Filtros, esfera, ordenação e quantidade iniciam uma nova paginação na primeira página.

### Backend

Reutilizar os parâmetros de busca, vigência, ordenação e paginação já aceitos pelas APIs. A primeira consulta de Contratos passa a abranger vigentes e encerrados da esfera selecionada.

### Banco de Dados

Usar as consultas e os dados atuais, com o isolamento por conta aplicado pela API.

### Infra/Deploy

Validar em ambiente local com dados de teste representativos. O fluxo de publicação no Render depende da confirmação separada do usuário.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/screens/SearchScreen.tsx`
- `apps/tenders/web/src/screens/ContractsScreen.tsx`
- `apps/tenders/web/src/components/ListView.tsx`
- `apps/tenders/web/src/components/ContractFiltersPanel.tsx`
- `apps/tenders/web/src/utils/contractFilters.ts`
- `apps/tenders/web/src/services/queryKeys.ts` e `apps/tenders/web/src/services/listCache.ts`

## Estratégia de Implementação

1. Definir a paginação compartilhada para as duas listas. Aceitar 10, 30 e 50, com 30 por padrão, e identificar a consulta por filtros, página e quantidade. Respeitar os limites indicados pela resposta da API.
2. Aplicar a paginação a cartões e tabela. Preservar filtros, quantidade e posição da lista ao voltar do detalhe. Manter a navegação por registros no detalhe coerente com a página exibida.
3. Remover a dependência de palavras-chave salvas na abertura de Contratos e limpar o formulário e o aviso exclusivos do bloqueio **Crie sua primeira busca**. Preservar a busca explícita pelo identificador salvo.
4. Mapear **Todos** para o acervo geral, **Vigentes** para o recorte ativo e **Encerrados** para vencimentos até ontem, usando a data de Brasília e os limites de vencimento escolhidos. Ler links antigos com `encerrados=1` como **Encerrados**. Conferir também os links por CNPJ, Monitorados e os atalhos de Editais que pedem abertos.
5. Conferir a atualização dos resultados após monitorar um contrato ou mudar o acompanhamento de um edital. Remover apenas código sem consumidores.

## Segurança, Dados e Multi-Tenant

As listas usam a sessão existente de Licitações e o mesmo contexto autorizado de conta. Validar que consultas paginadas e atualizações de cache respeitam os recortes de conta e esfera.

## Validações Necessárias

- Rodar checagem de tipos, testes do frontend e build de Licitações.
- Conferir a lista inicial de Contratos com e sem buscas salvas e testar **Todos**, **Vigentes** e **Encerrados**.
- Percorrer as páginas em desktop e mobile nas duas visualizações. Conferir limites de página, troca de filtros, retorno do detalhe, links antigos e páginas vazias.
- Registrar o tempo da primeira resposta de Contratos sem texto e o tempo das contagens de vencimento com o acervo de validação identificado.

## Testes Recomendados

Cobrir a leitura de links antigos, os tamanhos aceitos, o reinício da paginação e a consulta produzida por cada opção de Vigência. Usar contratos vigentes, vencidos e sem vencimento para verificar os recortes.

## Riscos e Pontos de Atenção

A página de 30 limita o volume devolvido e renderizado. O custo de ordenar e contar o acervo geral continua na API. Se a primeira página apresentar regressão relevante, registrar a medição e avaliar a consulta antes de publicar. Conferir as atualizações de cache que hoje usam o formato da lista infinita.

## Perguntas em Aberto

Nenhuma para iniciar a implementação.

## Critérios de Aceite

- Editais e Contratos abrem na primeira página, com 30 resultados e ordenação por publicação mais recente.
- Contratos apresenta a lista geral sem busca salva e aplica os recortes de Vigência conforme a escolha.
- Cartões e tabela usam a mesma página. A quantidade e os filtros propagam-se corretamente para a URL, a consulta e a navegação de retorno.
- Os links existentes, Monitorados e o acompanhamento continuam operacionais.

## Instruções Para /implementar

Aplicar o escopo no frontend de Licitações. Registrar as medições e as validações de navegação e seguir o fluxo do projeto para finalização.
