# Plano de implementação — Cobertura nacional de fontes de Licitações

## Origem

- Especificação aprovada na conversa em 05/12/2026.
- Continuidade do [plano de alimentação contínua](alimentacao-continua-licitacoes.md), do [plano de esferas](esferas-e-cobertura-licitacoes.md) e do [inventário de fontes](../../apps/tenders/api/README.md#inventário-de-fontes-complementares).
- Classificação `backend + database`. A implementação envolve conectores, controle de progresso e publicação no acervo. A operação reaproveita o PC na carga inicial, o cron existente no Render e o R2.

## Resumo

Ampliar a alimentação de editais e contratos municipais em nível nacional desde 2021, priorizando cidades pequenas e recortes com pouca cobertura do PNCP. Usar fontes públicas oficiais e tornar verificável o que foi integrado, o que retornou vazio e onde a cobertura segue incompleta. Os resultados alimentam as buscas, os detalhes e os downloads existentes.

## Escopo

### Dentro do escopo

- Manter o PNCP como origem nacional e expandir a coleta complementar a partir das fontes oficiais inventariadas nas 27 UFs. Classificar cada registro pela esfera do órgão responsável e pelo município de código IBGE. Tratar o DF segundo seu recorte distrital.
- Integrar exportações, APIs e bases estruturadas de Tribunais de Contas. Consultar portais e diários oficiais de forma direcionada para os recortes ainda descobertos.
- Processar editais e contratos em janelas independentes desde 2021 até o ano corrente. Preservar origem, atualização, vínculos entre documentos e anexos oficiais disponíveis.
- Registrar e consultar progresso por fonte, município ou órgão quando aplicável, período e tipo de registro. Ampliar o agendamento além da lista manual atual de 1.000 recortes.
- Corrigir o custo de importação em volume e validar a passagem da carga inicial local para a atualização recorrente.

### Fora do escopo

- Alterações no produto Finanças, reformulação visual e contratação de infraestrutura permanente adicional.
- Recarga integral do acervo confirmado e espelhamento indiscriminado de publicações e anexos.
- Ativação das coletas estadual e federal fora do processo de pilotos já previsto no plano de esferas.

## Leitura de contexto

- `AGENT.md`, `AGENTS.md` e `CLAUDE.md` da raiz. A inspeção não encontrou instruções específicas de agente na API ou no frontend de Licitações.
- `municipalSources.ts`, `municipalRuns.ts`, `municipalProgress.ts`, `municipalSchedule.ts`, `municipalRefresh.ts`, `localRecovery.ts`, `archive.ts` e `searchCoverage.ts`.
- O acervo atual integra PNCP, TCE-RJ, TCE-PE e o piloto do TCE-RS por órgão. No piloto de 05/12/2026, o primeiro lote de mil editais do TCE-PE levou cerca de sete minutos e ficou parcial. Usar essa execução como comparação para a gravação em lotes.
- O [TCE-PR](https://pit.tce.pr.gov.br/Dados/DadosConsulta/Consulta) oferece arquivos por município e ano de licitações, contratos e vínculos. O [SIM do TCE-CE](https://api-dados-abertos.tce.ce.gov.br/sim/) informa restrição a IPs no Brasil. Também entram na qualificação [SICOM do TCE-MG](https://www.tce.mg.gov.br/fale_tce/), [AUDESP do TCESP](https://transparencia.tce.sp.gov.br/conjunto-de-dados), [e-Sfinge do TCE-SC](https://servicos.tcesc.tc.br/farol/) e as demais origens do inventário.

## Impacto por área

### Frontend

Reaproveitar o serviço de cobertura da busca e os detalhes de Editais e Contratos. Os recortes e as fontes novas devem aparecer pelo contrato atual da API. Validar consulta por município e ano, situação de cobertura, link oficial e acesso ao original quando permitido.

### Backend

Registrar capacidades de cada fonte e usar adaptadores focados na leitura e normalização de seus próprios dados. Reaproveitar a gravação de editais, a publicação de contratos no R2, o arquivo de origem e o progresso dos coletores atuais. Gravar registros e referências em lotes, com operações idempotentes e seleção incremental baseada no cursor, na data, na versão do arquivo ou na janela oferecida pela fonte.

### Banco de dados

Usar `licitacoes.edital_fonte` para a identidade de origem dos editais e `licitacoes.coleta_execucao` como histórico operacional. Os contratos continuam no armazém publicado no R2. Dimensionar o progresso nacional com dados representativos. Se a consulta ao histórico ficar cara ou não sustentar o agendamento, propor estrutura aditiva indexada por fonte, janela e tipo de registro. O novo progresso precisa preservar as confirmações já gravadas.

**Migrations exigem autorização explícita.** O ambiente pode estar apontando para produção.

### Infra e deploy

Executar a carga inicial por lotes retomáveis no PC e levar a atualização contínua ao cron do Render. Reaproveitar as travas de gravação, o R2 e a prioridade do PNCP. Aplicar limites de tempo, disco, memória e frequência por fonte, com espera progressiva após falhas. Validar o acesso real de cada fonte a partir do ambiente de execução. Para restrições como a do TCE-CE, testar uma alternativa oficial compatível com a infraestrutura aprovada e registrar o impedimento quando necessário.

## Arquivos provavelmente afetados

- `apps/tenders/api/src/collector/municipalSources.ts` e os adaptadores em `apps/tenders/api/src/collector/`.
- `municipalRuns.ts`, `municipalSchedule.ts`, `municipalProgress.ts`, `municipalRefresh.ts` e `localRecovery.ts` no coletor.
- `apps/tenders/api/src/services/searchCoverage.ts`, testes de integração, `apps/tenders/api/README.md` e, se o volume exigir alterações aditivas, `apps/tenders/api/src/db/schema.ts`.

## Estratégia de implementação

1. Conferir os marcos existentes e qualificar as origens do inventário por UF, município, anos disponíveis, editais, contratos, anexos, método de extração, periodicidade e acessibilidade. Usar os arquivos municipais do TCE-PR para validar o fluxo inicial. Priorizar os lotes seguintes pelo ganho de cobertura para cidades pequenas e pela estabilidade da fonte.
2. Extrair a interface comum de leitura dos conectores existentes e adaptar o agendamento para selecionar lotes elegíveis dinamicamente. Em arquivos consolidados, aproveitar a leitura por lote para distribuir os registros por município, com a última versão confirmada como referência.
3. Otimizar a persistência antes de ampliar o volume. Comparar o piloto do TCE-PE com a leitura em blocos e as inserções e atualizações em lote. Validar custo, tamanho de transação, deduplicação, vínculos e reexecução segura.
4. Integrar as fontes complementares em sequência, validando cada origem com amostras pequenas e reais de municípios e anos. Acrescentar portais e diários apenas aos recortes onde a fonte estruturada tiver lacunas. Registrar indisponibilidade, atraso e restrições de acesso no próprio inventário.
5. Carregar os períodos ainda pendentes desde 2021 no PC. Confirmar cada recorte depois da persistência e da publicação aplicáveis. Registrar o marco de corte, transferir a atualização para o cron e validar dois ciclos com as métricas de tempo, disco, requisições e uso do R2.

## Regras de negócio identificadas

- A ingestão é compartilhada em nível nacional. O código IBGE e a classificação do órgão definem o recorte municipal.
- Editais e contratos mantêm identidades próprias. Vincular registros e conciliar duplicatas quando o identificador PNCP ou a referência oficial do órgão e do processo oferecer evidência suficiente. Preservar casos ambíguos para verificação.
- Reusar referências de documentos e a cópia no R2 quando já arquivada. Indicar na busca e no detalhe se a fonte oferece o documento integral, um extrato ou a página de consulta.
- Publicar a cobertura conhecida por fonte, município, ano e tipo. Vazio confirmado exige leitura completa do recorte e total coerente. Registrar falha, indisponibilidade e cobertura parcial como estados próprios.
- A carga local e os ciclos recorrentes mantêm progresso independente, reaproveitam lotes conclusivos e preservam a última revisão válida do acervo durante interrupções.

## Regras multi-tenant e segurança

- A base pública continua compartilhada. A API aplica as permissões atuais de acesso ao produto. Favoritos, alertas e buscas salvas continuam isolados pela conta autorizada.
- Validar fontes, domínios, tipos de arquivo e redirecionamentos. Escrever no R2 com as regras atuais de tratamento de dados do coletor e reutilizar o fluxo de links existente.
- Manter os serviços de relatórios e PDFs de Finanças no produto de origem. A integração usa as rotas de consulta e documentos de Licitações.

## Validações necessárias

- Conferir município, órgão, esfera, período, identidade do registro, formato e integridade da fonte.
- Conferir paginação, limite anunciado, consistência do total, cursor de atualização e qualidade dos anexos. Descrever separadamente as janelas disponíveis para editais e contratos de cada origem.
- Medir gravações, leituras, solicitações e bytes no R2, duração, disco, retomada e ganhos de cobertura. Manter a confirmação dependente da publicação válida do acervo.

## Testes necessários

### Frontend

- Validar a busca por município e ano, os estados de cobertura e a abertura dos links nos detalhes e nas telas de resultados vazios.

### Backend

- Testar o contrato dos adaptadores, dados vazios válidos, paginação inconsistente, anexos inválidos, falha de rede ou publicação, idempotência e atualização de registros existentes.
- Cobrir a equivalência da gravação em lotes, o isolamento por recorte, o vínculo entre edital e contrato e a continuidade das outras fontes quando uma ficar indisponível.

### E2E

- Carregar uma amostra de municípios pequenos de cada região, com períodos representativos de 2021 ao ano corrente. Validar editais e contratos de forma independente, com consulta pela API e acesso a documentos oficiais onde disponíveis.
- Simular interrupção da carga, retomada e dois ciclos do cron em ambiente isolado. Comparar a revisão publicada, as contagens e o custo de processamento.

## Comandos de validação sugeridos

```powershell
npm --prefix apps/tenders/api test
npm --prefix apps/tenders/api run build
npm --prefix apps/tenders/web test
npm --prefix apps/tenders/web run typecheck
npm test
npm run build:tenders
```

Executar `test:tenders-db` com PostgreSQL e armazenamento isolados da produção.

## Riscos e pontos de atenção

- Municípios e órgãos publicam com frequências, formatos e profundidades históricas diferentes. Medir disponibilidade por recorte e apresentar a evidência na busca.
- Arquivos grandes, paginação instável e restrições de acesso podem alongar a importação. Preferir formatos estruturados, leitura por lotes e retomada com limites por fonte.
- Referências ambíguas podem gerar duplicatas ou vincular documentos de órgãos diferentes. Exigir uma identidade verificável para conciliar registros.
- A escala nacional deve ser aferida pelo progresso do agendamento, pelo tempo de busca e pelo consumo do Render e do R2 durante os pilotos.

## Perguntas em aberto

Nenhuma decisão de escopo em aberto. A qualificação técnica deve documentar as fontes utilizáveis, o período que cada uma entrega, os anexos verificáveis e as alternativas oficiais para restrições de acesso.

## Critérios de aceite do plano

- O inventário cobre as 27 UFs e registra, para cada fonte e tipo de documento, os recortes integrados e os que ainda têm lacunas verificáveis.
- Fontes integradas recuperam editais e contratos desde 2021 nos anos disponíveis, com amostras comprovadas de cidades pequenas, registros pesquisáveis e documentos oficiais acessíveis onde publicados.
- A reexecução de um lote preserva os vínculos e as contagens quando a origem estiver igual. Uma mudança da origem atualiza o acervo sem duplicar registros ou referências verificadas.
- O controle nacional distribui lotes além da lista atual de 1.000 recortes, permite retomada e mantém o PNCP em prioridade dentro do orçamento do cron.
- A passagem do PC para o Render preserva os marcos concluídos. Dois ciclos verificados confirmam a atualização e medem o impacto no cron e no R2.

## Observações para a skill implementar

- Usar este plano e os planos anteriores como referência. Conferir o estado da branch e as regras do projeto antes de editar.
- Manter adaptadores pequenos, compartilhar as rotinas de publicação e validar as mudanças com armazenamento e banco isolados.
- Obter autorização específica para migrations, carga real, alteração de configuração do Render e publicação.
