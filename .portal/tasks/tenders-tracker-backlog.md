# Task: Concluir as pendências do Rastreador de Licitações

## Contexto

O Rastreador funciona em `apps/tenders/web`, com API e coletor em `apps/tenders/api`. Os modais públicos de acesso ficam em `apps/site`. Esta task consolida as pendências das entregas de 06 e 07/12/2026 e os ajustes solicitados na revisão de 08/12/2026. A referência da revisão é o commit `beab8f28` em `main`.

- A [revisão pós-implementação](../plans/revisao-pos-implementacao-rastreador.md) define os critérios de desempenho, controles, telas e coleta. O [plano dos modais públicos](../plans/padronizacao-auth-licitacoes.md) define as validações restantes de Chrome e iPhone.
- O alerta de coleta é consultado e exibido pelo `TendersShell.tsx` para o superadmin. O painel administrativo de Coleta já concentra o histórico operacional.
- A sidebar desktop usa largura variável. O usuário relatou que o conteúdo fica sob o menu. Editais e Contratos inserem o mesmo JSX de filtros no painel desktop e no drawer móvel.
- A área de acompanhamento ainda aparece como **Pipeline**. Quando a lista inteira está vazia, a tela exibe um estado vazio no lugar das cinco colunas.
- O código da retomada agendada já entrou na `main`. Na última conferência do PC em 08/12, a tarefa das 19h tinha apenas o disparo diário e estava sem `-ScheduledAt`. A rodada de 07/12 foi adiada porque outro processo de coleta detinha a trava.

## Problema

O aviso operacional ocupa o topo do Rastreador. A sobreposição da sidebar compromete a leitura e a interação com a área principal. Os filtros desaparecem quando se rola a página, dificultando refinar a busca em listas longas. O acompanhamento ainda tem o rótulo anterior e perde a referência das etapas quando está vazio. As metas de desempenho, a retomada automática no PC e parte das verificações de navegador ainda precisam de evidência.

## Objetivo

Concluir os ajustes de navegação, layout, filtros e acompanhamento de Licitações. Concentrar o diagnóstico da coleta no painel administrativo e documentar a validação de desempenho, agendamento e acessibilidade nos dispositivos previstos.

## Decisão Técnica Desejada

Reservar ao conteúdo o espaço que sobra ao lado da sidebar, com a largura do menu refletida em cada estado. Em Editais e Contratos, manter o painel lateral de filtros na tela enquanto a área de resultados rola. Reutilizar uma única instância responsiva por tela e preservar o estado dos filtros ao passar entre desktop e celular. Avaliar durante o planejamento a estrutura de layout e rolagem que atende esses requisitos com a stack existente.

Usar **Meus editais** em todos os textos da interface referentes à área de acompanhamento, mantendo `/acompanhamento`. Manter o diagnóstico técnico no painel de Coleta, com a autorização atual do backend.

## Escopo Funcional

### Dentro do escopo

- Retirada do aviso técnico do topo do Rastreador, inclusive na sessão de superadmin.
- Correção da sobreposição da sidebar e da rolagem dos resultados em Editais e Contratos.
- Renomeação de **Pipeline** para **Meus editais**, quadro vazio com as cinco etapas e revisão da navegação entre itens no painel de detalhes.
- Padronização dos controles internos. Revisão dos ajustes pendentes na página do concorrente, nas listas, nas notificações e em Configurações, conforme o plano de revisão. Inclusão de **Documentação** no menu **Licitação**.
- Medições em Concorrentes/CNPJ e no Início. Validação da retomada no Agendador do Windows e do comparativo entre execução sequencial e paralela.
- Validação dos avisos nativos de senha no Chrome e do foco em campos no iPhone físico.

### Fora do escopo inicial

- Regras de negócio do acompanhamento, cadastro, sessão, favoritos e notificações funcionais.
- Redesenho do produto Finanças e da tela de Documentação.
- Mudança de hospedagem ou de frequência da coleta. O comparativo da coleta orienta uma decisão posterior sobre frequência.
- Publicação em produção, alterações de `.env` ou execução de migrations. A ativação no PC exige a janela operacional aprovada.

## Requisitos de Frontend

- Remover o aviso técnico de falha da área global. Preservar as notificações funcionais e o acesso ao histórico em **Configurações → Admin → Coleta**.
- Fazer a área principal respeitar a borda da sidebar expandida ou recolhida, inclusive nas transições e ao usar teclado. Manter o menu móvel disponível.
- Em desktop, manter os filtros de Editais e Contratos visíveis durante a rolagem dos resultados. Em mobile, preservar a abertura e o fechamento dos filtros. Manter o mesmo estado de seleção, os parâmetros na URL e o comportamento de voltar do detalhe. Usar apenas uma instância de filtros em cada tela.
- Aplicar a escala aprovada aos campos e botões internos. Usar 36 px em controles comuns e 40 px na busca principal em desktop. Usar 40 px e 44 px, respectivamente, até 768 px, com fonte de 16 px nos campos móveis. Manter estados visuais, máscara, calendário, teclado numérico para CNPJ e foco por teclado nos temas claro e escuro.
- Usar **Meus editais** no menu, na tela, nos rótulos de acompanhamento e nos demais textos que nomeiam a área. Exibir **Interesse**, **Analisar**, **Vou participar**, **Participei** e **Descartado** mesmo sem editais. Exibir na primeira coluna a dica “Use 'Acompanhar' em um edital para trazê-lo para cá.” e usar o subtítulo do cabeçalho como orientação geral.
- Fazer anterior e próximo avançarem exatamente um item no painel de detalhes, com restauração da posição da lista ao voltar. Revisar em Concorrentes o título, os KPIs, os próximos vencimentos, o gráfico mensal e a permanência do filtro de fornecedor. Conferir os demais ajustes de lista, notificações, Perfil e Configurações previstos no [Bloco 4](../plans/revisao-pos-implementacao-rastreador.md#bloco-4--telas).
- Registrar no Chrome os avisos nativos de sugestão e salvamento de senha. Conferir no Safari de um iPhone físico o comportamento do zoom ao focar os campos dos modais públicos e dos controles internos alterados.

## Requisitos de Backend

- Preservar o endpoint e os registros administrativos da coleta. Manter a autorização de superadmin do lado do servidor.
- Medir o resumo do concorrente e as consultas de parceiros separadamente. No Início, documentar a latência com cache quente e depois da hibernação. Distinguir tempo de conexão, disponibilidade do acervo e custo de consulta. Preservar cancelamento e recuperação de consultas lentas.
- Comparar coleta incremental sequencial e paralela nas mesmas janelas. Registrar duração, volume, completude, HTTP `429` e respeito a `Retry-After`. Verificar as sugestões de fornecedores com as buscas salvas da conta ativa.
- Na janela operacional aprovada, validar no Agendador a retomada por horário com os argumentos existentes, acrescidos de `-ScheduledAt` e do disparo no logon. Preservar checkpoints e exclusão mútua. Conferir retomada após trava ocupada e após retorno do PC, com evidência de que uma rodada já concluída é ignorada.

## Requisitos de Banco de Dados

O escopo inicial usa o histórico, os checkpoints e os dados existentes. Avaliar eventual necessidade de índices ou mudanças de consulta a partir das medições. Tratar qualquer necessidade de schema como decisão separada, com autorização explícita antes de execução.

## Requisitos de Segurança e Multi-Tenant

- Manter Coleta e diagnósticos operacionais no escopo do superadmin. Confirmar que a troca de sessão preserva essa restrição, inclusive quando houver dados em cache.
- Manter conta e usuário derivados da sessão validada no servidor. Preservar o caráter pessoal de favoritos e buscas salvas e o caráter compartilhado das etapas da conta.
- Usar ambiente isolado ou sessão autorizada para medições e testes. Usar dados de teste nas evidências de login, cadastro e filtros. Manter segredos e detalhes de infraestrutura fora das mensagens visíveis ao usuário final.

## Requisitos de Migração ou Compatibilidade

- Preservar `/acompanhamento`, links diretos, filtros nas URLs, preferências de visualização, etapas e histórico. Manter os contratos de API e a compatibilidade dos dados existentes.
- Preservar horário, argumentos operacionais, progresso publicado e trava da coleta durante eventual atualização da tarefa do Windows.
- Usar inglês em novos arquivos e identificadores de código. Usar português nos textos da interface.

## Requisitos de Testes

### Frontend

- Cobrir sidebar recolhida, aberta e fixada. Verificar sobreposição, rolagem e acesso a controles por teclado.
- Conferir filtros em Editais e Contratos durante a rolagem dos resultados e na troca de breakpoint, incluindo valores preenchidos, foco, fechar e limpar.
- Cobrir o nome **Meus editais**, as cinco colunas vazias, anterior/próximo, o retorno à posição da lista e a ausência do aviso global para os dois perfis.

### Backend

- Validar permissões do painel administrativo e isolamento das buscas e sugestões.
- Conferir retomada de rodada adiada, execução idempotente, preservação de checkpoints e comparabilidade das medições. Usar ambiente de teste identificado.

### E2E

- Verificar larguras de 1280 e 1440 px e uma largura móvel até 768 px. Registrar antes/depois em Editais, Contratos, Adicionar concorrente e Configurações → Perfil.
- Registrar a medição de Concorrentes/CNPJ e do Início, incluindo como cada cenário foi obtido.
- Verificar no dispositivo ou navegador real as interações nativas de senha e o foco sem zoom. Registrar o dispositivo, o perfil e os resultados.

## Arquivos Provavelmente Afetados

### Frontend

- `apps/tenders/web/src/layout/TendersShell.tsx`, `apps/tenders/web/src/layout/TendersSidebar.tsx` e `apps/tenders/web/src/utils/navigation.ts`.
- `apps/tenders/web/src/screens/SearchScreen.tsx`, `apps/tenders/web/src/screens/ContractsScreen.tsx`, `apps/tenders/web/src/screens/TrackingScreen.tsx` e `apps/tenders/web/src/screens/CompetitorScreen.tsx`.
- `apps/tenders/web/src/components/FilterPanel.tsx`, `SearchFiltersPanel.tsx`, `ContractFiltersPanel.tsx`, `DetailDrawer.tsx`, `TrackAction.tsx`, `CollectionPanel.tsx` e `DashboardPublications.tsx` no mesmo diretório.
- `packages/ui/src/components/form.tsx` e `packages/ui/src/components/DateField.tsx` para avaliar reaproveitamento.
- `apps/site/src/screens/public/LoginPage.tsx` e `apps/site/src/screens/public/TendersRegistrationForm.tsx` como referências para a validação dos modais públicos.

### Backend

- `apps/tenders/api/src/routes/overview.ts`, `apps/tenders/api/src/services/dashboardMarket.ts` e `apps/tenders/api/src/services/cnpjPage.ts`.
- `apps/tenders/api/src/collector/dailyRoutine.ts`, `apps/tenders/api/src/collector/pncpClient.ts`, `apps/tenders/api/scripts/run-collector-on-pc.ps1` e `apps/tenders/api/scripts/collector-panel/windows.mjs`.

### Banco de Dados

- A identificar durante o planejamento apenas se a medição justificar mudança de schema ou índice.

## Critérios de Aceite

- O topo do Rastreador permanece sem o aviso de falha da coleta para usuários comuns e superadmins. O superadmin consulta o diagnóstico no painel de Coleta.
- A área principal começa na borda da sidebar nos estados aberto e recolhido. Em desktop, rolar os resultados mantém os filtros visíveis. Cada tela mantém uma instância de filtros e preserva suas seleções no mobile.
- **Meus editais** é o nome visível em todas as superfícies aplicáveis. A rota existente e os links continuam funcionando. As cinco colunas aparecem com quadro vazio e **Documentação** está no grupo **Licitação**.
- Anterior e próximo percorrem um item por acionamento. Os controles das telas internas seguem a escala aprovada, com foco visível e evidências em desktop e celular.
- A medição documenta Concorrentes em menos de 3 s e o Início com cache quente em menos de 2 s, com os cenários de teste registrados.
- Uma rodada adiada retoma a partir dos checkpoints após liberação da trava ou retorno do PC. O comparativo sequencial/paralelo informa duração, completude e limites da fonte.
- Há registro da validação dos avisos nativos de senha no Chrome e do foco no iPhone físico.

## Perguntas Para o Planejamento

- Como manter os filtros permanentemente visíveis e todos os campos acessíveis em janelas com pouca altura?
- Qual é a fonte de verdade para a largura da sidebar e para a área de rolagem em cada tela?
- Qual sessão de teste, iPhone físico e janela operacional estarão disponíveis para as validações?
- Quais ajustes do [plano de revisão](../plans/revisao-pos-implementacao-rastreador.md) já atendem aos critérios na implementação atual e quais ainda precisam de mudança?

## Instruções Para a Skill Planejar

- Usar esta task e o plano de revisão como referências. Inspecionar os arquivos citados e confirmar o estado atual antes de propor alterações.
- Ler `AGENTS.md` e `AGENT.md` da raiz, `CLAUDE.md` e as instruções específicas de frontend e backend disponíveis.
- Classificar cada entrega como `frontend`, `backend`, `database` ou `infra`, conforme as evidências. Dividir a proposta em etapas pequenas e revisáveis, com critérios próprios para UI, medições, operação e validação em dispositivos.
- Criar o plano em `.portal/plans/`, sem implementar código, instalar dependências ou executar migrations durante o planejamento. Preservar a aprovação entre blocos prevista no plano de revisão.

## Instruções do Projeto Consideradas

- Foram lidos `AGENT.md`, `AGENTS.md` e `CLAUDE.md` da raiz. `frontend/AGENT.md` e `backend/AGENT.md` estavam ausentes. Também foram verificadas as localizações `apps/site/AGENT.md`, `apps/tenders/web/AGENT.md` e `apps/tenders/api/AGENT.md`, sem arquivos nesses caminhos.
