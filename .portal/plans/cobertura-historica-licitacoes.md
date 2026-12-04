# Plano de implementação — Cobertura histórica de editais e contratos municipais

## Origem

- Especificação e aprovação registradas na conversa do projeto em 04/12/2026. O usuário aprovou a opção 1 do plano preliminar.
- Classificação `frontend + backend + database`, com impacto na operação do Render Cron Job e no armazenamento do Cloudflare R2.
- Referência operacional anterior em [Coleta municipal](coleta-municipal.md). Este plano usa o cron do Render existente como destino do coletor.

## Resumo

Preservar e recuperar editais e contratos municipais, oferecer busca histórica confiável e automatizar a coleta no Render com os arquivos persistentes no R2. A rotina deve recuperar dias perdidos, processar alterações e priorizar a atualização diária enquanto a carga histórica avança em lotes. O alcance é nacional dentro da esfera municipal. Petrópolis é um caso de teste da cobertura.

## Escopo

### Dentro do escopo

- Preservar editais encerrados e sem prazo que a fonte disponibiliza, e tornar pesquisáveis os acervos municipais de editais e contratos.
- Conferir e reparar lacunas recentes, com progresso persistente por fonte, tipo de registro e janela de coleta.
- Consultar o histórico que cada fonte oficial disponibiliza, começando pelo PNCP e incorporando portais municipais e tribunais de contas conforme a cobertura que oferecem. Registrar as limitações de cada fonte e manter os períodos pendentes identificáveis.
- Reaproveitar os dados coletados para as telas de Editais, Contratos e Concorrentes, com filtros próprios de cada entidade e recorte municipal coerente também no painel, nas buscas salvas, no CNPJ e nos alertas.
- Validar a operação diária no Render atual, medir o custo e transferir o agendamento do PC após a validação.

### Fora do escopo

- Contratar VPS, adicionar um segundo ambiente de execução permanente ou reativar a coleta estadual e federal nesta fase. O acervo dessas esferas permanece preservado e os vínculos existentes continuam funcionando.
- Espelhar em massa os PDFs oficiais, refazer toda a busca textual ou concentrar editais e contratos em uma única tabela.
- Alterar o produto Finanças ou suas configurações e bases.

## Leitura de contexto

- Regras de trabalho em `AGENT.md`, `AGENTS.md` e `CLAUDE.md`.
- Planos anteriores em `.portal/plans/coleta-municipal.md` e `.plans/estabilizar-coleta-licitacoes-contratos-custo-armazenamento.md`.
- Operação publicada em `apps/tenders/api/README.md`, incluindo coleta municipal, orçamento de disco e comando de reparo.
- Fluxos existentes em `collector/`, `contractStore/`, `services/`, `routes/`, `db/schema.ts` e nas telas e filtros de `apps/tenders/web`.

## Linha de base

- A auditoria de editais encontrou zero registros de 2022 no catálogo PostgreSQL e nos objetos brutos do R2 inspecionados. Há documentos municipais oficiais do período. A rotina diária atual usa a varredura de oportunidades abertas, a pesquisa começa com o filtro de abertos, e a limpeza de editais pode remover registros encerrados ou sem prazo pela retenção de 12 meses.
- Contratos PNCP já têm coleta incremental, progresso distinto para publicação e atualização e um comando de reparo. O intervalo de 06 a 13/11/2026 apareceu sem confirmação de conclusão na auditoria. Reconferir o histórico de execuções antes de reparar, pois a rotina pode ter recuperado parte do intervalo desde a medição.
- Uma execução de contratos chegou a 2,68 GB de temporário. Na revisão medida, os conjuntos publicados de contratos, vigentes e fornecedor somavam cerca de 1,31 GB. O limite configurado para o temporário do Render é de 1,6 GB. Medir o ciclo completo com a revisão vigente antes e depois das mudanças.

## Impacto por área

### Frontend

- Na busca de editais, manter `Oportunidades abertas` como padrão e acrescentar `Histórico`. Preservar filtros na URL, links compartilhados e favoritos. Oferecer UF, município IBGE, órgão, número ou processo, ano, modalidade e situação conforme os campos disponíveis.
- Na busca de contratos, manter filtros de vigência, fornecedor e órgão e distinguir o ano de assinatura do ano de publicação quando exibidos. Em ambos os detalhes, exibir origem, datas disponíveis e documentos para download.
- Usar os componentes e hooks atuais. Incluir o modo de busca e os filtros efetivos nas chaves de consulta. Diferenciar lista vazia de falha de consulta e evitar que uma lacuna conhecida seja apresentada como ausência comprovada de registros na fonte.

### Backend

- Estender as rotas existentes de busca, detalhes, listas de domínio e agregações. Validar parâmetros em `routes/requestReaders.ts` e centralizar a semântica dos filtros nos serviços. Usar o catálogo de municípios do IBGE inclusive quando o município estiver sem oportunidades abertas.
- Continuar usando a base de contratos para buscas, painel, CNPJ, lembretes e concorrentes. Aplicar o mesmo recorte municipal em todas as agregações de novas consultas. A projeção `fornecedor` permanece disponível para os fluxos compatíveis. Comparar latência e totais antes de mudar o caminho municipal ou publicar uma projeção com recorte próprio.
- Reaproveitar a referência do documento público entre telas. Servir o link oficial quando disponível e usar o R2 para arquivos já armazenados ou para os casos de arquivamento previstos pelo produto. Resolver detalhes de fontes locais sem depender de um identificador PNCP.

### Banco de dados

- Manter os IDs públicos existentes, os vínculos de favoritos e o código PNCP oficial. Para registros de outras fontes, usar uma identidade interna estável com referência única por fonte e identificador nativo. Manter as referências múltiplas e separar a identidade interna do campo reservado ao identificador oficial do PNCP.
- Prever atualização aditiva do schema para origem e progresso de coleta. Planejar a compatibilidade em etapas, conferir o preenchimento dos registros existentes e validar unicidade, chaves e consultas antes de habilitar a leitura de múltiplas fontes. Manter as consultas novas no padrão Drizzle do projeto e rever índices com base no plano de execução e no volume real.
- Manter no PostgreSQL os metadados pesquisáveis de editais e o progresso operacional. Reaproveitar o acervo de contratos em Parquet e o armazenamento de documentos e brutos no R2 conforme o fluxo existente. Dimensionar os metadados históricos com o volume do piloto antes da expansão.
- A execução de migrations exige confirmação explícita do usuário e verificação do ambiente de destino.

### Infra e deploy

- Reutilizar `daily-jobs`, o Render Cron Job existente e o prefixo de produção no R2. Manter a cobertura municipal nas execuções agendadas, com Compras.gov.br e a carga nacional em pausa nesta fase.
- Usar disco temporário apenas para processamento e cache. Persistir os dados, o progresso e os objetos publicados nos serviços existentes. Controlar concorrência da publicação e sequenciar a transição entre PC e Render com um coletor ativo por vez.
- Medir duração, memória, pico de disco, bytes transferidos, armazenamento e operações do R2. Para a estimativa mensal em reais, consultar as tarifas, franquias e câmbio vigentes na data da medição. Registrar os cenários de rotina diária e de carga histórica com suas premissas.
- Documentar os períodos pendentes, o reparo, a ativação do cron e o procedimento para retomar a última revisão íntegra do acervo se uma publicação falhar.

## Arquivos provavelmente afetados

| Área | Arquivos e diretórios |
| --- | --- |
| Coleta e retomada | `apps/tenders/api/src/collector/runs.ts`, `repository.ts`, `contractRuns.ts`, `contractProgress.ts`, `dailyRoutine.ts` e clientes das fontes oficiais |
| Armazenamento | `apps/tenders/api/src/contractStore/writer.ts`, `manifest.ts`, `layout.ts`, `competitorQueries.ts` e `apps/tenders/api/src/objectStorage.ts` |
| API e dados | `apps/tenders/api/src/routes/`, `services/noticeSearch.ts`, `services/noticeDetail.ts`, `services/contractSearch.ts`, `services/domainLists.ts`, `services/competitors.ts`, `db/schema.ts` e novas migrations quando aplicáveis |
| Interface | `apps/tenders/web/src/screens/SearchScreen.tsx`, `ContractsScreen.tsx`, `NoticeScreen.tsx`, `ContractScreen.tsx`, `CompetitorsScreen.tsx`, `CnpjScreen.tsx`, `DashboardScreen.tsx` e utilitários de filtros |
| Operação | `apps/tenders/api/README.md` e configuração operacional do Render Cron Job |

## Estratégia de implementação

1. **Preservar o histórico e atualizar a busca.** Retirar da limpeza a exclusão de editais pela idade, com atenção aos vínculos existentes. Ajustar o catálogo municipal e os filtros de histórico. Compartilhar a regra de cobertura entre buscas, totais, painel, CNPJ, concorrentes e alertas. Confirmar a compatibilidade com links, favoritos, buscas salvas e alertas recentes.
2. **Recuperar dias perdidos.** Verificar as lacunas recentes de contratos e reaproveitar o reparo existente. Para editais, acrescentar coleta incremental de publicações e alterações, preservando registros que encerraram durante o intervalo. Manter revisão periódica de oportunidades abertas para capturar mudanças na fonte. Registrar o progresso por fonte, entidade, janela, tipo da consulta e recorte efetivamente consultado. Conferir páginas, totais quando disponíveis, duplicatas e falhas de gravação. Diferenciar resposta vazia válida de timeout, resposta parcial e página inconsistente. Retomar janelas incompletas mesmo quando houver janelas posteriores concluídas. Usar reprocessamento idempotente, sobreposição controlada e tentativas espaçadas onde necessário.
3. **Operar dentro do orçamento do Render.** Reaproveitar o escritor atual e reduzir o volume temporário simultâneo em geração, envio e leitura. Enviar partições concluídas a chaves de revisão e liberar o temporário tão logo deixe de ser necessário. Publicar o manifesto por último, após conferir os objetos referenciados. Confirmar os marcos de coleta depois da publicação e conservar a última revisão íntegra para os leitores. Tratar repetição e resíduos de tentativas interrompidas sem remover objetos de revisões ainda em uso. Aplicar o orçamento ao ciclo inteiro, inclusive aos lembretes. Priorizar coleta diária, reservar à carga histórica o orçamento restante e medir custo antes da troca definitiva do agendamento.
4. **Expandir as fontes e recuperar o histórico municipal.** Usar o PNCP como base nacional e incorporar fontes oficiais locais e de controle por lotes. Para cada fonte, registrar municípios e períodos alcançados, campos, regras de paginação e situação de cada janela. Manter contagens de itens retornados, aceitos, duplicados, rejeitados e pendentes. Usar identidade oficial quando fornecida e relacionar registros entre fontes quando houver evidência suficiente. Preservar os valores originais e a referência de origem em casos ambíguos. Validar com dois municípios atendidos por fontes diferentes e continuar a expansão com progresso visível por área e período.

## Regras de negócio

- Edital e contrato são entidades distintas e podem estar vinculados quando houver referência confiável. Concorrentes apresenta agregações dos contratos por fornecedor.
- Município e esfera correspondem ao órgão responsável na fonte. Usar o código do IBGE para normalizar municípios e guardar a referência original. Registrar separadamente os casos de município ou esfera ambíguos para revisão.
- Guardar datas de publicação, atualização, assinatura e vigência em seus campos próprios, de acordo com o tipo de registro. Um ano de referência do processo pode ser pesquisado como tal. Datas implausíveis e campos ausentes devem ser identificáveis para revisão com preservação do valor original.
- Documentos encerrados, cancelados, sem prazo ou relativos a contratação direta permanecem pesquisáveis no histórico com sua situação ou tipo. Oportunidades abertas continuam com a regra de elegibilidade atual, ajustada apenas onde a nova coleta corrige uma lacuna.
- Importações históricas e reparos preservam as referências e evitam emitir alertas em massa. Os alertas normais de publicações recentes e lembretes seguem as regras existentes.

## Multi-tenant e segurança

- O catálogo público é compartilhado. Favoritos, buscas salvas, alertas e relações de acompanhamento usam a conta autorizada da sessão e as regras de visibilidade atuais, com filtro explícito de `accountId` nas consultas de dados da conta.
- Manter as autorizações vigentes nos endpoints de busca, detalhe e download. Objetos privados permanecem protegidos por links assinados de curta duração, sem expor a chave do R2. Usar os domínios oficiais configurados ao buscar dados ou documentos pelo servidor.
- Preservar os limites entre Licitações e Finanças. Validar o ambiente antes de operações com banco, cron ou prefixo de produção.

## Validações necessárias

- Validar UF, código IBGE, enumerações, número do documento, ano, intervalos de datas, ordenação e paginação. Aceitar os identificadores e os links atuais durante a transição para múltiplas fontes.
- Conferir origem, identificador, campos de data, esfera, relação entre edital e contrato e endereço do documento na normalização de cada fonte. Conservar os registros ambíguos para revisão com sua proveniência.
- Validar contagem de páginas e itens quando a fonte divulgar totais. Conferir a conclusão da persistência antes de registrar sucesso. Medir o volume temporário mesmo em falha ou tentativa repetida.

## Testes necessários

### Frontend

- Busca padrão de abertas e modo histórico, edição e restauração de filtros pela URL, município sem resultado ativo e ano associado à data correta em cada tipo de registro.
- Acesso aos favoritos e links existentes, exibição de origem e documentos e estados de carregamento, falha e lista vazia.

### Backend

- Ingestão de edital encerrado ou sem prazo, alteração posterior, fonte sem retorno e lacuna anterior a uma janela concluída. Simular timeout, falha de página, publicação R2 interrompida e reexecução do mesmo intervalo.
- Compatibilidade de IDs e links, ingestão repetida da mesma fonte, vínculo entre duas fontes confirmadas e preservação de registros quando houver ambiguidade.
- Paridade de cobertura municipal e totais entre buscas, concorrentes, CNPJ, painel e alertas. Testar isolamento entre contas com favoritos, buscas salvas e alertas e conferir que a carga retroativa preserva as regras de notificação.
- Medir as consultas representativas antes e depois com a mesma base, incluindo pesquisa textual, busca exata e agregação por CNPJ. Reavaliar índices e projeções quando as medições mostrarem regressão relevante.

### Ponta a ponta e operação

- Encontrar o Pregão Eletrônico 208/2022 e o Contrato de Prestação de Serviços 25/2022 de Petrópolis, validar filtros e abrir os documentos a partir dos detalhes. Repetir com registros históricos de outro município atendido por outra fonte. [Edital oficial](https://web3.petropolis.rj.gov.br/e-gov/sad/licitacoes_contratos/licitacoes/view/2798), [contrato oficial](https://web3.petropolis.rj.gov.br/e-gov/sad/licitacoes_contratos/contratos/view/4689)
- Simular dias sem execução, operação com cache vazio, interrupção durante o processamento e retomada. Verificar progresso das consultas e disponibilidade da última publicação durante a falha. Medir dois ciclos do Render e confirmar o limite de 1,6 GB no temporário, inclusive na retomada.

## Comandos de validação sugeridos

```powershell
npm --prefix apps/tenders/api test
npm --prefix apps/tenders/api run build
npm run test --workspace apps/tenders/web
npm run typecheck
npm run build:tenders
```

Rodar `npm --prefix apps/tenders/api run test:tenders-db` somente com um banco de teste confirmado e preparado. O `daily-jobs` é um comando operacional que escreve no ambiente configurado. Usá-lo em teste com destinos isolados, e no Render durante a ativação autorizada. Antes de qualquer reparo em produção, conferir o intervalo pendente e o coletor em execução.

## Riscos e pontos de atenção

- **Cobertura variável.** Portais diferem na disponibilidade e no histórico publicado. Reportar períodos verificados, vazios, parciais, pendentes ou indisponíveis por fonte e recorte.
- **Identidade e vínculos.** Deduplicação incorreta pode ocultar processos legítimos ou quebrar favoritos. Preservar IDs públicos e exigir evidência suficiente para unir referências.
- **Limite e custo do cron.** A rotina pode exceder o disco quando geração, upload e leitura acumularem cópias. Confirmar o ciclo completo, a retomada e o custo medido antes da troca definitiva.
- **Consistência de publicação.** Falha entre upload, troca de manifesto e gravação do progresso pode produzir uma coleção incompleta. Validar a revisão publicada e a idempotência da retomada.
- **Crescimento do histórico.** A retenção amplia volume de metadados, objetos e consultas. Medir com o piloto e progredir em lotes limitados pelo orçamento observado.

## Perguntas em aberto

O escopo e a ordem estão aprovados. A duração diária, o custo mensal estimado e a capacidade de coleta histórica por execução serão apurados no piloto com o uso real do Render e do R2.

## Critérios de aceite

- Editais históricos e contratos municipais podem ser encontrados pelos filtros adequados mesmo quando o município está sem oportunidade aberta. Os casos oficiais de 2022 e o teste em outro município retornam o documento e sua origem.
- Dias omitidos e janelas parciais são detectados e recuperados. Reprocessar a mesma janela preserva IDs, vínculos e contagens. Uma falha mantém a última publicação íntegra disponível.
- A cobertura municipal é coerente nas telas e agregações. Favoritos, links e buscas salvas continuam funcionando e os dados por conta permanecem isolados.
- O Render roda o cron em dois ciclos validados com publicação no R2 e avanço das consultas. O ciclo completo e a retomada ficam dentro de 1,6 GB de temporário e têm duração, volume e estimativa mensal em reais registrados. O PC deixa de ser necessário para a execução diária após a troca validada.
- O histórico avança por fonte e recorte, com períodos disponíveis, verificados e pendentes identificáveis. Lacunas remanescentes ficam rastreáveis para novos lotes e fontes.

## Observações para a skill implementar

- Usar este plano como referência e seguir `AGENT.md`, `AGENTS.md` e `CLAUDE.md`. Implementar e validar por etapas. Preservar as fronteiras do módulo de Licitações e os formatos já usados pelos leitores.
- Atualizar a linha de base e o intervalo de reparo antes de agir sobre dados. Configurar testes com destinos isolados e obter confirmação explícita para executar migrations.
- A aprovação deste documento registra o planejamento. A etapa de implementação começa após a autorização prevista no fluxo do projeto.
