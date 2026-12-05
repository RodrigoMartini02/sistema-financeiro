# Plano de implementação — Esferas e cobertura de Licitações

## Origem

- Especificação aprovada na conversa em 05/12/2026, com referência ao [plano de cobertura histórica](cobertura-historica-licitacoes.md).
- Data do planejamento: 05/12/2026.
- Classificação: `frontend + backend + database`, com validação operacional no Render e no Cloudflare R2.

## Resumo

Completar no PC os reparos e a recuperação histórica que o acervo oficial permite, reaproveitando os dados já publicados. Transferir a coleta diária para o cron existente no Render a partir do progresso confirmado no PostgreSQL e no R2. Na interface de Licitações, oferecer uma esfera ativa por vez, com Municipal como padrão de cada novo login. Preparar a expansão estadual e federal com pilotos separados e prioridade para a coleta municipal.

## Escopo

### Dentro do escopo

- Preparar um comando ou roteiro local retomável para reparar janelas registradas como pendentes e importar, em lotes, dados e documentos oficiais faltantes desde 2021 até o ano corrente.
- Reaproveitar o acervo existente, o PostgreSQL de Licitações, o R2 e o cron atual do Render. O PC pode permanecer ligado até a conclusão dos lotes disponíveis. É possível retomar a execução após interrupções.
- Fazer o cron assumir a atualização incremental pelos marcos confirmados e pelo registro de pendências de cada consulta. Proteger a consistência entre gravação, publicação e progresso.
- Aplicar seleção exclusiva de esfera a Editais, Contratos, Concorrentes e Painel. Expandir a coleta em pilotos estadual e federal separados, com orçamento e progresso por recorte.

### Fora do escopo

- Recarga integral do histórico PNCP já confirmado, espelhamento indiscriminado de PDFs e coleta contínua por varredura de todos os portais municipais.
- Nova VPS, segundo serviço permanente, reescrita do armazém de contratos ou mudanças no produto Finanças.
- Persistência da escolha de esfera entre logins e alteração dos critérios de alertas salvos por efeito da navegação.

## Leitura de contexto

- `AGENT.md`, `AGENTS.md` e `CLAUDE.md` da raiz. A inspeção não encontrou instruções adicionais nos diretórios relevantes de frontend e backend.
- [Cobertura histórica](cobertura-historica-licitacoes.md), [retomada municipal](retomada-coleta-municipal.md), [limites de coleta PNCP](limites-coleta-pncp.md) e [operação do coletor](../../apps/tenders/api/README.md).
- Rotas de busca e painel, filtros do frontend, chaves do React Query, armazém de contratos e fluxo existente de importação municipal por fonte, código IBGE e ano.

## Linha de base

- A carga inicial rodou localmente e o cron do Render já leu o acervo existente no R2. Em 05/12/2026, uma leitura da tabela de execuções confirmou 20 de 26 consultas municipais de editais para 04/12. As duas consultas de contratos, publicação e atualização, ainda estavam sem confirmação para a data. Recalcular as pendências antes de executar o reparo.
- O ajuste de limites de coleta municipal está no commit local `fa913f14`. Na última verificação feita durante o planejamento, `989bf8d1` era a versão ativa do cron. Confirmar o commit em execução antes da passagem.
- Editais e Contratos já têm um parâmetro de esfera nas buscas. Painel e Concorrentes precisam propagar a seleção por requisição e pela chave de cache. A configuração atual do processo distingue cobertura `municipal` e `national`.

## Impacto por área

### Frontend

- Reaproveitar o seletor de esfera, com seleção exclusiva entre Municipal, Estadual e Federal. Inicializar a sessão autenticada em Municipal e compartilhar a escolha entre Editais, Contratos, Concorrentes e Painel.
- Ao trocar a esfera, preservar os filtros compatíveis, reiniciar a paginação, atualizar os indicadores e trocar a chave das consultas dependentes da seleção. Durante a transição, associar carregamento, erro e resultados à esfera ativa.
- Links com uma esfera válida respeitam o recorte explícito. Links legados com múltiplas esferas usam Municipal e mantêm os demais filtros. Favoritos, detalhes e alertas preservam seus vínculos e critérios próprios.
- Distinguir lista vazia, indisponibilidade da consulta e cobertura ainda incompleta quando houver informações de progresso para o recorte.

### Backend

- Propagar uma esfera validada às consultas interativas de Editais, Contratos, Concorrentes e Painel. Aplicar o filtro antes da paginação, dos totais e das agregações. Separar a disponibilidade do acervo para leitura da configuração do coletor. Verificar consumidores existentes de cada rota antes de alterar o contrato e preservar a compatibilidade dos fluxos que têm critérios próprios.
- Reaproveitar os reparos `notices-repair` e `contracts-repair`, o fluxo `municipal-history` e os serviços de publicação. Gerar lotes pelo progresso, pulando as janelas confirmadas, com registro de resultados, tentativas e pendências.
- Auditar o histórico com amostra de municípios de diferentes UFs, ano a ano desde 2021. Usar a amostra para verificar campos e duplicatas. Depois, ampliar os lotes para os períodos e municípios que cada fonte aprovada cobre.
- Priorizar importações em lote para recuperar histórico e API incremental para atualizações. Reaproveitar os conectores de Petrópolis e TCE-RJ. Avaliar outras bases estruturadas, como TCE-PE e TCE-PR, pela disponibilidade de anos, registros úteis e documentos. Ler portais municipais e diários de forma direcionada quando restarem lacunas. Usar OCR apenas para documentos sem texto pesquisável que forem necessários à recuperação.

### Banco de dados

- Reaproveitar `licitacoes.coleta_execucao` e os mecanismos atuais de progresso e publicação. Registrar origem, esfera, município quando aplicável, tipo de consulta, intervalo e estado da janela. Reconhecer resultados completos vazios, parciais e indisponíveis de forma distinta.
- Reaproveitar `licitacoes.edital_fonte` para vincular referências de editais. Avaliar no primeiro conector a representação de referências múltiplas de contratos no armazém existente. Qualquer alteração de schema necessária deve ser aditiva, com compatibilidade dos leitores e das revisões existentes.
- A seleção por sessão dispensa persistência no banco. Para os filtros de leitura, verificar os índices de editais e medir a leitura do Parquet antes de propor índices ou alterações de particionamento.

**Atenção:** migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

- Antes de processar dados reais, identificar o ambiente, o prefixo do R2 e eventuais execuções ativas. Coordenar o PC e o cron para manter um único coletor gravando no mesmo acervo.
- No PC, processar lotes por janela com limites de disco e rede, intervalos para falhas temporárias e retomada após interrupção. Preservar o último manifesto íntegro no R2 e confirmar progresso após as gravações e publicações aplicáveis. Registrar períodos indisponíveis com motivo e condição de nova tentativa.
- Na transferência, registrar os últimos marcos confirmados por fonte, esfera e tipo de consulta, além das lacunas conhecidas. O cron retoma pelos registros persistidos, incluindo a sobreposição curta já prevista para atualizações tardias. Reaproveitar a instância existente do Render e o mesmo R2.
- Validar dois ciclos municipais no Render, incluindo leitura com cache vazio e retomada. Medir duração, disco temporário, memória e operações do R2. Em seguida, executar pilotos estadual e federal em separado, primeiro para publicações e alterações recentes. Medir o impacto de cada piloto antes de ampliar a carga histórica dessas esferas.

## Arquivos provavelmente afetados

- Frontend em `apps/tenders/web/src/layout/TendersShell.tsx`, `components/SearchFiltersPanel.tsx`, `screens/{SearchScreen,ContractsScreen,CompetitorsScreen,DashboardScreen}.tsx`, `hooks/` e `services/queryKeys.ts`.
- API em `apps/tenders/api/src/config/coverage.ts`, `routes/`, `services/` e `contractStore/`.
- Coletor em `apps/tenders/api/src/collector/{cli,dailyRoutine,dailyRoutineSteps,runs,contractRuns,contractProgress,municipalSources,municipalRuns}.ts` e documentação em `apps/tenders/api/README.md`.
- Schema em `apps/tenders/api/src/db/schema.ts` somente se o piloto confirmar a necessidade de dados adicionais para origem ou progresso.

## Estratégia de implementação

1. Verificar a versão do coletor, o progresso persistido e a última revisão íntegra do acervo. Converter pendências verificadas em lotes, começando por 04/12. Validar a compatibilidade com a correção de limites antes de usar o comando com dados reais.
2. Preparar a execução local retomável. Dispensar a leitura das janelas confirmadas, registrar a conclusão após a persistência e fornecer um resumo por fonte, esfera, ano e tipo. Na retomada, ler apenas o progresso necessário para recompor a fila.
3. Auditar as fontes e recuperar dados faltantes. Começar por bases estruturadas com cobertura de vários municípios, expandir os lotes disponíveis e usar as fontes restantes para lacunas específicas. Entregar uma relação das janelas concluídas, vazias confirmadas e indisponíveis.
4. Implementar o filtro exclusivo no frontend e nas rotas interativas. Conferir a propagação para as quatro telas e medir a primeira abertura. Esta entrega pode ser validada com dados isolados enquanto se prepara a operação local.
5. Concluir a rodada local prevista e registrar os marcos. Encerrar o coletor local, verificar a versão e o agendamento do Render e validar a passagem em dois ciclos municipais mediante a autorização de produção aplicável.
6. Pilotar estadual e federal separadamente. Monitorar o avanço municipal, os registros novos, o tempo de execução e o custo incremental estimado em reais. Ampliar o histórico das demais esferas de acordo com a cobertura comprovada e as medições de cada piloto.

## Regras de negócio identificadas

- Exatamente uma esfera ativa por vez na navegação. Uma nova seleção substitui imediatamente a anterior, e o novo login começa em Municipal. A escolha consulta o acervo disponível.
- Edital e contrato são entidades distintas. Vincular ambos quando houver referência confiável ao processo. Concorrentes agrega os contratos da esfera consultada por fornecedor.
- Preservar identificadores públicos e referências por fonte. Conciliar pelo identificador PNCP quando disponível ou pela identidade oficial do órgão e do documento quando suficiente. Manter correspondências ambíguas disponíveis para revisão.
- Preservar datas de publicação, atualização, assinatura e vigência conforme a entidade. Identificar extratos como extratos e usar o link oficial ou a mesma cópia no R2 quando arquivada.
- A rodada local termina ao processar todos os lotes disponíveis das fontes incluídas, com as exceções rastreáveis. Uma janela só conta como coberta após confirmação. A coleta incremental retoma do progresso real de cada consulta.

## Regras multi-tenant e segurança

- O acervo público de Licitações é compartilhado. Favoritos, buscas salvas, acompanhamento e alertas mantêm o filtro explícito por conta derivada da sessão autorizada.
- Usar as permissões vigentes para busca, detalhe e download. Validar as origens públicas configuradas ao buscar documentos e conservar o modelo atual de links assinados quando aplicável.
- Manter a fronteira entre Licitações e Finanças. Reutilizar as rotas de documentos existentes. Ampliação de relatórios ou geração de PDFs fica fora do escopo.

## Validações necessárias

- Validar esfera única e códigos reconhecidos nas consultas interativas. Rejeitar múltiplos valores nessas chamadas e verificar a compatibilidade de links e consumidores legados.
- Validar município IBGE, órgão, ano, identidade de origem, janelas, integridade de lotes, classificação como extrato ou documento e coerência entre contagens e páginas.
- Verificar o manifesto do R2 e seus objetos antes de confirmar progresso. Distinguir resposta vazia válida de timeout, erro, paginação parcial e indisponibilidade histórica da fonte.

## Testes necessários

### Frontend

- Entrada em Municipal, troca exclusiva nas quatro telas, recarga na mesma sessão e retorno ao padrão após novo login.
- Troca rápida de esfera com requisição anterior pendente, cache separado, reinício de página, links legados e preservação de favoritos e buscas salvas.

### Backend

- Filtro único aplicado às listas, contagens e agregações de cada esfera, entradas inválidas, isolamento por conta em dados privados e compatibilidade de detalhes.
- Reparo de janelas pendentes, importação de origem complementar, idempotência, colisões de identificação e reaproveitamento de documentos.
- Interrupção e retomada, erro de fonte, publicação R2 incompleta e continuação pelos mesmos marcos entre execução local e cron.

### E2E

- Navegar entre as quatro telas alternando a esfera ativa e confirmar que os dados e totais correspondem ao recorte.
- Simular uma rodada local seguida do primeiro ciclo agendado em ambiente isolado. Em produção, após autorização, validar dois ciclos municipais e medir os pilotos das outras esferas.

## Comandos de validação sugeridos

```powershell
npm --prefix apps/tenders/web test
npm --prefix apps/tenders/web run typecheck
npm run build:tenders
npm --prefix apps/tenders/api test
npm --prefix apps/tenders/api run build
```

Executar o script `test:tenders-db` somente após verificar que banco e armazenamento estão isolados dos destinos de produção.

## Riscos e pontos de atenção

- **Leitura no R2.** Filtrar por esfera pode reduzir o resultado sem reduzir o volume lido dos arquivos Parquet. Medir tempo e bytes na primeira abertura, com cache frio.
- **Cobertura incompleta.** Portais e tribunais têm anos, campos e documentos diferentes. Expor as lacunas constatadas e rotular corretamente extratos.
- **Identidade.** Números de processos podem coincidir entre órgãos. Testar a conciliação com exemplos reais de múltiplas fontes antes de ampliar o lote.
- **Passagem e custo.** Troca com dois coletores gravando ou avanço de marco antes da publicação pode comprometer a revisão. Verificar trava, retomada, disco e duração antes de expandir as esferas.

## Perguntas em aberto

Nenhuma decisão de escopo está pendente. Cobertura efetiva por fonte, tempo da rodada, impacto no R2 e custo mensal dos pilotos são resultados a medir.

## Critérios de aceite do plano

- Cada novo login começa em Municipal. Ativar Estadual ou Federal desativa a esfera anterior. Editais, Contratos, Concorrentes e Painel exibem listas e totais consistentes com a esfera selecionada.
- O comando local processa as janelas pendentes e os lotes históricos disponíveis desde 2021 para as fontes incluídas. Reexecução preserva o acervo confirmado, a última revisão íntegra e os vínculos existentes.
- A cobertura pode ser conferida por ano, fonte, esfera e município quando aplicável. O produto distingue fontes pendentes de resultados vazios em períodos confirmados. Editais e contratos possuem origem e acesso aos documentos quando disponibilizados pela fonte.
- O cron retoma a partir da última rodada local, fecha dois ciclos municipais validados e mantém o acervo acessível pelo R2. Os pilotos estaduais e federais têm avanço e custo mensuráveis, com prioridade preservada para o municipal.

## Observações para a skill implementar

- Usar este plano como fonte principal de escopo, mantendo o fluxo `/implementar` e `/finalizar`.
- Validar código e retomada com destinos isolados. Alterações de ambiente, migrations e ações de produção seguem as autorizações próprias do projeto.
- Antes de operar em produção, conferir o estado real da coleta em curso, as janelas ainda pendentes e o commit ativo. Manter o trabalho de tela utilizável independentemente da disponibilidade de novas fontes.
