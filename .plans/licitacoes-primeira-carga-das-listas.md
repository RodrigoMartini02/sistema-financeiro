# Plano de primeira carga das listas de Licitações

## Origem

- Pedido de 10/12/2026 para mostrar os dados assim que o usuário entra, simplificar as consultas e reduzir esperas e erros nas listas.
- Classificação `fullstack`, com diagnóstico no PostgreSQL e no DuckDB e integração à publicação do acervo no R2.
- Referências [Entrada e carregamento](licitacoes-entrada-e-carregamento.md), [Login direto](licitacoes-login-direto.md), [Listas e paginação](licitacoes-listas-e-paginacao.md) e [Coleta no PC](coleta-licitacoes-no-pc.md).
- Aprovação para salvar recebida na opção **1** após a apresentação do escopo.

## Resumo

Depois de confirmar o acesso da conta, a abertura padrão vai para os primeiros 30 editais. Links diretos abrem a rota solicitada. Nas duas listas, a consulta principal tem prioridade sobre contagens e notificações. Para a primeira página geral de Contratos, o coletor prepara os resultados durante a publicação atual do acervo e a API os lê antes de concluir a cópia dos arquivos Parquet. A filtragem e a paginação continuam usando os critérios reais do catálogo.

## Escopo

### Dentro do escopo

- Usar Editais como destino padrão do login de Licitações. Preservar o destino interno solicitado, seus filtros e fragmento, e o painel Início no menu.
- Priorizar a página de dados em Editais e Contratos. Usar **Página X**, **Anterior**, **Próxima** e **10**, **30** ou **50** por página, com **30** na abertura. Retirar a consulta automática do total de páginas e os números calculados para os atalhos de vencimento de Contratos. Os atalhos continuam aplicando o filtro.
- Carregar a contagem das notificações sob demanda no sino. Preservar o acesso às notificações e seu estado de leitura.
- Publicar uma primeira página compacta para o recorte geral de Contratos por esfera, em **Todos** e por **Publicação mais recente**, incluindo as regras de exclusão de empenhos aplicadas pela tela atual. Usar a página pronta apenas quando os critérios efetivos coincidirem.
- Preservar dados utilizáveis da mesma busca e conta em visitas repetidas, paginação e falhas temporárias. Medir e ajustar o caminho de consulta em ambos os catálogos e na busca do ramo.

### Fora do escopo

- Novas migrations, mudanças de schema, alteração de credenciais, `.env`, plano do Render ou portal do Google.
- Mudanças nas fontes da coleta, cobertura do catálogo, frequência de publicação e critérios de acesso ao produto.
- Publicação no Render, gravação no R2 de produção e atualização operacional do coletor na outra máquina. Confirmar essas ações separadamente na publicação.

## Leitura de Contexto

- `destinationAfterAuth` usa `/licitacoes/app` como destino padrão de Licitações. `TendersApp` guarda o endereço interno solicitado antes de levar uma sessão ausente ao login e consulta `/access?compact=1` antes de montar rotas privadas.
- O Início dispara as consultas de atividade e, depois, os indicadores e o resumo de concorrentes. Os logs de produção registraram timeout de conexão no PostgreSQL em uma leitura do painel. Esse registro, sozinho, não identifica a causa da falta de conexão nem atribui a falha ao plano de hospedagem.
- `useSearchListPage` já pede `read=page` antes de `read=total`. Os botões de paginação podem usar `hasNext`, derivado da leitura de um registro extra. O total posterior hoje completa o cabeçalho e o rodapé e corrige automaticamente URLs acima da última página. As contagens auxiliares de Contratos usam um pedido próprio após a primeira página.
- A tela pode pedir os interesses da conta mesmo com o campo de busca vazio. A API resolve as palavras-chave antes de consultar o acervo. A decisão de reutilizar a página geral deve acontecer sobre os filtros efetivos, depois de resolver os interesses e a busca salva.
- O leitor de Contratos aguarda a cópia dos conjuntos do manifesto no disco temporário antes de marcar o acervo pronto. A cópia inclui arquivos de contratos, fornecedores, vigentes e vencedores. Em 10/12/2026 às 15h43, horário de Brasília, a preparação registrou **699 arquivos em 128,6 segundos**. O log registrou cinco consultas entre **20,1 e 20,2 segundos**, todas com **0 ms** de fila. Esses registros não diferenciam página, total e contagem de vencimento. [Logs da API](https://dashboard.render.com/web/srv-dbn7apuc6qcc73cs9uvg/logs)
- O gravador de Contratos atualiza os arquivos necessários e publica o manifesto por último. O de Vencedores também regrava o manifesto, mantendo os conjuntos de Contratos e avançando a revisão global. A primeira página precisa identificar a versão dos dados de Contratos a que pertence, inclusive quando mudar apenas o conjunto de Vencedores.
- A coleta de produção está documentada como executada em outro computador. A versão da API publicada no Render, por si, não ativa a geração da primeira página no coletor.

## Impacto por Área

### Frontend

Mudar o destino padrão do login de Licitações para Editais usando o resolvedor atual. Simplificar o hook e o rodapé das duas listas para usar páginas e `hasNext`. Retirar os pedidos automáticos que servem apenas aos números removidos. Aproveitar o cache de memória existente e habilitar a consulta de notificações a partir da interação com o sino.

### Backend

Reaproveitar `GET /api/tenders/contracts` e o serviço de busca. Resolver autorização, esfera e filtros efetivos antes de escolher a primeira página publicada ou a consulta no DuckDB. Reaproveitar o formato de resposta e a montagem dos cartões. Diferenciar nas métricas a página pronta, a leitura do acervo, as buscas por termos e a preparação inicial.

### Banco de Dados

Medir as leituras de Editais, acesso, interesses e favoritos no PostgreSQL, além da página normal de Contratos no DuckDB. Conferir planos em ambiente representativo de leitura e adotar ajustes de consulta quando medidos. Usar Drizzle nas leituras do PostgreSQL quando aplicável e manter as regras de conta. Alterações de índices, schema ou capacidade que se mostrem necessárias são propostas separadas.

### Infra e publicação

Usar o fluxo de coleta, o R2 e o manifesto existentes. Validar leitor atualizado com manifesto anterior e coletor atualizado com leitor anterior. A melhoria de Contratos em partida fria fica ativa em produção depois que a API compatível estiver publicada e o coletor atualizado entregar a primeira revisão com o recorte válido. Confirmar o envio ao Render e a atualização do coletor com o usuário.

## Arquivos Provavelmente Afetados

| Área | Arquivos verificados |
| --- | --- |
| Destino após autenticar | `apps/site/src/utils/authNavigation.ts` e `authNavigation.test.ts`. `apps/site/src/services/session.ts` e `apps/tenders/web/src/TendersApp.tsx` orientam a preservação dos destinos diretos |
| Entrada das listas e paginação | `apps/tenders/web/src/screens/SearchScreen.tsx`, `apps/tenders/web/src/screens/ContractsScreen.tsx`, `apps/tenders/web/src/hooks/useSearchListPage.ts`, `apps/tenders/web/src/components/ListPagination.tsx` e `apps/tenders/web/src/utils/listPaging.ts` |
| Contagem de notificações e sessão | `apps/tenders/web/src/layout/TendersShell.tsx`, `TendersTopBar.tsx`, `NotificationsBell.tsx` e `apps/tenders/web/src/hooks/useUnreadNotificationsCount.ts`. Reutilizar as sessões de `packages/ui/src/auth/session.ts` |
| Busca e critérios | `apps/tenders/api/src/routes/contracts.ts`, `apps/tenders/api/src/services/contractSearch.ts`, `apps/tenders/api/src/contractStore/queries.ts` e `criteria.ts`. `apps/tenders/api/src/routes/notices.ts` e `apps/tenders/api/src/services/noticeSearch.ts` para medir a primeira página de Editais |
| Acervo e publicação | `apps/tenders/api/src/contractStore/manifest.ts`, `writer.ts`, `winnerWriter.ts`, `reader.ts` e `service.ts`. Usar os testes existentes de leitor, consultas e publicação como referência |

## Estratégia de Implementação

1. **Medir a abertura atual.** Usar `Server-Timing` e as marcas de autenticação, acesso e primeiro conteúdo. Registrar versão e tamanho do acervo, esfera, conta de teste, método de login, tipo de busca e estado da cópia local. No backend, distinguir fila, consulta de página, total e contagens auxiliares por rótulos fixos. Medir chegada de tráfego com a API disponível, partida do processo e preparação do acervo separadamente.
2. **Priorizar as listas.** Mudar o destino padrão de Licitações no resolvedor compartilhado para `/licitacoes/app/buscar`. Remover o disparo automático de `read=total` dessas duas telas e manter os consumidores ativos do contrato de API. Retirar os pedidos que só alimentam os números de vencimento de Contratos. Conferir o aviso de prazo mínimo em Editais e preservar o recorte que ele explica. Contagens auxiliares ainda necessárias ficam sob demanda.
3. **Simplificar o rodapé e manter a navegação.** Usar a página confirmada da resposta e `hasNext`. Ao chegar à última página, desabilitar **Próxima**. Para URL acima do fim, dar acesso a **Anterior** ou à primeira página com feedback da lista vazia, sem varrer o acervo para corrigir o número automaticamente. Preservar filtros e ordenação na URL e o retorno do detalhe à página já exibida.
4. **Preparar o recorte no coletor.** Aproveitar os dados definitivos da publicação para gerar até **51 registros por esfera**. Isso atende a primeira página de 10, 30 ou 50 resultados e informa se existe uma página seguinte. Usar as mesmas regras, desempate e campos do cartão. Incluir um campo opcional pequeno no manifesto existente, com a identificação da revisão de Contratos. Conferir o tamanho com dados representativos. As publicações de Vencedores devem carregar o recorte de Contratos adiante enquanto o conjunto de origem for o mesmo. Uma falha ao gerar o recorte deve ser registrada e deixar o leitor seguir pelo fluxo compatível da consulta geral.
5. **Servir a primeira página antes da cópia grande.** Disponibilizar o recorte válido na leitura do manifesto, enquanto o leitor prepara os arquivos completos. Autorizar primeiro e conferir na API a esfera, a página 1, o tamanho suportado e a equivalência dos filtros, incluindo a exclusão de empenhos. Usar os mesmos campos e a mesma ordenação da consulta normal. Consultas com termos efetivos do ramo, filtros explícitos, buscas salvas, favoritos, outra vigência ou outra ordenação seguem a leitura que corresponde à seleção. Se o recorte estiver ausente ou inválido, usar o leitor atual e seu estado real de disponibilidade.
6. **Tratar revisitas e transições.** Continuar mostrando dados já recebidos para a mesma conta, sessão, esfera e busca enquanto a atualização acontece. Na troca da revisão, conferir a coerência entre a primeira página publicada e as páginas seguintes. Quando o acervo estiver em preparação, manter a página já mostrada e dar retorno localizado se o usuário pedir uma página ou filtro que ainda depende da cópia. Resultados da conta anterior saem da interface ao trocar conta ou encerrar a sessão.
7. **Medir a busca real e ajustar o que sobrar.** Após primeiro lote pronto e remoção das chamadas dispensáveis, repetir as consultas por termos, a consulta por filtro e a página seguinte no mesmo acervo. Se alguma ainda estourar, usar os tempos por etapa e o plano da consulta para determinar o trecho a ajustar. Preservar flexões, acentos, filtros, resultados e ordenação.

## Segurança, Dados e Multi-Tenant

- A primeira página publicada contém campos do catálogo usados nos cartões. Favoritos, acompanhamento, palavras-chave, identificadores de contas e permissões continuam no contexto da requisição autenticada.
- A rota existente verifica token, vínculo, conta e cobertura antes de qualquer resposta. A associação de favoritos continua restrita aos registros devolvidos e à conta autorizada.
- O leitor deve validar os metadados, tamanho e conteúdo do recorte e a associação à revisão. O painel mostra vazio apenas quando uma resposta válida confirmar que a busca não encontrou itens.
- Usar as chaves existentes de cache por contexto. Cancelar ou descartar respostas atrasadas de outra conta, sessão ou filtro. Tempos e logs usam rótulos de operação, sem termos do usuário ou dados sensíveis.

## Validações Necessárias

- Rodar `npm run typecheck`, `npm test`, `npm run build:main`, `npm run build:tenders` e `npm run test:build`. Rodar o build e os testes disponíveis da API de Licitações.
- Reproduzir partida do leitor sem cópia local e acervo já disponível. Usar fixture que retarde a cópia ampla para demonstrar que a primeira página válida chega antes dela. Complementar com acervo representativo para comparar latência e custo de publicação. Testes com gravação em banco dependem de destino confirmado e autorização apropriada.
- Comparar sem filtros, com ramo preenchido, com palavras e município, com ordenação diferente e com página seguinte. Medir o tempo até os primeiros registros utilizáveis e registrar falhas por etapa, versões e condições das amostras.
- Validar mudança no destino padrão com senha e Google, links diretos, retorno ao Início quando selecionado no menu, retorno do detalhe, desktop e mobile. Regressão no login compartilhado com Finanças e no fluxo de conta expirada ou sem permissão.

## Testes Recomendados

| Cenário | Verificação |
| --- | --- |
| Login padrão e link direto | Editais abre por padrão e o link explícito abre a rota e os filtros solicitados |
| Contratos com acervo frio | A primeira página geral chega com os mesmos itens, ordem e `hasNext` da consulta normal antes de concluir a cópia |
| Três esferas e tamanhos | Municipal, Estadual e Federal usam o recorte correto. As opções 10, 30 e 50 e a última página funcionam |
| Busca efetiva diferente da geral | Palavras-chave do ramo, filtros, buscas salvas, vigência, favoritos e ordenações usam o caminho compatível e respeitam a conta |
| Ciclo do manifesto | Manifesto anterior, recorte ausente ou inválido, atualização só de Vencedores e nova publicação de Contratos têm comportamento coerente |
| Queda temporária e navegação | Últimos dados da mesma busca continuam utilizáveis. Outra conta, outro filtro e outra sessão nunca recebem dados antigos. O sino carrega ao abrir |

## Riscos e Pontos de Atenção

- A melhoria da partida fria de Contratos depende de uma publicação válida feita pelo coletor atualizado. A versão do manifesto atual pode omitir o campo opcional.
- O recorte pronto cobre a primeira página geral. Para a busca filtrada e páginas seguintes, o desempenho continua dependente da consulta correspondente. Medir esses casos separadamente.
- A remoção da contagem automática altera o texto do rodapé e o tratamento de páginas acima do fim. Conferir a ergonomia junto com a simplificação.
- A primeira requisição ainda depende de a API e a autorização da conta responderem. Separar reativação do Render do tempo da consulta ao validar.

## Perguntas em Aberto

- Qual a diferença de latência entre página geral, palavras-chave do ramo e página seguinte com acervo representativo? As medições orientam ajustes adicionais da consulta.
- Qual revisão do coletor está em execução no PC de coleta? Verificar antes de combinar a ativação em produção.

## Critérios de Aceite

- Entrada válida abre a primeira página de Editais por padrão e preserva o link interno solicitado. A confirmação de acesso permanece obrigatória.
- Com recorte válido publicado, Contratos apresenta os primeiros 30 resultados padrão antes de preparar a cópia completa. Resultado, ordenação, esfera e `hasNext` batem com a consulta normal.
- As duas listas mostram **Página X**, **Anterior**, **Próxima** e opções **10**, **30** e **50**. A primeira carga não dispara o total de páginas nem os contadores de vencimento ou do sino.
- A consulta com filtros e palavras-chave continua respeitando o recorte solicitado. Visitas repetidas e falhas transitórias preservam dados apenas do mesmo contexto autorizado.
- A entrega registra tempos até o primeiro conteúdo e erros no fluxo comparável com acervo frio e quente. A verificação em produção só é dada como concluída após a revisão publicada pelo coletor e teste autenticado representativo.

## Instruções para /implementar

1. Registrar a referência e simplificar a entrada e a paginação com testes de regressão.
2. Implementar a produção e a leitura compatível da primeira página, reaproveitando o fluxo de publicação. Conferir equivalência antes de habilitar a leitura para o recorte padrão.
3. Rodar testes de versão anterior, partida fria e paginação. Medir as consultas que ainda custam mais tempo e ajustar com base nessa evidência.
4. Entregar resultados para a finalização e indicar a versão que precisa estar ativa no coletor. A autorização para implementar abrange o código local aprovado.

## Validação local da implementação

- No Chrome com respostas simuladas, o primeiro login abriu Editais com 30 registros e o retorno de autenticação preservou o endereço interno. As duas listas passaram a carregar sem pedir o total e sem consultar o contador do sino. Foram verificados recarregamento, busca pelo ramo, última página, retenção de dados após erro temporário e consulta de notificações ao abrir o sino.
- O teste de integração do coletor e da API devolveu 30 contratos em 8 ms com os downloads Parquet bloqueados. A comparação com a leitura do acervo pronto confirmou itens, ordenação, estado de favorito e próxima página. Buscas com filtros ou páginas seguintes aguardaram a cópia necessária.
- No ensaio sintético com 1.975.955 contratos, o recorte municipal publicou 51 registros e ocupou 38.548 bytes. As três publicações incrementais levaram entre 4,4 e 5,0 segundos, e a virada do dia reaproveitou o recorte.
- A leitura do PostgreSQL local foi executada em modo somente leitura. A consulta inicial de Editais levou 20 ms e a consulta por ramo levou 23 ms. A amostra de seis editais limita a comparação com o desempenho em produção.
- Passaram o typecheck, os builds do frontend e da API, 660 testes do frontend e da estrutura dos workspaces, três verificações de build e a suíte da API de Licitações.
- A finalização precisa verificar o fluxo autenticado no Render e a latência com o acervo produzido pelo coletor. Para ativar a abertura rápida de Contratos, o PC de coleta precisa executar a revisão com esta implementação e publicar um manifesto válido.
