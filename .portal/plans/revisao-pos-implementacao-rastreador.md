# Plano de implementação da revisão pós-implementação do Rastreador

## Origem

- Especificação principal — anexo “Revisão pós-implementação: Rastreador de Licitações (Fin-Gerence)”, enviado como `Texto colado.txt` em 06/12/2026.
- Referência complementar — solicitação anterior de padronização dos controles e [plano de estabilidade e controles](estabilidade-e-controles-rastreador.md).
- Planejamento e aprovação em 06/12/2026. A base publicada é `6ffe1516`.
- Classificação **fullstack**, com impactos no frontend, na API e no agendamento da coleta no PC com Windows. Eventuais mudanças de schema dependem das evidências de desempenho ou da necessidade de persistência operacional.

## Resumo

Corrigir primeiro a perda de rodadas da coleta, a interrupção efetiva da Varredura e a visibilidade do aviso para superadministradores. Na sequência, medir e corrigir a lentidão e o overflow, normalizar os controles, aplicar os ajustes pedidos nas telas e avaliar os refinamentos da coleta.

## Escopo e decisões

- Executar os cinco blocos na ordem abaixo. Ao fim de cada bloco, entregar resumo das mudanças e dos arquivos, print, log ou medição conforme o caso e checklist de aceite. Aguardar aprovação antes de iniciar o próximo bloco.
- No Bloco 4, renomear **Pipeline** para **Meus editais** nas superfícies da interface que hoje mostram o nome dessa área. Preservar a rota `/acompanhamento`, os links diretos, as preferências existentes e a lógica das etapas.
- Manter a frequência atual da Varredura aos domingos. Avaliar a frequência de 1–2 horas da incremental somente no Bloco 5, com medições.
- Preservar a tela de Documentação e posicionar seu link no grupo Licitação. Preservar os contratos de API, regras de negócio e isolamento das contas. Comunicar previamente qualquer mudança necessária nesses pontos.
- Usar componentes e classes reutilizáveis para as alterações de UI, sem CSS inline novo nem HTML em string.
- As mudanças no agendamento ativo, na hospedagem, no deploy e no banco de produção seguem as autorizações operacionais do projeto. A aprovação deste documento autoriza salvar o plano.

## Leitura de contexto

- Especificação, `AGENT.md`, `AGENTS.md`, regras de fluxo de `CLAUDE.md` e [README operacional de Licitações](../../apps/tenders/api/README.md).
- Agendador do Windows e logs de 06/12. A tarefa das 19h disparou, a recuperação local detinha a trava de orquestração e a rotina saiu com código `1`. A tarefa tinha retomada ao voltar disponível e zero novas tentativas configuradas. O Render serve a API e o Cron de coleta consta como suspenso na documentação operacional.
- A regra semanal em `dailyRoutineSteps.ts` explica a previsão de 13/12, domingo. A execução de 04/12 foi encerrada pelo watchdog após cerca de 61h24min. A aplicação atual verifica prazo e heartbeat, mas o limite depende de o trabalho cooperar e não supervisiona a interrupção física do processo.
- O endpoint `/collection/alert` exige superadmin. No frontend, a consulta usa essa permissão para disparar, mas o aviso pode ler dado em cache. A renderização precisa verificar a permissão atual.
- A base atual já contém cache de cinco minutos para os agregados de mercado, timeout de 15 segundos por tentativa dos resumos, busca de sugestões de concorrentes e piloto incremental com concorrência de até dois pedidos. Validar a cobertura e evoluir essas implementações conforme as medições.

## Impacto por área

| Área | Impacto esperado |
|---|---|
| Frontend | Aviso de coleta, estados de carregamento e erro, largura do Início, controles, navegação e componentes compartilhados. Validar papéis diferentes, tema escuro, teclado e tamanho de tela. |
| Backend | Retomada, supervisão e sinais de progresso da coleta. Medição e otimização do CNPJ, parceiros, Dashboard e agregados por esfera. Reusar rotas, serviços e validações existentes. |
| Banco e acervo | Examinar histórico, locks e consultas existentes. Medir filtros por CNPJ no DuckDB e leitura do Parquet. Priorizar reaproveitamento do progresso existente. Se for indispensável persistir estado novo ou criar índice, documentar dados, tamanho, compatibilidade e estratégia de aplicação. |
| Operação | Agendador do Windows, recuperação local em curso, timeout e encerramento de subprocessos. Medir o impacto da hibernação do Render e apresentar a opção operacional junto aos dados. |
| Testes e documentação | Atualizar cobertura de falhas, concorrência, cache, permissões e interações afetadas. Documentar o comportamento operacional novo e entregar evidência por bloco. |

## Arquivos provavelmente afetados

- **Bloco 1** — `apps/tenders/api/scripts/run-collector-on-pc.ps1`, `scripts/collector-panel/windows.mjs`, `src/collector/dailyRoutine.ts`, `dailyRoutineCli.ts`, `dailyRoutineSteps.ts`, `runs.ts`, `repository.ts`, `routes/overview.ts` e `apps/tenders/web/src/layout/TendersShell.tsx`.
- **Bloco 2** — `cnpjPage.ts`, `contractStore/cnpjQueries.ts`, `dashboardMarket.ts`, `DashboardPublications.tsx`, `DashboardScreen.tsx`, `CnpjScreen.tsx`, `CompetitorScreen.tsx`, `cnpjService.ts` e os utilitários existentes de timeout e novas tentativas.
- **Bloco 3** — componentes compartilhados `form.tsx`, `button.tsx` e `DateField.tsx`, estilos do Rastreador, `TrackAction.tsx`, `FilterPanel.tsx`, filtros de Editais e Contratos, formulários de Concorrentes, Buscas salvas e Configurações.
- **Bloco 4** — `DetailDrawer.tsx`, `CompetitorScreen.tsx`, `CompetitorsScreen.tsx`, `ContractsScreen.tsx`, `SearchScreen.tsx`, `ListView.tsx`, `NoticeDetailView.tsx`, `NotificationsBell.tsx`, `TrackingScreen.tsx`, `TrackingBoard.tsx`, `TendersSidebar.tsx`, `navigation.ts` e os componentes de Configurações.
- **Bloco 5** — `collector/config.ts`, `pncpClient.ts`, `routes/competitors.ts`, serviço de sugestões, `CompetitorFormDialog.tsx` e os estilos dos filtros.

## Estratégia de implementação

### Bloco 1 — Coleta

1. Reproduzir o cenário de 06/12 no fluxo local. Distinguir rodada concluída, não iniciada, adiada por trava e interrompida. Usar identificador do horário programado e os checkpoints disponíveis para detectar a pendência e retomá-la quando a trava estiver livre. A retomada deve sobreviver à reinicialização, evitar repetição de rodada concluída e sinalizar o atraso ao superadmin sem repetir o mesmo alerta.
2. Preservar a coleta ativa e a trava de orquestração. Supervisionar a etapa de Varredura em processo próprio e aplicar o limite atual de uma hora. Usar heartbeat periódico e detectar perda de sinal. Ao expirar, interromper apenas o processo da execução supervisionada, registrar a falha uma única vez e confirmar que a próxima execução adquire a trava. Prever saída normal, cancelamento e proteção contra finalização tardia.
3. Preservar a guarda de superadmin no backend e exigir a mesma permissão na renderização do aviso. Cobrir cliente, superadmin e troca de sessão com cache preenchido.
4. Entregar evidências do catch-up, do encerramento da Varredura e da visibilidade do aviso. Confirmar separadamente o estado operacional da rotina diária.

### Bloco 2 — Performance e carregamento

1. Medir `/api/tenders/cnpj/00456865000167?compact=1&catalogSphere=M` e Parceiros/Órgãos clientes separadamente. Usar `Server-Timing` e o plano do DuckDB para separar conexão, espera pela cópia do acervo e custo das consultas. Escolher a otimização com base no plano real, considerando redução de leituras, layout do acervo ou agregação por CNPJ e revisão.
2. Reaproveitar o timeout de cada tentativa e o backoff, aplicar a proteção também às consultas de parceiros e tendências relevantes, preservar cancelamento ao sair e exibir erro com nova tentativa quando a espera ultrapassar o limite da interface. Testar recuperação, carregamento e erro persistente.
3. Medir o Início após hibernação e com cache quente. Manter os dados privados por conta e usuário e aprimorar a cache dos agregados por esfera conforme a medição. Comparar instância sem hibernação e keep-alive antes de qualquer alteração na hospedagem.
4. Limitar fisicamente a tabela visualmente oculta de Publicações, preservando sua leitura por tecnologia assistiva. Verificar layout, `scrollWidth` e os dois períodos do gráfico em 1280 e 1440 px. Conferir as telas do Rastreador nessas duas larguras, mantendo a rolagem de tabelas dentro de seus contêineres quando necessária.

### Bloco 3 — Controles

1. Centralizar os tokens no Rastreador. No desktop, usar 36 px para campos e botões, 40 px para a busca principal e seu botão, 28 px para chips, fonte de 14 px e chips de 12 px. Até 768 px inclusive, usar 40 px para controles comuns, 44 px para a busca principal e fonte de 16 px nos campos. Manter botões de ícone do cabeçalho a 44 px e o checkbox de 16 px com linha de rótulo clicável. Usar raio de 10 px e padding de 12 px, borda `#B6C2CF`, hover `#94A3B8`, placeholder `#7B8A99`, foco na cor primária com anel de 3 px e variantes no escuro.
2. Aplicar a escala a inputs, selects, textareas e botões, incluindo Acompanhar. Alinhar os controles da mesma linha e cobrir hover, foco visível, desabilitado e erro com mensagem associada. Igualar a borda e a altura de Órgão (CNPJ), usar teclado numérico nos CNPJs, manter máscara e calendário nas datas e dar ao botão Mostrar área de clique de pelo menos 28 px.
3. Consolidar a instância dos filtros de Editais e Contratos, com o mesmo estado no painel lateral e no sheet móvel, conforme o escopo complementar aprovado. Conferir teclado, responsividade e foco no iPhone. Capturar antes/depois de Editais, Contratos, Adicionar concorrente e Configurações → Perfil.

### Bloco 4 — Telas

1. Reproduzir a navegação que pula itens. Garantir que clique e teclado avancem exatamente um item na ordem da lista, em ambas as direções, preservando o retorno ao ponto da lista.
2. Na página do concorrente, usar nome ou apelido no título e CNPJ no subtítulo. Exibir a evolução mensal em colunas verticais com rótulos no formato `jan/26`. Manter o fornecedor fixo na aba Contratos, inclusive ao limpar os filtros. No drawer do concorrente, incluir os quatro KPIs, os cinco próximos vencimentos e o link à página própria, reaproveitando consultas sem multiplicar pedidos por linha.
3. Posicionar o toggle de ícones Cards/Tabela na linha do Ordenar. Na tabela de Editais, dar à coluna de acompanhamento cerca de 150 px mínimos e manter select e ícone lado a lado. No drawer de Editais, truncar em uma linha a descrição do item de maior valor e disponibilizar o texto completo no hover.
4. Nas notificações, usar ponto e título em negrito para não lidas, apresentar órgão · UF · valor na linha secundária e mostrar Ver como ação separada. Em Meus editais, renderizar as cinco colunas mesmo vazias, colocar a dica na primeira coluna e manter apenas o subtítulo do PageHeader. Usar o texto “Use 'Acompanhar' em um edital para trazê-lo para cá.”
5. Em Concorrentes, reservar a largura das colunas e mostrar traço ou skeleton em Valor vigente enquanto pendente. Exibir Documentação no grupo Licitação preservando a tela. Em Perfil, alinhar Razão social e Nome fantasia. Em Notificações de Configurações, usar cards com uma linha de descrição por grupo e retirar o título redundante do rodapé.

### Bloco 5 — Coleta e refinamentos

1. Comparar incremental sequencial e paralelismo limitado com as mesmas janelas. Medir tempo, registros, completude e respostas `429`. Respeitar `Retry-After`, checkpoints e publicações completas. Apresentar os resultados antes de alterar a frequência de 1x/dia.
2. Validar sugestões de fornecedores com base nas buscas de contratos da pessoa na conta ativa e os estados de vazio, erro e carregamento do modal.
3. Revisar contraste e foco no modo escuro, incluindo o link Limpar.

## Regras de negócio e isolamento

- Uma rodada concluída não se repete no catch-up. Usar os mecanismos existentes de lock e progresso para preservar a exclusão mútua e a consistência dos estados.
- Identificar conta a partir da sessão e do vínculo validado no backend. Separar agregados públicos por esfera e dados personalizados por conta e usuário. Preservar as regras de acesso do coletor e a autorização exclusiva de superadmin para alertas operacionais.
- Tratar alterações de nomes e posicionamento das telas como apresentação. Preservar favoritos, acompanhamentos, etapas e filtros em URLs existentes.

## Validações e critérios de aceite

- **Bloco 1** — rodada perdida retomada após bloqueio e após retorno do PC, sem execução duplicada. Timeout interrompe o subprocesso com liberação da trava. A falha aparece uma única vez e apenas para o superadmin. Evidência por log e teste dos dois perfis.
- **Bloco 2** — página do concorrente em menos de 3 s e Início com cache quente em menos de 2 s, com cenário e método registrados. Carregamento lento termina em dados ou estado de erro com nova tentativa. Testes nas larguras de 1280 e 1440 px passam sem overflow da página.
- **Bloco 3** — tamanhos, cores, foco e alinhamento seguem os tokens nas telas previstas. O filtro tem uma instância por tela, e focar campos no iPhone não causa zoom. Prints comparáveis nas quatro telas.
- **Bloco 4** — drawer avança um item por ação, concorrente tem nome, KPIs e gráfico vertical, fornecedor permanece fixo e a troca de visualização fica na linha de Ordenar. Notificações exibem órgão · UF · valor, Meus editais mostra as colunas vazias e nenhum grupo do menu fica vazio. Conferir também os ajustes menores de tabela, resumo, configuração e carregamento.
- **Bloco 5** — resultados do piloto registrados com tempo, completude e limites. Sugestões respeitam buscas salvas e conta ativa. Contraste e foco conferidos em tema escuro.
- Testes de backend em ambiente isolado para concorrência, interrupção, retomada e permissões. Testes de frontend e navegador para teclado, layout, scroll, estados de consulta e preferências. Medição autenticada, quando necessária, em uma sessão autorizada.

## Comandos sugeridos

```powershell
npm test
npm run typecheck
npm run build:tenders
npm --prefix apps/tenders/api test
npm --prefix apps/tenders/api run build
npm --prefix apps/tenders/api run test:collector-panel
```

Os testes adicionais de banco só devem ser ativados depois de verificar o destino de teste. Para implantação e rotas, usar os builds e testes de publicação já disponíveis no repositório quando o bloco afetar o frontend.

## Riscos e pontos de atenção

- A recuperação local ativa pode ocupar a trava por horas. Uma nova política de retomada deve respeitar o trabalho já publicado, limitar as novas tentativas e preservar apenas um gravador ativo.
- Toda interrupção deve identificar o subprocesso da Varredura correspondente, evitando terminar o coletor que está importando outro recorte. Uma finalização tardia deve preservar o estado de falha já publicado.
- Separar custo de inicialização do Render, materialização do acervo e consulta. Rever a hospedagem depois de medir o efeito sobre a primeira carga e os custos.
- Atualizar agregados junto à revisão do acervo quando necessário. Preservar leitura assistiva ao corrigir overflow.
- Execute migrations somente com confirmação explícita do usuário. O ambiente atual pode estar apontando para produção.

## Perguntas em aberto

Nenhuma decisão impede o início do Bloco 1. A eventual alteração de hospedagem será decidida após as medições do Bloco 2. A frequência da incremental será decidida após o piloto do Bloco 5.

## Observações para a skill implementar

Usar este plano como fonte principal. Começar pelo Bloco 1 quando autorizado. Entregar as evidências e o checklist e parar no fim de cada bloco para aprovação da próxima etapa.
