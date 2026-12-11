# Plano: Estabilizar Início e Meus editais e ajustar a barra de busca

## Origem

- [Task de Licitações](tasks/estabilizar-inicio-meus-editais-e-barra-de-busca.md)
- Classificação fullstack, com análise de consultas e índices do PostgreSQL.

## Resumo

Reduzir a pressão no pool do PostgreSQL, carregar Meus editais em uma requisição e preservar os dados já exibidos quando uma atualização falhar. Reorganizar os controles de busca e ordenação em Editais e Contratos, usando o formulário que as duas telas já compartilham.

## Escopo

### Dentro do escopo

- Medir a aquisição de conexão e a execução das consultas de Início, corrigir as operações com gargalo identificado e preservar os blocos que carregaram quando outro estiver indisponível.
- Carregar Meus editais a partir dos acompanhamentos da conta e dos favoritos do usuário. Preservar etapas, contagens, ordenação, esfera, prazos, detalhe e movimentação.
- Remover o expansor de «Palavras salvas», manter as etiquetas visíveis, colocar «Salvar etiquetas» ao lado do campo e mover a ordenação para um ícone junto de «Buscar».
- Comparar as medições antes e depois e validar as telas em uma sessão autenticada. Fazer a conferência de produção após publicação autorizada.

### Fora do escopo

- O [reprocessamento e os vínculos oficiais de anexos de CE, PR e RJ](licitacoes-anexos-oficiais-ce-pr-rj.md) seguem na entrega de anexos.
- Coleta, regras de busca e ordenação, filtros existentes e funções de Finanças.

## Leitura de Contexto

- Em 10/12/2026, os logs de produção registraram seis falhas no Início com a mensagem `timeout exceeded when trying to connect`. No driver usado pelo projeto, essa mensagem indica que o pedido expirou na fila do pool. O pool tem dez conexões e limite de dois segundos para aquisição. O `/health` respondeu em 0,43 s na verificação pontual. Essas evidências identificam a etapa da falha e deixam em aberto quais operações ocupavam as conexões.
- Início já divide a carga em atividade, indicadores e resumo de concorrentes. A atividade mede a última coleta e os prazos. Os indicadores combinam publicações, abertos, data inicial da cobertura, funil e buscas salvas. O cache de mercado é compartilhado por esfera durante cinco minutos. Se uma leitura de mercado falha, a promessa rejeitada sai do cache.
- Meus editais consulta a busca geral cinco vezes na abertura padrão. Cada requisição lê itens e total e passa pela autorização. A etapa Interesse também inclui favoritos do usuário quando ainda não há acompanhamento na conta. O quadro mostra até cem itens por etapa, com total exato. No modo de prazo, a lista restringe datas e editais abertos e consulta apenas as etapas ativas.
- O formulário compartilhado de Editais e Contratos só lê etiquetas salvas ao expandir «Palavras salvas». Cada tela já define suas opções de ordenação e grava a escolha no estado da busca. Contratos também tem um ponto de exibição desse controle na lista por fornecedor.

## Impacto por Área

### Frontend

Uma consulta com cancelamento para o quadro, mantendo os dados já carregados durante uma atualização e exibindo erro com opção de nova tentativa. No Início, preservar a independência das áreas do painel e o conteúdo disponível. Na busca, mover os controles para o formulário compartilhado e manter os estados de carregamento, gravação e erro das etiquetas.

### Backend

Criar uma leitura autenticada em lote de Meus editais. Manter os contratos HTTP existentes para a busca de editais e para o painel. Medir a aquisição de conexão e o tempo da consulta separadamente nos pontos relevantes para o diagnóstico e ajustar os caminhos que concentram a espera.

### Banco de Dados

Usar as chaves existentes de acompanhamento por conta e edital e de favorito por conta, usuário e edital como ponto de partida. Conferir os planos de consulta com volume representativo. Se houver evidência para índice ou mudança de esquema, documentar o benefício, o impacto na escrita e a forma de aplicação. A execução de migração e qualquer mudança de esquema em produção dependem de confirmação explícita.

### Infra/Deploy

Manter a publicação no fluxo de `/finalizar`. Após autorização, confirmar que a versão compatível da API está ativa antes de publicar a interface que consome a leitura do quadro e conferir as duas telas com acesso autenticado no Render.

## Arquivos Provavelmente Afetados

- Início. `apps/tenders/web/src/screens/DashboardScreen.tsx`, `apps/tenders/web/src/services/overviewService.ts`, `apps/tenders/api/src/routes/overview.ts`, `apps/tenders/api/src/services/dashboard.ts` e `apps/tenders/api/src/services/dashboardMarket.ts`.
- Medições e tratamento de erro. `apps/tenders/api/src/db/pool.ts`, `apps/tenders/api/src/utils/serverTiming.ts`, `apps/tenders/api/src/routes/handler.ts` e `apps/tenders/web/src/services/tendersApi.ts`.
- Meus editais. `apps/tenders/api/src/routes/notices.ts`, `apps/tenders/api/src/services/noticeSearch.ts`, `apps/tenders/web/src/screens/TrackingScreen.tsx`, `apps/tenders/web/src/utils/trackingBoard.ts`, `apps/tenders/web/src/services/noticesService.ts` e `apps/tenders/web/src/services/queryKeys.ts`.
- Atualização após mudanças de etapa ou favorito. `apps/tenders/web/src/hooks/useNoticeTracking.ts`, `apps/tenders/web/src/hooks/useNoticeFavorite.ts` e `apps/tenders/web/src/hooks/useNoticeTrackingMove.ts`.
- Barra de busca. `apps/tenders/web/src/components/TenderSearchForm.tsx`, `apps/tenders/web/src/screens/SearchScreen.tsx` e `apps/tenders/web/src/screens/ContractsScreen.tsx`.

## Estratégia de Implementação

### 1. Medir Início e corrigir o que mantém o pool ocupado

Registrar uma referência de abertura autenticada com cache frio e quente. Usar o `Server-Timing` existente para distinguir autorização, espera na aquisição de conexão e execução das consultas. Examinar os agregados de mercado, buscas salvas, prazos, funil e última coleta. Correlacionar lentidão e erros com o estado do pool e registrar operações por nomes fixos. Medir ganhos sem somar como sequenciais etapas que ocorrem em paralelo.

Otimizar as operações apontadas pelas medições. Reaproveitar leituras públicas de mercado por esfera e manter o trabalho de atualização compartilhado. Preservar os dados já exibidos e oferecer nova tentativa no bloco afetado. Uma falha ou retenção de dados no resumo de concorrentes deve ficar restrita ao próprio indicador. Decisões sobre capacidade do pool dependem das medições de fila e execução.

### 2. Consolidar a leitura de Meus editais

Adicionar uma rota de leitura específica sob `/api/tenders/notices`, com o mesmo middleware de acesso. Consultar os acompanhamentos pela conta autorizada, incluir apenas os favoritos do usuário que ainda não têm acompanhamento e então buscar os editais correspondentes. Reaproveitar a projeção e os critérios relevantes da busca atual. Obter itens e contagens por etapa em lote, mantendo o limite de cem itens por etapa, a ordenação existente e o modo de prazo de sete dias.

Substituir as cinco buscas por uma consulta cancelável do quadro. Limitar a primeira tentativa a dez segundos e oferecer nova tentativa manual. Manter o resultado visível durante atualização em segundo plano. Atualizar o cache do quadro após mudanças de etapa e de favorito. Preservar a movimentação otimista e a reversão quando a API rejeitar a gravação.

### 3. Mover a ordenação e os controles de etiquetas

Na barra compartilhada, usar a sequência campo de busca, «Salvar etiquetas», «Buscar» e ícone de ordenação. O ícone terá o nome acessível «Ordenar» e abrirá as opções atuais de cada tela. Retirar as instâncias antigas de ordenação no cabeçalho e na barra dos resultados. Preservar a opção aplicada, os parâmetros já aceitos na URL e o comportamento de voltar no navegador.

Exibir as etiquetas abaixo da barra e preservar seleção, remoção, deduplicação e mensagens de falha. A leitura das palavras salvas ocorre em paralelo com a listagem e reaproveita a chave de cache por conta e usuário. Busca, gravação e ordenação têm ações independentes. Em telas estreitas, permitir quebra de linha mantendo a ordem e o acesso por teclado.

## Segurança, Dados e Multi-Tenant

- Resolver a conta no middleware atual e filtrar acompanhamentos por essa conta. Filtrar favoritos e palavras salvas por conta e usuário autenticado.
- Preservar o recorte por esfera, validar os parâmetros com os leitores existentes e descartar resultados de sessão anterior na troca de conta.
- Usar Drizzle e parâmetros na consulta. Registrar métricas sem textos de busca, credenciais ou dados da conta.
- Verificar o ambiente antes de acessar o banco. Usar transação somente leitura para diagnóstico em volume representativo. Preservar o `.env` e os segredos existentes.

## Validações Necessárias

- Comparar tempo até o primeiro conteúdo, número de requisições, espera pelo pool, execução e erros antes e depois. Registrar ambiente, versão, esfera e se o cache estava frio ou quente. Se a produção não expuser dados suficientes para correlacionar a ocupação, registrar a lacuna e o que foi reproduzido no ambiente representativo.
- Conferir que a busca geral de editais e o painel mantêm compatibilidade com os clientes publicados.
- Após publicação autorizada, abrir Início e Meus editais com conta autenticada, conferir o modo de prazos e comparar `Server-Timing` e logs disponíveis.

## Testes Recomendados

- Início com atividade ou indicadores indisponíveis, reabertura com cache e retomada após falha.
- Meus editais com conta vazia, mais de cem registros em uma etapa, favorito com e sem acompanhamento, troca de esfera, prazos nas datas-limite, movimentação bem-sucedida e reversão após falha. Conferir isolamento com duas contas e dois usuários da mesma conta.
- Editais e Contratos em larguras diferentes. Verificar navegação por teclado, opções de ordenação, uso de Enter, limpeza, seleção e remoção de etiquetas, salvamento com erro e preservação de filtros e URL.

## Riscos e Pontos de Atenção

- A consulta que falhou na fila pode ser diferente das que mantinham o pool ocupado. Atribuir a causa de saturação com medidas de fila e execução.
- Mudanças na consulta do quadro podem alterar contagens ou duplicar favoritos com acompanhamento. Comparar com a saída anterior para a mesma conta, esfera e modo.
- Exibir palavras salvas permanentemente introduz uma leitura independente na abertura da busca. Conferir o impacto no primeiro resultado e o reaproveitamento do cache entre as duas telas.

## Perguntas em Aberto

- Quais operações mantêm o pool ocupado durante a falha e quanto do tempo é aquisição de conexão ou execução?
- Os planos com a distribuição real de dados sustentam os índices atuais ou indicam alteração com benefício mensurável?

## Critérios de Aceite

- Início tem comparação autenticada antes e depois e mantém os blocos disponíveis quando um deles falha. Cada bloco afetado permite nova tentativa.
- Meus editais abre com uma requisição de dados do quadro. As etapas, contagens, favoritos, prazos e recorte conferem com a referência. Uma falha inicial libera a tela para nova tentativa em até dez segundos e uma falha de atualização preserva os dados visíveis.
- Editais e Contratos exibem as etiquetas sem expansor, «Salvar etiquetas» ao lado do campo e o ícone «Ordenar» ao lado de «Buscar». As opções atuais funcionam com clique e teclado e ficam acessíveis em telas estreitas.
- O isolamento por conta e por usuário é validado nos fluxos de acompanhamento, favoritos e etiquetas.

## Instruções Para /implementar

- Ler a task, `AGENT.md` e `CLAUDE.md`. Estabelecer a referência de desempenho antes dos ajustes e registrar o ambiente de cada medição.
- Implementar dentro do escopo aprovado e verificar a compatibilidade da API e as três entregas funcionais.
- Levar as validações e lacunas ao `/finalizar`. Solicitar confirmação separada antes de qualquer migração, alteração de configuração ou publicação.

## Validação local da implementação

- Em PostgreSQL local, com somente leitura e seis editais, a mediana de cinco cargas dos indicadores com cache frio passou de 8,6 ms para 6,2 ms. O pico caiu de cinco para três conexões simultâneas por carga. Com cache quente, foram 3,9 ms e 4,2 ms, com duas conexões em ambas as versões. A amostra mede o comportamento local da consulta, sem representar a latência de produção.
- Ao ocupar as dez conexões em uma simulação local, a próxima leitura expirou após 2.004 ms. O log registrou a espera e as operações que detinham as dez conexões.
- Em PostgreSQL, 32 comparações em modo somente leitura com dados sintéticos confirmaram a equivalência do quadro com a busca anterior. Os casos incluem duas pessoas na mesma conta, contas distintas, conta vazia, quatro recortes, prazos e uma etapa com 107 editais e 100 itens retornados.
- A API local autenticada retornou HTTP 200 para o quadro padrão, o quadro de prazos e as duas seções de Início. Sessão ausente, conta alheia e parâmetro duplicado foram rejeitados.
- No Chrome com respostas controladas, Meus editais carregou em uma requisição, recuperou a etapa após erro de gravação e manteve dados ao falhar a atualização. A primeira tentativa expirou em aproximadamente dez segundos e a nova tentativa funcionou. Os prazos de Início permaneceram disponíveis durante erro nos indicadores. As duas barras de busca passaram por teste de ordenação com teclado e clique, uso em 360 px e gravação de etiqueta.
- A validação autenticada em produção e a identificação dos responsáveis pela ocupação do pool no Render dependem da versão publicada e de medições sob tráfego real.
