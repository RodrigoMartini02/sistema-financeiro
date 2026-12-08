# Plano de Implementação: Concluir as pendências do Rastreador de Licitações

## Origem

- Arquivo de especificação `.portal/tasks/tenders-tracker-backlog.md`.
- Data do planejamento e da aprovação 08/12/2026, horário de Brasília.
- Base consultada `beab8f28` em `main`.
- Classificação `fullstack` com etapa `infra/deploy` restrita à operação do Agendador do Windows. O frontend concentra os ajustes de interface. A API, o leitor do acervo e o coletor entram nas medições e nas validações.
- O [plano de revisão](revisao-pos-implementacao-rastreador.md) continua como referência dos cinco blocos e das aprovações entre etapas. Este plano consolida as pendências e as solicitações posteriores.

## Resumo

Reservar ao conteúdo o espaço correto ao lado do menu, manter os filtros visíveis durante a rolagem dos resultados e concluir os ajustes de acompanhamento. A informação técnica sobre a coleta ficará no painel administrativo. As demais etapas comprovam desempenho, retomada agendada e comportamento dos controles em navegadores e dispositivos reais.

## Escopo

### Dentro do escopo

- Avisos técnicos de falha e atraso restritos a **Configurações → Admin → Coleta**.
- Layout da sidebar, painel único de filtros responsivos em Editais e Contratos e padronização dos controles internos.
- Nome **Meus editais**, quadro vazio com cinco etapas, navegação nos detalhes e ajustes de Concorrentes, listas, notificações, Perfil, Configurações e Documentação já definidos na revisão.
- Medições em Concorrentes/CNPJ e no Início, validação operacional da retomada às 19h, comparativo sequencial/paralelo e conferências de navegador e dispositivo.

### Fora do escopo

- Redesenho de Finanças, da tela de Documentação ou dos modais públicos já entregues. Os modais públicos entram pela validação de senha e foco, com correções limitadas ao aceite caso ela revele uma regressão.
- Mudança de frequência da coleta, troca de hospedagem, alteração de `.env`, publicação ou execução de migrations. Qualquer ativação no PC depende da janela operacional aprovada.
- Mudanças nas regras de negócio, nas permissões ou nos contratos públicos de API.

## Leitura de contexto

- `AGENT.md`, `AGENTS.md` e `CLAUDE.md` da raiz. Foi verificada a ausência de `frontend/AGENT.md`, `backend/AGENT.md`, `apps/site/AGENT.md`, `apps/tenders/web/AGENT.md` e `apps/tenders/api/AGENT.md`.
- Task de origem, [revisão pós-implementação](revisao-pos-implementacao-rastreador.md), [padronização dos modais](padronizacao-auth-licitacoes.md) e [README operacional](../../apps/tenders/api/README.md).
- O `TendersShell` expande a sidebar no hover e no foco, mas o recuo atual do conteúdo acompanha somente a opção fixada. O mesmo shell consulta o alerta de coleta periodicamente. `CollectionPanel` já exibe as falhas da varredura e o histórico operacional.
- Editais e Contratos passam o mesmo JSX de filtros a um painel lateral e a um drawer. O `DetailDrawer` já seleciona anterior e próximo pelo índice da lista recebida. O `TrackingScreen` usa um estado vazio genérico quando nenhuma coluna tem editais.
- Os resumos de CNPJ e Início já publicam `Server-Timing`. O cliente tem timeout para resumos e há cache de agregados por esfera. O coletor já possui o piloto incremental com concorrência de até dois pedidos e o painel implementa `-ScheduledAt` com disparo no logon. A última conferência registrada do PC mostrou a tarefa diária sem essa configuração de retomada.

## Impacto por área

### Frontend

- Ajustar o shell e a sidebar em conjunto, mantendo uma fonte de verdade para a largura efetiva do menu aberto, fixado ou recolhido. Manter a navegação móvel e a opção de fixar o menu.
- Retirar a renderização e a consulta periódica do alerta do shell. No painel de Coleta, usar os dados administrativos existentes para manter visíveis apenas nesse local os diagnósticos de falha e atraso, evitando duplicar o aviso de falha que o painel já apresenta.
- Compartilhar o componente de layout dos filtros e os controles existentes. Em desktop, a área de resultados rola com os filtros no lugar. Em alturas reduzidas, manter os filtros principais visíveis e disponibilizar os campos adicionais por **Mais filtros** em uma área acessível. No mobile, o mesmo conteúdo abre no painel de filtros. Preservar valores na URL, reset, foco, paginação e posição ao retornar do detalhe.
- Aplicar tokens reutilizáveis conforme o escopo aprovado, com 36 px para controles comuns e 40 px para busca principal no desktop. Até 768 px, usar 40 e 44 px respectivamente e fonte de 16 px em campos. Preservar os tokens de chips, a área dos controles do cabeçalho, máscara, calendário, teclado numérico do CNPJ, alinhar controles da mesma linha e validar estados de erro, desabilitado, hover e foco nos dois temas.
- Renomear os textos visíveis de **Pipeline** para **Meus editais**, preservando chaves internas e preferências existentes. Exibir as cinco colunas com quadro vazio e colocar a orientação aprovada em **Interesse**. Manter os estados de carregamento e erro.
- Revisar os demais ajustes do [Bloco 4](revisao-pos-implementacao-rastreador.md#bloco-4--telas) com base no comportamento atual. Cobrir título e CNPJ do concorrente, quatro KPIs e cinco próximos vencimentos no drawer, gráfico mensal em colunas no formato `jan/26`, fornecedor fixo ao limpar, toggle Cards/Tabela junto de Ordenar, célula de acompanhamento, descrição do item de maior valor, linha secundária das notificações, Perfil, preferências e entrada **Documentação**.

### Backend

- Preservar os endpoints de status, histórico e alerta de coleta e sua autorização de superadmin. Preservar a cobertura disponível para as buscas.
- Medir resumo, Parceiros/Órgãos clientes, tendências e Início com a instrumentação já disponível. Usar tempos do navegador, `Server-Timing` e plano de consulta DuckDB para isolar latência de rede, inicialização ou disponibilidade do acervo e processamento. Otimizar apenas o gargalo observado. Preservar escopo, cache, cancelamento e nova tentativa.
- Comparar o incremental com concorrência 1 e 2 nas mesmas janelas e no mesmo estado inicial. Registrar duração, registros, janelas completas, `429`, esperas observadas e publicação. Validar as sugestões de concorrentes com compras das buscas salvas na conta e esfera ativas.

### Banco de dados

- Usar os dados, checkpoints e registros de execução existentes. A medição pode embasar uma proposta separada de índice ou alteração de esquema.
- Atenção: migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

- Em ambiente isolado, verificar a retomada após trava ocupada e reinicialização, a exclusão mútua e a idempotência após conclusão. Depois, na janela operacional aprovada, registrar a configuração atual e aplicar ao Agendador do PC o horário equivalente às 19h de Brasília em `-ScheduledAt` e o disparo no logon. Preservar usuário, diretório de trabalho, argumentos, demais configurações e `IgnoreNew`. Conferir a próxima execução e a evidência nos logs.
- Usar configurações de teste delimitadas ao processo para o comparativo de concorrência. Preservar os parâmetros da rotina publicada e o gravador exclusivo do acervo.

## Arquivos provavelmente afetados

- Layout e navegação em `apps/tenders/web/src/layout/TendersShell.tsx`, `TendersSidebar.tsx` e `apps/tenders/web/src/utils/navigation.ts`.
- Busca e acompanhamento em `apps/tenders/web/src/screens/SearchScreen.tsx`, `ContractsScreen.tsx`, `TrackingScreen.tsx` e nos componentes `FilterPanel.tsx`, `SearchFiltersPanel.tsx`, `ContractFiltersPanel.tsx`, `DetailDrawer.tsx` e `TrackAction.tsx` em `apps/tenders/web/src/components/`.
- Diagnóstico, telas e dados em `apps/tenders/web/src/components/CollectionPanel.tsx`, `DashboardPublications.tsx`, `apps/tenders/web/src/screens/CompetitorScreen.tsx`, `DashboardScreen.tsx`, `CnpjScreen.tsx` e seus serviços existentes.
- API e coletor em `apps/tenders/api/src/routes/overview.ts`, `apps/tenders/api/src/services/dashboardMarket.ts`, `cnpjPage.ts`, `apps/tenders/api/src/collector/dailyRoutine.ts`, `pncpClient.ts`, `apps/tenders/api/scripts/run-collector-on-pc.ps1` e `apps/tenders/api/scripts/collector-panel/windows.mjs`.
- Referências de componentes em `packages/ui/src/components/form.tsx`, `DateField.tsx` e de modais públicos em `apps/site/src/screens/public/LoginPage.tsx` e `TendersRegistrationForm.tsx`.

## Estratégia de implementação

1. Remover os avisos do topo e manter o diagnóstico no painel administrativo. Testar usuário comum, superadmin e troca de sessão. Validar a retomada da coleta com trava e checkpoints em ambiente de teste. Realizar a ativação no PC na janela autorizada e registrar seu estado operacional.
2. Medir o Início e Concorrentes/CNPJ com sessão e dados comparáveis. Reproduzir o carregamento lento, revisar cancelamento e tentativas dos resumos, parceiros e tendências, e testar o gráfico de Publicações nos dois períodos. Aplicar otimizações direcionadas e repetir a medição.
3. Corrigir a ocupação da sidebar e adaptar o painel único de filtros e a rolagem dos resultados. Aplicar as escalas e estados aos controles internos. Conferir foco, teclado, resize e o comportamento da busca ao voltar dos detalhes.
4. Aplicar o nome **Meus editais**, as colunas no estado vazio e a entrada de Documentação. Reproduzir a navegação que pula itens e alimentar o painel de detalhes com a sequência que corresponde à lista efetivamente exibida. Completar os ajustes de tela já aprovados e verificar os comportamentos que já estiverem implementados.
5. Executar o comparativo da incremental, verificar sugestões de fornecedores e contraste em tema escuro. Validar os avisos nativos de senha no Chrome e a ausência de zoom indesejado ao focar campos no iPhone. Consolidar evidências e pendências operacionais por etapa.

## Regras de negócio identificadas

- Favoritos e buscas salvas são pessoais. Etapas, observações e histórico do acompanhamento pertencem à conta. O rótulo **Meus editais** preserva essa distinção e todas as transições atuais.
- A área tem cinco etapas. **Interesse**, **Analisar**, **Vou participar**, **Participei** e **Descartado** continuam com os valores persistidos atuais.
- A coleta preserva sua frequência e volta aos checkpoints válidos. Uma rodada concluída do mesmo horário não é reexecutada. Apenas um processo grava o acervo por vez.
- O fornecedor da página de um concorrente permanece aplicado na aba Contratos, inclusive ao limpar os demais filtros.

## Regras multi-tenant e segurança

- Usar a conta e o usuário da sessão validada no servidor. Manter o catálogo público por esfera distinto dos agregados privados e manter os recortes atuais nas chaves de cache.
- Manter a autorização de superadmin no backend para dados operacionais. A remoção do aviso global preserva acesso somente pelo painel administrativo e a proteção na troca de sessão.
- Usar contas e dados de teste nas evidências de autenticação. O escopo preserva os fluxos de relatórios e PDFs.

## Validações necessárias

- Preservar validação de esfera, filtros, ordenação, paginação, CNPJ e identificadores nas URLs e APIs. Conferir acesso direto, voltar e alternância entre breakpoints.
- Conferir posição do painel de filtros ao rolar resultados longos, alinhamento de controles da mesma linha e acesso a **Mais filtros** em janelas baixas. Testar os estados aberto, recolhido, fixado, hover e foco do menu.
- Fixar o recorte e o método antes das medições. Para desempenho, registrar quando os dados principais se tornam utilizáveis, o escopo da conta/esfera, o estado do cache e o tempo informado pela API. Registrar o primeiro acesso após hibernação em separado.

## Testes necessários

### Frontend

- Exercitar aviso global ausente para ambos os perfis, acesso administrativo, página de Documentação pelo menu e textos visíveis de **Meus editais**.
- Cobrir quadro vazio, navegação anterior/próximo por clique e teclado, retorno à posição da lista, filtros responsivos com uma instância e preservação do fornecedor ao limpar.
- Conferir estados vazio, carregando, erro, nova tentativa, foco e desabilitado, inclusive nos controles de data e CNPJ.

### Backend

- Validar permissões administrativas, isolamento por conta e sugestões por pessoa e esfera. Conferir retomada por horário, continuidade dos checkpoints e execução concluída ignorada ao tentar novamente.
- Verificar equivalência de janelas, completude e comportamento em `429` na comparação sequencial/paralela.

### E2E

- Usar 1280 e 1440 px, um cenário móvel até 768 px e tamanhos próximos aos breakpoints existentes. Registrar antes/depois de Editais, Contratos, Adicionar concorrente e Configurações → Perfil.
- Usar Chrome com o gerenciador habilitado para observar os avisos de sugestão e salvamento. Usar Safari em iPhone físico para observar o foco e o zoom nos modais e controles internos. Registrar perfil, dispositivo e resultados.

## Comandos de validação sugeridos

```powershell
npm test
npm run typecheck
npm run build:tenders
npm run build:main
npm --prefix apps/tenders/api test
npm --prefix apps/tenders/api run build
npm --prefix apps/tenders/api run test:collector-panel
```

As suítes de banco exigem um destino de teste identificado. O build do site público é pertinente se os testes de navegador levarem a ajustes nessa superfície.

## Riscos e pontos de atenção

- Trocar o contêiner de rolagem pode afetar a paginação e a restauração da posição da lista. Testar entrada pelo menu, links diretos e retorno do detalhe.
- O painel de filtros precisa caber em janelas baixas e continuar operável com teclado e ampliação. Conferir que o cabeçalho e o menu nunca recobrem controles da área principal.
- Medições após hibernação, com cache quente e com acervo em preparação têm custos diferentes. Registrar esses cenários ao interpretar os números.
- A carga histórica pode deter a trava por horas. Preservar o progresso publicado e evitar dois gravadores ativos. Os avisos nativos de senha variam conforme as configurações do navegador.

## Perguntas em aberto

- Confirmar a janela operacional para ativar a retomada no Agendador, a sessão autorizada para as medições e a disponibilidade de um iPhone físico. Essas dependências se aplicam às validações correspondentes.

## Critérios de aceite do plano

- Usuário comum e superadmin navegam pelo Rastreador com o topo livre dos avisos técnicos. O superadmin encontra falha e atraso no painel de Coleta.
- A sidebar nunca encobre a área principal nos estados aprovados. A rolagem dos resultados deixa os filtros visíveis em desktop e há uma única instância de filtros por tela, com configurações preservadas no mobile.
- Os controles internos atendem aos tamanhos, estados e interações aprovados. O Início e as demais telas conferidas a 1280 e 1440 px mantêm a rolagem horizontal restrita a seus contêineres necessários.
- **Meus editais** aparece no menu, na tela e nos textos relacionados. A rota e as preferências continuam válidas. O quadro vazio exibe as cinco colunas e a dica em **Interesse**. Anterior e próximo avançam um item por ação e **Documentação** está no grupo **Licitação**.
- As medições registram Concorrentes em menos de 3 s e Início com cache quente em menos de 2 s. A retomada comprova o respeito à trava e aos checkpoints. O comparativo incremental documenta duração, completude e respostas `429`.
- Os testes e as capturas previstos foram registrados, incluindo os resultados de Chrome e iPhone físico.

## Observações para a skill implementar

- Usar este arquivo, a task de origem e o plano de revisão como contexto. Preservar a ordem e a aprovação entre etapas prevista na revisão. Registrar as evidências e o estado operacional de cada uma.
- Reusar componentes, estados e serviços existentes. Novos identificadores de código em inglês e textos de interface em português. Manter os estilos em classes e componentes compartilhados.
- Usar o fluxo de aprovação do projeto para configuração do Windows, migrations e publicação. A aprovação deste plano autoriza seu salvamento.
