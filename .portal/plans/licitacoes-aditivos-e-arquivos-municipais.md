# Plano de implementação — Aditivos e arquivos municipais em Concorrentes

## Origem

- Especificação aprovada em conversa em 10/12/2026. O usuário pediu dados municipais, números oficiais e arquivos disponíveis pelo próprio FinGerence.
- Contexto relacionado em `.plans/contratos-de-concorrentes-e-historico.md` e `.plans/licitacoes-anexos-oficiais-ce-pr-rj.md`.
- Checkout de referência `4a9e4574`.
- Classificação `fullstack`, com alterações na interface, API, coletor e armazenamento R2.

## Resumo

Apresentar os aditivos de valor dos concorrentes municipais e completar o histórico de contratos com os termos e os arquivos oficiais. O botão Baixar do modal existente entregará a cópia armazenada no R2. A carga inicial, o histórico e a rotina recorrente compartilharão as regras de ingestão e vinculação.

## Escopo

### Dentro do escopo

- Começar pelos quatro CNPJs acompanhados de Bauhaus/Tecnológica, Conexão/GOVTI, Diretriz e IPM. O levantamento inicial identificou 562 contratos do acervo na esfera municipal. Esse total é referência de partida para conciliação.
- Incluir contratos municipais vigentes e encerrados, termos de valor e de prazo, apostilamentos e outros atos vinculados que estiverem documentados. Preservar os identificadores já usados em navegação, favoritos e acompanhamento.
- Adicionar a coluna **Aditivos de valor** em Concorrentes. Completar os cards do histórico e servir os arquivos originais pelo modal **Anexos**.
- Usar a ingestão municipal existente para incorporar contratos encontrados fora do acervo quando a identidade do registro estiver confirmada.

### Fora do escopo

- Ampliação para contratações estaduais, federais e distritais.
- Redesenho das grades ou das telas de Contratos e Editais.
- Publicação em produção e execução da carga de produção, que seguem aprovação própria.

## Leitura de contexto

- `AGENT.md` e `CLAUDE.md`, com regras de autorização, armazenamento, isolamento por conta e validações.
- `.plans/contratos-de-concorrentes-e-historico.md`, `.plans/tasks/contratos-de-concorrentes-e-historico.md` e `.plans/licitacoes-anexos-oficiais-ce-pr-rj.md`.
- `CompetitorsScreen.tsx`, `ContractDetailView.tsx`, `ContractAttachmentsDialog.tsx`, `TenderDocumentList.tsx` e `contractHistory.ts` no frontend de Licitações.
- `services/competitors.ts`, `contractStore/competitorQueries.ts`, `services/contractDetail.ts`, `services/contractDocuments.ts`, `services/officialDocuments.ts`, `routes/contracts.ts`, `collector/municipalRuns.ts`, `collector/contractMapping.ts` e `objectStorage.ts` na API de Licitações.

## Impacto por área

### Frontend

- Reusar a tabela de Concorrentes, a consulta de indicadores e sua ordenação. Mostrar a quantidade de aditivos financeiros confirmados e indicar quando a cobertura do levantamento for parcial.
- Reusar o detalhe e o modal de Anexos. Exibir número oficial, tipo, datas, vigência e campos financeiros disponíveis. Distinguir carregamento, ausência de arquivo, documento disponível e falha de consulta. Manter retorno de foco e navegação à empresa e à página de origem.
- Manter a consulta de arquivos sob demanda ao abrir Anexos. Incluir a conta e a esfera nas chaves de consulta quando determinarem o recorte.

### Backend

- Ampliar o detalhe e o resumo já consumidos pela interface. Responder os indicadores em lote a partir do catálogo publicado, incluindo seu estado de cobertura. Incorporar a revisão do novo catálogo na invalidação do cache.
- Reusar as rotas autenticadas de arquivos do contrato, do termo e do edital vinculado. Resolver o identificador do documento no servidor para o registro correto, depois oferecer o download da cópia armazenada no R2.
- Manter compatibilidade com os sequenciais existentes do PNCP. Definir identificadores estáveis para os termos de outras fontes e garantir que os documentos apontem para eles.

### Banco de dados

- O piloto usa o catálogo de Licitações no R2 para os termos, referências de origem, arquivos e indicadores. As consultas atuais ao PostgreSQL continuam responsáveis pela seleção dos concorrentes da pessoa e da conta autorizadas.
- A execução de migrations exige confirmação explícita do usuário, pois o ambiente atual pode apontar para produção.

### Infraestrutura e deploy

- Reusar o R2 privado de Licitações. Armazenar o binário e os metadados de download sob prefixo próprio. Publicar o catálogo complementar versionado depois de confirmar que os objetos referenciados existem. A API usa a última versão válida durante uma substituição.
- Executar chamadas às fontes em lotes limitados e com retomada. Usar o fluxo de publicação do coletor com coordenação de escritor único para as revisões publicadas. Registrar volume, falhas recuperáveis e pendências por fonte.
- Validar em ambiente isolado antes de autorizar publicação ou carga em produção.

## Arquivos provavelmente afetados

- `apps/tenders/web/src/screens/CompetitorsScreen.tsx`
- `apps/tenders/web/src/components/ContractDetailView.tsx`, `ContractAttachmentsDialog.tsx` e `TenderDocumentList.tsx`
- `apps/tenders/web/src/services/contractsService.ts`, `queryKeys.ts` e `apps/tenders/web/src/utils/contractHistory.ts`
- `apps/tenders/api/src/services/competitors.ts`, `contractDetail.ts`, `contractDocuments.ts` e `officialDocuments.ts`
- `apps/tenders/api/src/routes/contracts.ts`, `contractStore/` e `objectStorage.ts`
- `apps/tenders/api/src/collector/municipalRuns.ts`, `municipalSources.ts`, `contractMapping.ts` e os conectores das fontes habilitadas

## Estratégia de implementação

1. Preparar um lote pequeno com um caso verificado de cada empresa. Conferir esfera, CNPJ, órgão, instrumento, exercício e número oficial. Dar prioridade ao identificador da fonte quando ele estiver disponível. Para registros sem identificador comum, exigir correspondência única e manter a evidência do cruzamento.
2. Normalizar os termos e anexos com identidade estável. Quando mais de uma fonte documentar o mesmo ato, vincular as evidências a um único termo. Manter termos distintos que reutilizam a mesma numeração. Guardar origem, datas, tipo, valores publicados e unidade da variação.
3. Baixar e validar os originais usando os limites e validadores da API. Armazenar no R2 com chave estável e verificação por hash. Vincular o objeto ao registro somente após gravação válida. Permitir retentativas sem duplicar a referência. Conservar a versão publicada anterior até a nova revisão estar pronta.
4. Reaproveitar as rotas de arquivos e o modal da interface. Para um documento arquivado, resolver o vínculo e emitir o download da cópia com o nome original e acesso de curta duração. Exibir os demais estados de disponibilidade conforme a evidência da fonte. O endereço do portal é referência de procedência.
5. Atualizar o histórico e a coluna **Aditivos de valor**. Usar o mesmo recorte municipal da listagem. Calcular o indicador em lote e incluir a cobertura. Carregar os arquivos somente quando o usuário abrir Anexos.
6. Validar o lote piloto e repetir sua importação. Ligar a mesma ingestão à carga histórica e à coleta recorrente depois de conferir identidade, arquivos, valores, métricas operacionais e desempenho.

## Regras de negócio identificadas

- A esfera é a do órgão contratante. Registros obtidos de Tribunais de Contas entram quando a contratação é municipal.
- A coluna conta aditivos com efeito financeiro verificável. Prorrogações, apostilamentos, rescisões e demais atos permanecem disponíveis no histórico conforme seus vínculos e classificações.
- Valor global, valor de um período e variação financeira são grandezas diferentes. Preservar o sinal e a unidade da variação, incluindo mensal ou global. Deixar em branco o valor que a fonte não confirmar.
- Um ato publicado em duas fontes conta uma vez. Registros sem correspondência única ficam pendentes de conferência.
- Um documento aparece com a ação **Baixar** quando o arquivo correspondente está disponível no armazenamento do FinGerence.

## Regras multi-tenant e segurança

- Derivar pessoa e conta da autenticação de Licitações. Buscar e agregar apenas os CNPJs acompanhados naquela conta e manter as permissões atuais de acesso ao produto.
- Validar o vínculo entre chave do contrato, termo e documento antes do download. Resolver as chaves no servidor e autorizar a leitura do objeto somente após essa validação.
- Na coleta, aceitar origens oficiais previstas pelos conectores. Validar domínio, protocolo, redirecionamentos, tamanho e conteúdo recebido. Manter as regras atuais de exposição de dados pessoais.
- Usar valores decimais na normalização e manter os campos de proveniência disponíveis para auditoria.

## Validações necessárias

- Conferir a redução global da Bauhaus em Imperatriz, o acréscimo da Conexão em São João de Pirabas, a redução mensal da Diretriz em Três Corações e o vínculo de um termo da IPM no LicitaCon.
- Conferir contratos homônimos, numeração repetida, fontes parciais, arquivos com conteúdo inválido e variação ausente.
- Comparar os totais da coluna com os termos financeiros exibidos no histórico dentro do mesmo recorte. Verificar troca de usuário, conta, concorrente e esfera.
- Repetir o lote piloto e comparar chaves, contagens e arquivos. Desabilitar a fonte em teste e baixar a cópia arquivada pelo FinGerence.

## Testes necessários

### Frontend

- Contagem confirmada, cobertura parcial e zero confirmado na tabela. Navegação e abertura do modal de Anexos com o documento vinculado ao termo selecionado.

### Backend

- Correspondência exata, colisão de numeração, dados financeiros com escalas diferentes e deduplicação entre fontes. Interrupção e retomada durante upload, download sem a fonte, validação de acesso e isolamento de conta.

### E2E

- Abrir Concorrentes, navegar para os contratos do fornecedor, conferir números e valores no histórico e baixar o arquivo. Comparar o tempo de carregamento da tela antes e depois com o cache aquecido.

## Comandos de validação sugeridos

```powershell
npm.cmd --workspace @fingerence/tenders-web run typecheck
npm.cmd --workspace @fingerence/tenders-web test
npm.cmd run build:tenders
npm.cmd --prefix apps/tenders/api run build
npm.cmd --prefix apps/tenders/api test
```

## Riscos e pontos de atenção

- Valores diferentes em duas fontes, documentos atribuídos ao termo errado e duplicatas que elevam a contagem. Exigir vínculo verificável e registrar a evidência usada.
- Falha intermitente ou HTML no endereço de um PDF. Validar o conteúdo antes de publicar a referência e incluir a ocorrência no resultado do lote.
- Disco temporário, volume de arquivos e demora em fontes externas. Limitar o trabalho por lote e evitar consultas às fontes no caminho de abertura da grade.

## Perguntas em aberto

Nenhuma decisão de escopo pendente. A cobertura e o volume real de arquivos por fonte serão medidos no piloto.

## Critérios de aceite do plano

- Concorrentes mostra a contagem de aditivos financeiros confirmados e a cobertura do recorte municipal.
- O histórico mostra os números oficiais e os valores em seus campos próprios, com arquivo baixável no contrato ou termo correto.
- É possível baixar pelo FinGerence a cópia arquivada mesmo com a fonte indisponível.
- Rodar a importação duas vezes preserva a identidade e as contagens. A carga histórica e a coleta recorrente usam as mesmas regras de vinculação.
- O piloto das quatro empresas preserva o isolamento por conta e o tempo de abertura da tela permanece dentro da meta de desempenho do Rastreador.

## Observações para a skill implementar

- Reaproveitar o histórico, a tabela, os conectores e as rotas da versão de referência. Conferir consumidores compartilhados antes de alterar contratos de API.
- Validar primeiro com os arquivos e atos já verificados. Usar os dados de 10/12/2026 como referência de conciliação e normalizar os novos registros pelo mesmo fluxo.
- O salvamento do plano registra sua aprovação. A implementação, a execução de migrations e a publicação em produção seguem suas autorizações próprias.
