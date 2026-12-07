# Revisão de estabilidade e controles do Rastreador

## Origem e decisões

Esta revisão parte da implementação publicada em `10f926b5` e reúne a tarefa de padronização dos controles e o anexo “Projeto: reorganização das telas do Rastreador de Licitações”. O produto usa a marca Fin-Gerence e os favoritos de contratos aparecem em Monitorados. Documentação permanece no grupo Licitação. Os formulários de Documentação ficam fora desta revisão.

O trabalho envolve frontend, API e validação operacional do coletor. A autorização de implementação atual vale para a Fase 1. Ao final de cada fase, apresentar arquivos e motivo das mudanças, prints antes/depois, medições aplicáveis e checklist de aceite. A etapa seguinte depende de aprovação. Na finalização, fazer commits locais pequenos por item. Publicação, alterações operacionais e execução de migrations dependem das autorizações correspondentes.

## Mapa técnico

- React, TypeScript e Vite no frontend. Tailwind e `packages/ui/src/styles/globals.css` para estilos. React Router para rotas e filtros na URL, TanStack Query para dados remotos, `tendersApi.ts` para transporte HTTP.
- API Express com Drizzle/PostgreSQL, consultas ao acervo via DuckDB e coleta PNCP separada.
- Navegação e cabeçalho em `TendersApp.tsx`, `TendersShell.tsx`, `TendersSidebar.tsx`, `TendersTopBar.tsx` e `navigation.ts`.
- Início em `DashboardScreen.tsx`, `DashboardPublications.tsx`, `dashboard.ts` e `dashboardMarket.ts`.
- Editais e Contratos em `SearchScreen.tsx`, `ContractsScreen.tsx`, `SearchFiltersPanel.tsx`, `ContractFiltersPanel.tsx`, `FilterPanel.tsx`, `ListView.tsx` e `DetailDrawer.tsx`.
- Concorrentes e CNPJ em `CompetitorsScreen.tsx`, `CompetitorScreen.tsx`, `CompetitorFormDialog.tsx`, `CnpjScreen.tsx`, `routes/competitors.ts` e `cnpjPage.ts`.
- Buscas salvas, Favoritos e Pipeline em `SavedSearchesScreen.tsx`, `SavedSearchFormDialog.tsx`, `TrackingScreen.tsx`, `TrackingBoard.tsx` e nas rotas legadas de `TendersApp.tsx`.
- Configurações, Contas e Coleta em `SettingsModal.tsx`, `CompanyProfileSection.tsx`, `OwnerProfileDialog.tsx`, `UsersSection.tsx`, `AdminAccountsScreen.tsx` e `CollectionPanel.tsx`.
- Notificações em `NotificationsBell.tsx`, `NotificationPreferences.tsx`, `notificationInbox.ts` e `collector/contractNotifications.ts`.

## Fase 1 — Estabilidade

1. Conferir a varredura, a detecção de heartbeat vencido, o limite de execução e o alerta único. Identificar a execução citada quando o histórico permitir. Separar falha histórica, execução concluída e coleta parcial.
2. Medir Início com cache quente e CNPJ. Separar tempo de conexão, partida a frio, preparação do acervo e execução da consulta quando houver evidência disponível. Conferir o skeleton e o backoff da primeira carga. Meta de menos de 2 s para Início quente e menos de 3 s para o CNPJ. Registrar primeira carga após reinício sem reiniciar produção para produzir uma medição.
3. Conferir overflow a 1280 e 1440 px. Conferir deduplicação de contratos pelo controle PNCP com evento, conta e destinatário preservados. Confirmar uma requisição de indicadores em Concorrentes.
4. Corrigir a entrada pelo menu para começar no topo e testar retorno de detalhes nas rotas desktop e móvel. Registrar a posição antes da abertura do detalhe quando necessário. Preservar posição nas interações internas.
5. Usar os testes existentes e acrescentar cobertura para regressões identificadas. Capturar evidências visuais sem dados privados.

## Fase 2 — Controles e navegação

- Centralizar os tokens no escopo do Rastreador com altura 36/40/28 px e fonte 14/12 px no desktop. Até 768 px inclusive, usar 40/44 px e fonte 16 px nos campos. Manter ícones do cabeçalho a 44 px, checkbox de 16 px com linha clicável, raio de 10 px e padding horizontal de 12 px. Usar borda #B6C2CF, hover #94A3B8 e placeholder #7B8A99 no claro, com equivalentes no escuro e anel de foco na cor primária.
- Alinhar controles na mesma linha, implementar estados de foco, hover, desabilitado e erro com mensagem associada. Corrigir CNPJ e teclado numérico, máscara e acionamento do calendário, e o botão Mostrar com pelo menos 28 px.
- Renderizar uma única instância do conteúdo dos filtros por tela, com quatro grupos principais, Mais filtros, uma rolagem e o mesmo estado no sidebar e no painel móvel. Validar foco e teclado na abertura, fechamento e redimensionamento.
- Revisar Esfera, busca global, grupos do menu e Admin restrito ao superadmin. Reutilizar os componentes base já adotados. Validar no desktop e no celular, incluindo foco no iPhone, e guardar prints de Editais, Contratos, Adicionar concorrente e Configurações → Perfil.

## Fase 3 — Telas

- Verificar listas, drawers, estados de carregamento/erro/vazio, filtros redundantes, status e redirects existentes em Editais, Contratos, Concorrentes, Pipeline, Notificações e Início.
- Preservar buscas e favoritos pessoais, o escopo de conta, as etapas compartilhadas e a compatibilidade dos links. Favoritos antigos de editais aparecem em Interesse para quem os marcou quando não há etapa compartilhada. Tratar a migração física solicitada com desenho e prévia aprovados, idempotência e preservação da privacidade.
- Comunicar previamente qualquer impacto em regras de negócio ou contratos de API. Execução de migrations requer autorização explícita.

## Fase 4 — Coleta e refinamentos

- Medir o paralelismo diário existente contra a referência sequencial. Comparar duração, completude, checkpoints e HTTP 429 respeitando Retry-After. Uma mudança de frequência fica para decisão após as medições.
- Conferir sugestões de concorrentes pelos termos das buscas e contraste no tema escuro, incluindo Limpar.

## Validação

Rodar os scripts existentes de teste, tipos e build conforme as áreas tocadas. Usar dados sintéticos para comparar prints nas mesmas resoluções e verificar carregamento, erro transitório e recuperação. Ativar testes de banco somente com destino de teste comprovado. Consultas operacionais em produção devem preservar o ambiente. Registrar separadamente o que foi medido em produção e o que foi reproduzido em ambiente controlado.
