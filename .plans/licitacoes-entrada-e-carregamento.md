# Plano: Entrada e carregamento de Licitações

## Origem

- Pedido aprovado de revisão do fluxo entre o login e os primeiros dados de Licitações, com diagnóstico de banco e limpeza do código desse fluxo.
- Classificação: fullstack, com diagnóstico de PostgreSQL e DuckDB.
- Fluxos existentes relacionados: [listas e paginação](licitacoes-listas-e-paginacao.md), [cartões e paginação no rodapé](licitacoes-cartoes-e-paginacao-no-rodape.md) e [painel de gestão](licitacoes-dashboard-gestao.md).

## Resumo

O usuário autentica no formulário e segue para a interface de Licitações. A estrutura da tela fica disponível enquanto o conteúdo carrega. A abertura consulta o contexto essencial da conta, prioriza a rota solicitada e deixa cobranças e telas secundárias para o momento em que forem usadas. Editais e Contratos reaproveitam resultados recentes no mesmo contexto e mantêm os cartões visíveis durante a paginação.

A implementação começa pela comparação de tempos, consultas e tamanho do JavaScript inicial. Os ajustes de banco devem aproveitar evidências dessa comparação. A investigação inclui tabelas e índices do fluxo e o custo da leitura do acervo de contratos.

## Escopo

### Dentro do escopo

- Entrada em Licitações por senha e Google, retorno ao endereço interno solicitado e tratamento de falhas, cancelamento e sessão vencida.
- Estrutura inicial do app, checagem de acesso, primeira carga do Início e abertura direta de uma rota de Licitações.
- Primeira carga de Editais e Contratos, paginação, revisita e troca de conta ou esfera.
- Diagnóstico e otimizações comprovadas nas consultas usadas por esses fluxos, com inventário das tabelas e índices relevantes.
- Limpeza de estados, chamadas e auxiliares sem uso demonstrado na interface revisada.
- Validação de regressão no login compartilhado com Finanças e nos builds dos dois produtos.

### Fora do escopo

- Alterações de schema, migrations, criação ou remoção de índices, descarte de tabelas e mudanças nas configurações de produção. Uma proposta estrutural fundamentada será tratada em aprovação própria.
- Redesenho do painel, retirada de indicadores, mudança de cobertura ou regras de coleta, republicação do acervo e revisão ampla de outros módulos.
- Mudança do filtro inicial de Contratos, da contagem exibida ou do modelo de paginação. A referência é Contratos em **Todos**, ordenação inicial atual, **30 por página**, opções **10, 30 e 50** e rodapé com **Página X de Y**.
- Retirada de rotas públicas, atalhos legados ou contratos de API com consumidores ainda em uso ou sem evidência suficiente de desuso.

## Leitura de Contexto

- `LoginPage.tsx` indica **Entrando…** no botão de senha. O callback do Google substitui o conteúdo do formulário e grava a mesma sessão por outro caminho. A condição que substitui o formulário torna redundante o estado de carregamento passado ao botão do Google.
- O `state` atual distingue Finanças de Licitações por um valor fixo. O retorno abre o modal pelo `PublicLayout`, e o processamento ocorre no `LoginPage`. O destino de Licitações hoje aponta sempre para o Início.
- `TendersApp` monta as rotas após `/access`. A rota consulta assinatura e quantidade de pessoas para calcular a cobrança. A interface inicial usa conta e permissões. A resposta completa de `/access` tem testes de contrato, e a área de cobrança já consulta sua própria rota.
- O build local de referência tem cerca de **833 kB de JavaScript**, ou **242 kB em gzip**, no arquivo de entrada de Licitações. As rotas secundárias e Configurações entram no grafo desse arquivo.
- O Início usa `/dashboard?compact=1`. Os agregados de mercado já têm cache de cinco minutos por cobertura. O resumo de concorrentes e o sino fazem consultas próprias na abertura. O `Server-Timing` existente do painel começa após os middlewares de autenticação e acesso.
- O hook de lista separa a consulta por página. Uma página sem cache fica pendente e substitui os cartões. As mutações já atualizam cartões em cache e invalidam listas cujo resultado depende de favoritos ou acompanhamento. A troca de conta no menu recarrega o documento para descartar esse cache.
- O teste local sintético de Contratos mostrou custo da contagem em buscas amplas e pouca diferença quando a primeira página tem poucos resultados. Ele não representa o tempo da aplicação em produção. O PostgreSQL local consultado durante a análise tinha seis editais.
- Passaram, na revisão, os testes dos workspaces do site, Licitações e interface compartilhada e 25 testes direcionados da API. Essa referência é de comportamento atual.

## Impacto por Área

### Frontend

Fluxo compartilhado do site, conclusão do login de Licitações, estrutura do app, divisão do código carregado por rota, estados de erro e carregamento e reutilização de páginas das duas listas.

### Backend

Projeção leve de acesso, instrumentação de rotas e dependências, tratamento de demora no fluxo Google e ajustes justificados nas consultas. Os contratos públicos de sessão, permissões, filtros e paginação orientam a compatibilidade.

### Banco de Dados

Diagnóstico do PostgreSQL de Licitações para identidade, acesso, painel e Editais e do DuckDB para a leitura dos arquivos Parquet de Contratos. Medir as consultas atuais, conferir planos e inventariar índices e dependências. A estrutura das tabelas e arquivos integra a investigação, e uma mudança estrutural segue autorização própria.

### Infra/Deploy

Validar as duas entradas de build, o carregamento dos trechos de JavaScript, o proxy do site e a abertura direta sob `/licitacoes/app`. Verificar compatibilidade entre frontend e API durante a publicação no Render. A publicação depende de confirmação explícita no fluxo de finalização.

## Arquivos Provavelmente Afetados

| Área | Arquivos verificados |
| --- | --- |
| Login e retorno | `apps/site/src/screens/public/LoginPage.tsx`, `apps/site/src/screens/public/components/PublicLayout.tsx`, `apps/site/src/utils/authNavigation.ts`, `apps/site/src/services/authService.ts`, `apps/site/src/services/session.ts` |
| Sessão, entrada e interface | `apps/tenders/web/src/TendersApp.tsx`, `apps/tenders/web/src/layout/TendersShell.tsx`, `apps/tenders/web/src/hooks/useTenderAccess.ts`, `apps/tenders/web/src/utils/gateState.ts`, `apps/tenders/web/src/services/session.ts`, `packages/ui/src/auth/session.ts` |
| Carregamento e listas | `apps/tenders/web/src/screens/DashboardScreen.tsx`, `apps/tenders/web/src/screens/SearchScreen.tsx`, `apps/tenders/web/src/screens/ContractsScreen.tsx`, `apps/tenders/web/src/components/ListPagination.tsx`, `apps/tenders/web/src/hooks/useSearchListPage.ts`, `apps/tenders/web/src/services/queryKeys.ts`, `apps/tenders/web/src/services/listCache.ts`, `apps/tenders/web/src/services/tendersApi.ts`, `apps/tenders/web/src/services/tendersApiError.ts` |
| Limpeza no cliente | `apps/tenders/web/src/services/overviewService.ts`, `apps/tenders/web/src/utils/dashboard.ts` e seus testes |
| Acesso e métricas na API | `apps/tenders/api/src/routes/auth.ts`, `apps/tenders/api/src/routes/overview.ts`, `apps/tenders/api/src/routes/notices.ts`, `apps/tenders/api/src/routes/contracts.ts`, `apps/tenders/api/src/utils/serverTiming.ts`, `apps/tenders/api/src/middleware/authenticate.ts`, `apps/tenders/api/src/middleware/tenderAccess.ts`, `apps/tenders/api/src/services/googleAuth.ts` |
| Diagnóstico de dados | `apps/tenders/api/src/db/pool.ts`, `apps/tenders/api/src/db/identity.ts`, `apps/tenders/api/src/db/schema.ts`, `apps/tenders/api/src/services/access.ts`, `apps/tenders/api/src/services/subscription.ts`, `apps/tenders/api/src/services/dashboard.ts`, `apps/tenders/api/src/services/dashboardMarket.ts`, `apps/tenders/api/src/services/savedSearchMatches.ts`, `apps/tenders/api/src/services/noticeSearch.ts`, `apps/tenders/api/src/services/contractSearch.ts`, `apps/tenders/api/src/contractStore/queries.ts` e `apps/tenders/api/src/contractStore/reader.ts` |

## Estratégia de Implementação

### 1. Registrar a referência e instrumentar os pontos críticos

- Registrar versão, ambiente, tamanho do acervo, rota, esfera, tipo de filtro, tamanho de página e condição do cache de cada comparação. Identificar a revisão do acervo em Contratos.
- Medir o caminho do clique ao primeiro conteúdo que o usuário consegue usar, a montagem da estrutura do app, os tempos HTTP e a transferência/compressão do JavaScript inicial. Distinguir retomada do cache do navegador de serviço e acervo recém-iniciados.
- Reaproveitar `Server-Timing`. Medir login, autorização de acesso, agregados do painel, preparação e consulta das listas. Incluir autenticação e autorização na duração atribuída ao pedido, sem somar durações de blocos executados em paralelo como se fossem sequenciais.
- Nas listas, medir página e total separadamente. Em Contratos, distinguir fila, leitura e execução dentro do leitor. Usar nomes fixos para as fases, sem valores de filtros, documentos, senhas, tokens ou corpos de respostas nas métricas.
- Comparar primeira abertura, repetição, troca de página e volta à página anterior. Incluir sem filtro, município com muitos ou poucos resultados e palavra-chave. Informar a mediana e o percentil 95 quando houver amostras suficientes. Se houver poucas amostras, registrar as durações com essa limitação.

### 2. Unificar a conclusão do login e o retorno

- Reaproveitar a gravação de sessão e a navegação de sucesso para senha e retorno Google. Manter feedback localizado e bloquear envios repetidos. Uma falha devolve controle ao formulário e preserva o destino válido para nova tentativa.
- Usar `state` aleatório por tentativa de Google, associado ao produto e à tentativa no navegador, com validade e consumo único. Validar antes da troca do código, inclusive no caminho que abre o modal. Tratar retorno inválido, expirado, já consumido e cancelado. Remover código e parâmetros de autorização do endereço.
- Definir prazo de resposta para o fluxo interativo, incluindo as chamadas ao Google, e manter a troca do código como operação de tentativa única. Oferecer nova tentativa pelo formulário quando o código anterior perder validade.
- Associar endereço de retorno à sessão de aba da solução. Depois do login, aceitar somente caminho interno validado sob `/licitacoes/app`. Preservar query e fragmento válidos. Usar o Início como padrão para destinos ausentes ou inválidos. Manter a resolução específica de Finanças e as funcionalidades de cadastro e recuperação do formulário compartilhado.

### 3. Abrir a interface com o contexto essencial

- Reusar a estrutura visual e o componente de carregamento de conteúdo. Enquanto o contexto chega, mostrar a interface sem ações ou informações privadas habilitadas. Resolver redirecionamentos fora da renderização direta. Após a verificação, montar a rota solicitada, incluindo URLs abertas diretamente.
- Usar uma projeção leve na rota `/access` para o arranque do cliente. Conta, contas disponíveis, papel e permissões continuam vindo do contexto validado no backend. A leitura de valores e quantidade de pessoas fica fora dessa abertura. Preservar o formato completo para o contrato existente e a leitura de cobrança onde ela é usada.
- Tratar `401` como fim da sessão de Licitações, com descarte dos dados do cliente e retorno ao login. Preservar `402` e a diferença entre titular e colaborador, `403` sem acesso e `404` conforme as regras atuais de conta. Tratar falhas transitórias com mensagem localizada e possibilidade de tentar novamente.
- Dividir por rota o código de telas secundárias e carregar Configurações quando abertas. Reutilizar a estrutura na espera por um trecho do app. Medir o preço dessa divisão na navegação direta e na troca de tela para evitar trocar uma espera de lugar.
- Priorizar a consulta principal da rota aberta. Medir concorrentes e sino antes de mudar sua ordem. Reutilizar o cache atual de agregados de mercado. Para leituras interativas, rever o prazo e as retentativas automáticas, distinguindo falha transitória de acervo em preparação. Preservar atualização em segundo plano onde houver função clara.

### 4. Manter a navegação coerente enquanto os dados chegam

- Reutilizar a página anterior somente quando muda a página do mesmo recorte. A identidade precisa considerar sessão, conta, esfera, filtros, ordenação e quantidade. Mudança de recorte aplica a página inicial e o carregamento localizado daquela nova consulta.
- Distinguir a página solicitada da página representada pelos cartões durante a transição. O rodapé, o limite de última página e a navegação entre detalhes devem usar a resposta efetivamente exibida. Ajustar uma página fora do intervalo somente com dados confirmados da consulta nova.
- Cancelar leituras superadas com o sinal disponível e impedir que uma resposta tardia mude filtros, posição ou conteúdo de um contexto mais recente. No retorno a uma página consultada, mostrar os dados recentes no mesmo contexto e atualizar quando necessário.
- Preservar as atualizações de favoritos e acompanhamento e as invalidações relevantes. Se o cache ganhar novas dimensões, revisar a extração dos filtros no `listCache` e os prefixos usados pelas mutações. Preservar foco, posição e abertura de detalhes ao navegar por teclado ou pelo histórico.
- A troca de conta já descarta o cliente de consultas por recarga. Preservar esse isolamento. Se for possível reduzir a recarga com segurança, limpar e cancelar as consultas privadas antes de montar a conta nova e testar respostas em trânsito, inclusive um erro `401` tardio. Sair ou expirar sessão retira os dados da tela e do cache de Licitações.

### 5. Investigar e otimizar os acessos aos dados

| Fluxo | Investigação e decisão |
| --- | --- |
| Login e acesso | Medir busca de identidade, vínculo, conta, permissões e assinatura. Verificar uso dos índices e número de idas ao PostgreSQL. Priorizar retirar a consulta de cobrança da abertura. Consolidar leituras apenas quando preservar as regras de titular, colaborador, admin e conta selecionada. |
| Início | Medir cada agregado do painel compacto e a espera por conexão. Separar agregado público com cache de dados pessoais da conta. Testar conta com e sem buscas salvas e com concorrentes monitorados. |
| Editais | Ler o plano da página e do total com esfera, ordenação, município e busca textual. Investigar o filtro por esfera normalizada, o índice de publicação e as junções de acompanhamento e favorito conforme o filtro. Preservar resultados, ordenação estável, total e escopo da consulta. |
| Contratos | Medir fila, ordenação, linhas/arquivos lidos, página e total no DuckDB com a mesma revisão do acervo. Comparar `Todos`, filtros seletivos e páginas mais profundas. Medir separadamente os acessos ao PostgreSQL usados por preferências e favoritos. |
| Inventário | Mapear tabelas, índices, chaves e consultas correspondentes. Conferir consumidores, tarefas periódicas e histórico antes de propor retirada. Considerar custo de escrita, coleta, tamanho, retenção e janela de observação. |

- Verificar o destino antes de acessar o banco. Para consultas de leitura, usar plano e métricas sobre base representativa e transação somente leitura. Usar `EXPLAIN (ANALYZE, BUFFERS)` em PostgreSQL e `EXPLAIN ANALYZE` em DuckDB quando o ambiente comportar essa execução. Usar estatísticas existentes caso estejam disponíveis.
- Se a contagem se mostrar relevante, priorizar evitar repetição comprovada sem perder exatidão no recorte mostrado. Qualquer reutilização deve considerar conta, filtros, cobertura, favoritos, acompanhamento e atualização do acervo. Validar a versão simples e o ganho antes de manter lógica adicional.
- Alterações de consulta usam Drizzle quando ele cobre a operação. SQL necessário ao plano mantém parametrização e filtros de conta. Uma proposta de índice, remoção de tabela ou alteração de schema deve documentar plano atual e proposto, impacto em escrita/coleta, compatibilidade e reversão. O runner atual envolve as migrations em transação, o que precisa ser considerado em propostas de operação concorrente de índice.

### 6. Retirar resíduos confirmados

- Remover o estado de carregamento do Google substituído pelo fluxo comum e as chamadas e funções antigas do painel encerradas no cliente. Revisar `fetchExpiringContracts`, a chave de consulta antiga para esse cartão e os utilitários de vencimento cobertos apenas por seus testes. Atualizar os testes que descrevem o comportamento retirado.
- Validar referências em frontend, links existentes, documentação e API antes de retirar compatibilidade. As rotas antigas ainda servem respostas com testes de contrato, e a lista infinita ainda é usada em CNPJ e coleta. Preservar os consumidores ativos e as fronteiras intencionais entre produtos.

## Segurança, Dados e Multi-Tenant

- Autorizar cada rota protegida no servidor. Identidade e conta efetiva derivam do token validado e do vínculo no banco de Licitações. A conta enviada pelo cliente é apenas a seleção a validar.
- Manter as sessões dos produtos independentes, e o retorno validado na mesma solução e origem. Evitar expor estado OAuth, código, dados cadastrais e credenciais em logs e métricas.
- Isolar dados privados por conta, usuário e sessão. A renderização em cache depende do contexto ainda ativo. Mudança de conta, logout e perda de acesso cancelam ou invalidam dados antigos.
- Tratar lógica de favoritos e acompanhamentos como privada mesmo quando o acervo consultado é público. Manter o acesso ao banco em leitura durante o diagnóstico e a autorização explícita para mudanças estruturais.

## Validações Necessárias

- Rodar `npm run typecheck`, testes dos workspaces, `npm run build:main`, `npm run build:tenders` e `npm run test:build` a partir da raiz. Medir o peso e a composição do JavaScript inicial em relação à referência.
- Rodar o build e os testes no diretório da API de Licitações. Executar os testes de integração de banco somente após confirmar o ambiente isolado indicado nas regras do projeto.
- Conferir no navegador o login por senha e Google em Licitações, o login de Finanças e o retorno ao assistente de Finanças. Testar em desktop e celular. Simular falha de rede, rede lenta e falha de carregamento de uma tela secundária.
- Conferir a primeira carga e a revisita no Início, em Editais e Contratos, com filtros comuns, busca textual, favoritos e páginas antes e depois do fim dos resultados. Conferir URL, foco, histórico e ausência de dados de conta anterior.
- Entregar tabela antes/depois por fluxo, contexto e ambiente. Separar o que foi medido localmente de validação autenticada em produção ou em ambiente representativo.

## Testes Recomendados

| Cenário | Verificação |
| --- | --- |
| Login e callback | Senha válida e inválida, Google válido ou cancelado, estado vencido ou incorreto, callback repetido, envio duplicado e timeout com nova tentativa. |
| Retorno e acesso | Link direto interno com filtros, destino inválido, Início por padrão, sessão expirada, titular com assinatura vencida, colaborador sem acesso, admin e seleção de conta alheia. |
| Cache e navegação | Página 1 → 2 → 1, primeira página sem resultados, última página, redução do total, troca rápida de filtro/esfera, quantidade, favorito, Voltar e abrir/fechar detalhes. |
| Isolamento | Troca de conta com requisição antiga em trânsito, logout durante busca, `401` em tela interna e dados de Licitações e Finanças em abas diferentes. |
| API e dados | Projeção leve e contrato completo de acesso, resultados iguais nos ajustes de consulta, filtros e totais consistentes, headers de duração e contrato de erro do acervo indisponível. |
| Builds | Entrada pública, link direto de Licitações, carregamento de Configurações e telas secundárias, teste da combinação de cliente e API durante atualização e recuperação em falha de trecho do build. |

## Riscos e Pontos de Atenção

- O login e o ponto de retorno do Google são compartilhados. Validar ambos os produtos e tratar tentativa iniciada de uma versão anterior com mensagem de nova tentativa se necessário.
- A resposta completa de `/access` tem contrato testado. Manter a compatibilidade entre versões do frontend e da API.
- Guardar os cartões anteriores por engano ao trocar de conta, esfera ou filtro pode mostrar conteúdo incorreto. Usar a identidade do recorte e testar mutações e respostas atrasadas.
- Dividir o bundle em excesso pode aumentar o número de esperas ao abrir um link direto. Validar o primeiro conteúdo útil com cache vazio e quente antes de ampliar a divisão.
- Tempos locais e testes sintéticos não capturam fila, latência e distribuição de produção. Sustentar decisões de esquema e de capacidade com observação representativa.

## Perguntas em Aberto

- Qual etapa concentra a demora em uma sessão autenticada em produção? A instrumentação deve distinguir navegador, API, conexão ao banco e execução.
- Quais rotas antigas ainda têm uso fora do frontend atual? A investigação orienta a manutenção ou uma retirada posterior.
- Há amostra representativa para quantificar o ganho de ajustes de consulta? Sem ela, manter o diagnóstico como achado pendente e registrar a evidência disponível.

## Critérios de Aceite

- Entrada válida por senha e Google segue ao app com uma transição contínua, sem a tela inteira intermediária de verificação. Toda ação privada depende de acesso confirmado. Falhas têm ação clara e preservam a possibilidade de nova tentativa.
- A entrada leve evita buscar dados de cobrança sem necessidade. Rotas laterais e Configurações carregam sob demanda e há comparativo do JavaScript inicial.
- Editais e Contratos mantêm os cartões durante a troca de página da mesma busca, com rodapé e foco coerentes. Filtros, troca de conta e revogação de sessão nunca reaproveitam dados de contexto incorreto.
- A lista inicial de Contratos, as opções de tamanho, a contagem e os filtros continuam obedecendo ao comportamento aprovado. Consultas otimizadas produzem os mesmos resultados e têm comparação de custo.
- A limpeza aponta a evidência de desuso e a verificação dos consumidores. A entrega registra os testes executados, a referência antes/depois e o que ficou pendente de validação representativa.

## Instruções Para /implementar

1. Registrar a referência observável e o estado atual do repositório. Aplicar as mudanças na ordem proposta, validando o fluxo ao concluir cada frente.
2. Reutilizar os componentes de sessão, renderização, consultas e métricas que já existem. Usar a projeção de acesso e a divisão por rota sem replicar as regras de permissão no cliente.
3. Trazer uma recomendação específica se o diagnóstico justificar mudança de schema, índice ou retirada de rota com contrato. Tratar essa mudança em aprovação própria.
4. Executar as validações locais previstas, manter uma lista do que foi medido e entregar o resultado para `/finalizar`. A publicação em produção exige confirmação explícita nessa etapa.

## Validação da implementação

Comparação com o build local anterior em Chrome, com API fictícia e atrasos controlados. A abertura direta de Contratos foi medida três vezes por condição. O cenário simula 350 ms na verificação de acesso e 350 ms na consulta da primeira página. Os tempos abaixo incluem a abertura do documento e a renderização dos dados em navegador até aparecer a primeira página.

| Medida no percurso de Contratos | Antes | Depois |
| --- | ---: | ---: |
| JavaScript inicial compactado, incluindo os módulos carregados até a primeira lista | 242.165 bytes | 185.651 bytes |
| Primeira página com cache de navegador limpo, mediana | 858 ms | 834 ms |
| Primeira página com cache de navegador quente, mediana | 813 ms | 808 ms |
| Cartões anteriores durante a consulta da página 2, com 700 ms de atraso simulado | Substituídos pelo carregamento | Exibidos com o rodapé da página em tela |
| Retorno imediato à página 1 consultada | Nova leitura permitida pelo cache sem período de frescor | Dados reutilizados, sem outro pedido no ensaio |

Separar também o código das listas aumentou a espera no teste local. O build final mantém Início, Editais e Contratos disponíveis na entrada e carrega detalhes, Configurações e rotas secundárias sob demanda. O teste de navegador conferiu o retorno ao destino após login por senha, o descarte da sessão após um `401` e, em tamanho de celular, os retornos válido e inválido do Google usando a API fictícia. Também confirmou que uma falha ao baixar uma tela secundária apresenta uma ação de recuperação dentro da estrutura do app.

O diagnóstico do PostgreSQL foi feito em transação somente leitura no banco local confirmado, com seis editais. A lista geral, o município, a busca textual e o total foram inspecionados com `EXPLAIN (ANALYZE, BUFFERS)`. O planejador preferiu varredura sequencial com esse volume. O inventário confirmou índices nos vínculos de acesso, acompanhamentos, favoritos, buscas e notificações. A análise em volume representativo deve anteceder qualquer proposta de mudança de índice, persistência de contagem ou remoção de tabela.

As métricas de `Server-Timing` da versão proposta permitem medir a autorização, as consultas da página e do total e a fila do DuckDB separadamente. As validações autenticadas em produção e com o provedor Google real dependem do ambiente de ensaio. As medições locais demonstram a mudança de experiência, e os tempos em produção seguem em aberto.
