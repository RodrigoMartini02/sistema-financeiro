# Plano para estabilizar a navegação e atualizar o site público

## Origem

- Relatos de erro ao selecionar 50 contratos por página, lentidão em todo o FinGerence e abertura automática do login antigo após sair.
- [Protótipo HTML 5.5](../../fingerence-v5.5.html), referência local de visual e conteúdo para o site público.
- Classificação fullstack, com frontend, APIs e validação de produção no Render.

## Resumo

Corrigir a paginação em todos os pontos em que ela aparece, medir o tempo até o conteúdo útil no site e nos dois produtos e otimizar os gargalos comprovados. Integrar o visual do HTML 5.5 às rotas públicas existentes e ajustar a saída da conta para abrir a página pública do produto com o login fechado.

## Escopo

### Dentro do escopo

- **Entrega 1 — Paginação e desempenho.** Inventariar as listas paginadas e de carregamento incremental dos dois produtos. Corrigir a lógica compartilhada por Editais, Contratos, painel de Concorrentes e aba Contratos da página do CNPJ. Verificar também Vencedores, Coletas, Notificações e as listas paginadas de Finanças identificadas no inventário. Medir o site público, a entrada e as telas dos dois produtos, da primeira abertura à navegação repetida. Tratar primeiro as quedas e as consultas lentas por CNPJ em Licitações.
- **Entrega 2 — Site 5.5 e saída da conta.** Atualizar Início, Serviços, Finanças, Licitações, Sobre e Contato. Aplicar cabeçalho e rodapé coerentes a Termos e Privacidade, preservando seus textos. Integrar login, cadastro, avaliação e contato aos fluxos reais e ajustar a navegação após sair em Finanças e Licitações.

### Fora do escopo

- Checklist por edital, leitura e geração de documentos de participação, declarações e propostas.
- Redesenho das telas autenticadas e do checkout das lojas. A análise de paginação e desempenho abrange as telas atuais.
- Mudança de plano ou configuração do Render, migração de banco e reprocessamento com escrita em produção exigem decisão e autorização próprias.

## Leitura de Contexto

- `useSearchListPage` inclui `perPage` no contexto que controla o reaproveitamento do último resultado. A alteração do tamanho invalida esse contexto mesmo quando empresa, conta, esfera, busca e ordenação são iguais. O teste local com 29 contratos retornou 29 linhas para 30 e 50 por página, com `hasNext=false`.
- O Render registrou falhas por memória às 22h55 e 22h59 de 10/12/2026 na instância de 512 MB de Licitações. Antes da segunda falha, duas consultas de contratos levaram 3,4 s e 7,2 s no DuckDB, com fila zerada. Uma terceira consulta começou cerca de meio segundo antes da queda. O log disponível não identifica o tamanho de página dessa requisição. [Eventos do serviço no Render](https://dashboard.render.com/web/srv-dbn7apuc6qcc73cs9uvg/events)
- O recorte por esfera e a busca de contratos por cliente ou identificador desviam a leitura do conjunto ordenado por fornecedor para o acervo geral. O conjunto atual por fornecedor cobre os cartões, mas não contém todos os campos usados nesses filtros. Num ensaio local com 600 mil contratos, uma projeção Parquet ordenada por fornecedor devolveu os mesmos 29 resultados e baixou a mediana de 593 ms para 92 ms em cinco repetições. A amostra é sintética.
- O commit `a7c96e7d` está publicado e inclui as mudanças de Início, Meus editais e busca. A leitura autenticada dessas telas em produção e a identificação das operações que ocupam o pool ainda estão pendentes. [Plano anterior](estabilizar-inicio-meus-editais-e-barra-de-busca.md)
- Os menus dos dois produtos enviam `?entrar=1` ao sair. `PublicLayout` consome esse parâmetro para iniciar o modal de autenticação. O service worker tem escopo raiz e pode preservar uma versão do site em cache. Comparar navegador limpo e PWA para identificar a origem de qualquer visual antigo ainda exibido.

## Impacto por Área

### Frontend

Estado das listas por conta, pessoa, filtros e paginação. Medição da abertura, da navegação e do primeiro conteúdo útil. Integração da navegação e das mídias da 5.5 no site público com os componentes de autenticação atuais.

### Backend

Paridade do contrato de paginação entre as APIs e seus clientes. Leitura de contratos e de resumos por fornecedor com recorte por esfera. Medição de autenticação, acesso, pool PostgreSQL e consultas DuckDB. Em Finanças, o diagnóstico determina quais rotas precisam de ajuste.

### Banco de Dados

O escopo parte das consultas e índices já existentes. Uma eventual proposta de alteração de índices ou schema deve trazer medição representativa e revisão de isolamento por conta, com uso de Drizzle para novas consultas PostgreSQL. O acervo Parquet tem revisão própria e deve continuar legível durante a transição do coletor e da API.

### Infra/Deploy

As duas entregas podem ser verificadas e publicadas individualmente pelo fluxo do projeto. Conferir a revisão do acervo em uso, logs e métricas da API, compatibilidade entre versões e o build público servido no Render. A confirmação de publicação ocorre em `/finalizar`.

## Arquivos Provavelmente Afetados

- Paginação de Licitações em `apps/tenders/web/src/hooks/useSearchListPage.ts`, `apps/tenders/web/src/components/ListPagination.tsx`, `apps/tenders/web/src/hooks/useInfiniteList.ts` e `apps/tenders/web/src/layout/NotificationsBell.tsx`. Verificar os consumidores em `SearchScreen.tsx`, `ContractsScreen.tsx`, `CompetitorsScreen.tsx`, `CompetitorScreen.tsx`, `CnpjLists.tsx` e `CollectionPanel.tsx`.
- Consulta e agregação por fornecedor em `apps/tenders/api/src/services/contractSearch.ts`, `apps/tenders/api/src/contractStore/criteria.ts`, `queries.ts`, `competitorQueries.ts`, `layout.ts`, `manifest.ts`, `writer.ts`, `reader.ts` e `service.ts`.
- Medições de abertura em `apps/tenders/api/src/utils/serverTiming.ts`, `apps/tenders/web/src/TendersApp.tsx`, `apps/tenders/web/src/components/LoadStates.tsx` e `apps/finance/web/src/FinanceApp.tsx`. Identificar os demais pontos após a medição inicial.
- Site público em `apps/site/src/SiteApp.tsx`, `apps/site/src/screens/public/`, `apps/site/src/screens/public/components/PublicLayout.tsx`, `apps/site/src/screens/public/publicPages.json`, `scripts/generate-public-route-html.mjs` e `public/media/site/`.
- Saída e atualização em `apps/tenders/web/src/layout/TendersUserMenu.tsx`, `apps/tenders/web/src/screens/GateScreens.tsx`, `apps/finance/web/src/layout/AccountMenu.tsx`, `apps/site/src/screens/public/components/LoginModal.tsx` e `apps/finance/web/src/sw.ts`. Alterar o service worker se os testes mostrarem necessidade.

## Estratégia de Implementação

### Entrega 1 — Paginação e desempenho

1. Inventariar rotas públicas, rotas autenticadas e listas paginadas no código e na navegação real. Registrar o tamanho de página disponível, a API usada e o primeiro conteúdo que comprova que cada tela abriu. Capturar um ponto de comparação antes de mudar o fluxo.
2. Na paginação, tratar o tamanho como limite de itens, preservar a ordenação e reiniciar na primeira página ao trocar o tamanho ou aplicar filtros. Reaproveitar uma primeira página comprovadamente completa ao aumentar o limite. Se uma nova requisição for necessária, manter apenas resultados do mesmo contexto, indicar carregamento ou falha e oferecer retentativa. Usar o tamanho efetivo dos dados exibidos para calcular a navegação enquanto houver resultado anterior na tela. Tratar páginas diretas vazias ou que ficaram fora do intervalo após mudança no total. Replicar a verificação nas listas que usam mecanismos diferentes.
3. Acelerar consultas por CNPJ com arquivos organizados por fornecedor. Projetar os campos necessários para esfera, cartão e busca por órgão, contrato, processo e edital. Escolher essa leitura apenas em revisões completas e compatíveis, com caminho de leitura para os manifestos atuais durante a transição. Validar que o coletor publique os arquivos da revisão antes de ativá-la. Comparar a consulta antiga e a nova por chaves, ordem, contagens, favoritos e prazos.
4. Priorizar a disponibilidade da leitura por fornecedor durante a inicialização, usando a última revisão íntegra quando disponível. Medir download, abertura das visões, execução, fila e pico de memória sob concorrência. Ajustar concorrência e leitura de colunas com base nos testes e conservar limites e comportamento previsível sob pressão.
5. Medir abertura do site, login até o primeiro conteúdo, primeira carga direta, navegação interna e troca de conta em Finanças e Licitações. Separar o tempo de rede e recursos do frontend, as chamadas de sessão e permissões, a espera por conexão e a execução no banco. Medir inicialização do serviço e reabertura com ele ativo. Corrigir na ordem dos gargalos medidos, com comparações antes e depois por rota.

### Entrega 2 — Site 5.5 e saída da conta

1. Adaptar o HTML 5.5 ao layout React e às rotas reais. Adicionar Serviços à navegação e à geração de HTML público. Usar as mídias da referência como assets com tamanho e carregamento apropriados para cada rota. Manter navegação por URL, links diretos, metadados e conteúdo acessível.
2. Ligar Entrar e Testar aos fluxos atuais de autenticação e cadastro por produto. Usar a fonte de preços do projeto na calculadora e nos planos. Contato deve abrir apenas o canal escolhido com o rascunho previsto. Manter as capturas navegáveis e suas indicações de conteúdo demonstrativo.
3. Direcionar a ação explícita Sair à página pública de Finanças ou Licitações com o modal fechado. A entrada explícita, a sessão expirada e a rota protegida sem sessão continuam usando o login vigente. Verificar fechamento do modal, recuperação de senha, Google, cadastro e destino após autenticação. Preservar a sessão do outro produto.
4. Testar atualização no navegador e no PWA já instalado. Se a versão antiga persistir, ajustar a estratégia para as páginas públicas afetadas e repetir o teste de atualização com cache da versão anterior.

## Segurança, Dados e Multi-Tenant

- Resultados reaproveitados precisam pertencer à mesma conta, pessoa, esfera, busca e ordenação. Limpar o estado anterior após troca de conta ou perda de autorização. Preservar os filtros de tenant no backend, inclusive nas agregações, favoritos e acompanhamento.
- Manter sessões, permissões, autenticação e bancos por produto. Preservar as validações de login e de retorno do OAuth.
- Usar medições de duração, volume, status e revisão em relatórios e logs. Proteger tokens, parâmetros sensíveis e dados de clientes.
- Validar mudanças com dados de teste e destino confirmado. Publicar revisões do acervo seguindo a troca atômica do manifesto.

## Validações Necessárias

- Testar cada lista com zero resultados, poucos itens, total igual ao limite, última página parcial e mais de uma página. Reproduzir 29 resultados ao selecionar 50 e ao abrir diretamente a URL com 50. Confirmar ordem, total, próxima página e recuperação em falha de rede.
- Para a abertura, registrar o tempo até o primeiro conteúdo útil, latência de API, chamadas bloqueantes e falhas. Verificar a primeira abertura após reinício ou inatividade, acessos seguintes e uso concorrente. Revalidar Início, Meus editais e as buscas de Licitações com conta logada.
- Conferir todas as páginas do site em desktop e celular. Testar links diretos, navegação, login, cadastro, fechamento do modal e saída nos dois produtos, com navegador limpo e PWA atualizado a partir da versão anterior.

## Testes Recomendados

- Regressões da lógica de paginação existente e testes de integração nas telas que a consomem, inclusive mudanças de filtro e de conta durante uma requisição.
- Comparação DuckDB com arquivos representativos da distribuição de produção, incluindo múltiplas esferas, busca textual, identificadores e troca de revisão. Verificar latência e pico de memória.
- Rodar `npm run typecheck`, `npm test`, `npm run build:main` e `npm run build:tenders`. Rodar build e testes das APIs que receberem alterações, seguindo os scripts existentes. Usar testes de banco em ambiente isolado quando relevantes e autorizados.

## Riscos e Pontos de Atenção

- Um manifesto com partes em formatos diferentes pode omitir resultados ou quebrar filtros. A versão rápida deve ser selecionada por compatibilidade da revisão inteira.
- Mostrar uma página aproveitada de outro filtro ou usar um total antigo como definitivo pode tornar os controles incorretos. A indicação de atualização deve acompanhar os dados exibidos.
- A latência de primeira abertura pode variar por inicialização da instância, download do acervo e rede. Os tempos de instância ativa devem ser comparados sob condições equivalentes.
- As rotas públicas e autenticadas usam builds diferentes. Validar a versão de cada serviço no Render e verificar a migração de cache no domínio oficial.

## Perguntas em Aberto

- Quais rotas de Finanças e quais telas além de Contratos têm os maiores tempos até conteúdo útil em produção?
- Qual é a contribuição da rede, da inicialização da instância e da autorização para o tempo completo de login em cada produto?
- Qual é a origem de qualquer visual antigo que persistir após a integração da 5.5? Comparar a versão publicada com o que o navegador e o PWA carregam.

## Critérios de Aceite

- Todas as listas encontradas no inventário passam pela matriz de paginação. Com 29 resultados e limite 50, a lista exibe 29 registros e desativa Próxima. Falhas transitórias preservam resultados válidos do mesmo contexto.
- As consultas por fornecedor mantêm os resultados e os filtros do caminho atual, com melhora demonstrada da latência e do pico de memória. A meta inicial para leituras comuns com serviço ativo é p95 de até 1 segundo. Registrar os tempos de primeira abertura separadamente e demonstrar ausência de novas quedas por memória durante o cenário representativo de validação.
- O site oficial exibe a versão 5.5 em todas as páginas públicas previstas. Os fluxos reais de acesso, avaliação e contato funcionam em desktop e celular.
- Sair leva à página pública correspondente com o login fechado. Ao solicitar acesso, o usuário vê a tela de autenticação vigente no navegador e no PWA instalado, mantendo o isolamento entre as sessões.

## Instruções Para /implementar

Ler `AGENT.md` e `CLAUDE.md`, começar pelo inventário e pelas medições da Entrega 1 e manter as entregas verificáveis individualmente. Registrar resultados, diferenças para o plano e lacunas de validação. Encaminhar a revisão e a confirmação de produção pela skill `finalizar`.

## Implementação e validação local

- A paginação compartilhada reaproveita uma primeira página completa quando o limite sobe e preserva dados em falhas transitórias do mesmo contexto. As listas de Vencedores, Coletas e Notificações têm tratamento de falha e retentativa. A rolagem do histórico de Coletas agora usa o contêiner do modal. Em Finanças, o inventário não encontrou uma tela que ofereça o mesmo seletor de 10, 30 e 50. O cliente paginado de usuários existe sem consumidor na interface.
- A API usa a projeção por fornecedor e as faixas do manifesto atual para localizar as partes de contratos que precisa abrir. Essa abordagem conserva o formato publicado e dispensa republicar os arquivos. Durante a partida, a consulta pode baixar as partes necessárias antes da cópia geral. A API web processa uma consulta DuckDB por vez e registra o consumo de memória nas consultas demoradas.
- No ensaio local com 600 mil contratos em 12 arquivos, a busca por fornecedor precisou abrir um arquivo de contratos e devolveu os mesmos 29 registros solicitados com limite de 50. A mediana de sete leituras passou de 872 ms para 88 ms. As cópias estavam disponíveis no disco local, sem medir o tempo do R2.
- O site 5.5 usa as oito rotas públicas, com as mídias carregadas como arquivos. Login e rotas de loja carregam seus componentes sob demanda. Finanças consegue definir a primeira conta e liberar o conteúdo no mesmo carregamento. Ambos os produtos voltam à página pública ao sair. O PWA registra o service worker mesmo quando a página já terminou de carregar e evita recarregar o app na primeira instalação do worker.
- O Chrome local validou as oito páginas em 1440 px e 360 px, a abertura de acesso e cadastro, a galeria, a estimativa mensal e o rascunho de contato. Com respostas simuladas, validou a abertura direta em 50, a troca de 30 para 50 mantendo 29 registros, a retentativa das listas, Início e Meus editais. Validou a saída de ambos os produtos, com a outra sessão preservada, e a volta para a 5.5 com o service worker ativo e uma página antiga no cache.
- Passaram os builds combinado, principal e de Licitações, os testes de rotas de build, o TypeScript, as suítes do frontend e da API de Licitações, e as regressões com DuckDB local. Os testes que exigem PostgreSQL foram mantidos desativados nesta rodada.
- A aprovação de produção, os tempos autenticados no Render, a ausência de novas quedas por memória sob tráfego real e o teste de atualização em uma instalação já existente continuam como validações de publicação.
