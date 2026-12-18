# Plano de implementação da integração do acervo R2 à busca de Licitações

## Origem

- Especificação aprovada na conversa de 17 de dezembro de 2026.
- Classificação fullstack. A integração envolve a API de busca e os contratos consumidos pela interface atual.

## Resumo

Disponibilizar, nas buscas atuais de Editais e Contratos, os dados e documentos das coletas arquivadas no R2. O processamento incorpora o acervo acumulado e acompanha automaticamente os arquivos novos. O usuário usa os mesmos filtros, grids, fichas e ações de download de hoje. A origem oficial fica registrada internamente para conferir vínculos e auditar a coleta.

## Escopo

- Processar o histórico disponível e os arquivos futuros de todas as fontes e UFs que alimentam o acervo.
- Identificar nos ZIPs e PDFs editais, contratos, aditivos, apostilamentos, retificações, rescisões e demais atos que podem alimentar as fichas existentes.
- Integrar os dados à busca padrão, inclusive quando ela consulta o PNCP ao vivo. Reaproveitar apresentação, filtros, ordenação, paginação e ações atuais.
- Disponibilizar o PDF original quando fornecido pela fonte. Quando o ato for identificado apenas em uma edição integral, oferecer essa edição como documento oficial e registrar a página se confirmada.
- Manter no R2 os originais, o progresso durável do processamento e os artefatos de publicação próprios do acervo.

## Leitura de contexto

- `AGENT.md` e `CLAUDE.md` definem acesso por conta, configuração de ambiente e fluxo de autorização para publicação.
- A conversa aprovada define a interface atual como caminho único de consulta.
- As rotas atuais de Editais e Contratos estão em `apps/tenders/api/src/routes/`. A busca em modo automático pode consultar diretamente o PNCP.
- `SearchScreen`, `ContractsScreen` e `useSearchListPage` consultam e paginam os resultados. `TenderDocumentList` é usado pelo fluxo atual de arquivos.
- `objectStorage.ts` oferece listagem, leitura e downloads assinados. `contractStore/municipalRecords.ts` lê o catálogo de arquivos municipais que já foi integrado.
- O piloto e o índice local de SC demonstram a extração de atos do DOM/SC. Uma verificação de leitura confirmou o formato de um ZIP de SC e de um PDF de MS por download parcial do R2.

## Impacto por área

### Frontend

Reutilizar as telas, grids, fichas, filtros e componentes de Arquivos e Anexos. Ajustar os serviços e tipos de resposta conforme necessário. A mesma apresentação e as mesmas ações se aplicam a registros e arquivos de todas as origens. Preservar carregamento, lista vazia, mensagens de falha e repetição da pesquisa ou do download.

### Backend

Acrescentar o processamento incremental do acervo e publicar os registros nos catálogos consumidos pela busca. Fazer o modo automático considerar esses dados quando o PNCP ao vivo estiver ativo. Preservar os filtros, o acesso por conta e os formatos de resultados e documentos usados pelos componentes atuais.

### Banco de dados

Reutilizar as estruturas de pesquisa e de vínculo de Editais e Contratos. O PostgreSQL de Editais recebe os campos necessários à consulta e ao vínculo. O R2 guarda os binários e os artefatos de publicação. Conferir as estruturas aplicadas durante a implementação. Executar migrations depende de confirmação explícita.

### Infraestrutura e publicação

Usar o prefixo `diarios-oficiais/originais/v1/` dentro do espaço de cada ambiente. Usar o coletor autorizado para processamento e dimensionar os lotes de extração e OCR à RAM, CPU e disco disponíveis. Reutilizar os mecanismos de trava e manifesto dos catálogos de destino. Validar o app em produção após a autorização de envio prevista no projeto.

## Arquivos provavelmente afetados

- `apps/tenders/api/src/collector/` para descoberta, extração e publicação.
- `apps/tenders/api/src/objectStorage.ts` e `apps/tenders/api/src/contractStore/` para a leitura e integração do acervo.
- `apps/tenders/api/src/routes/notices.ts`, `apps/tenders/api/src/routes/contracts.ts` e os serviços de busca e documentos existentes.
- `apps/tenders/web/src/services/`, `apps/tenders/web/src/types.ts` e os componentes atuais de resultados e documentos, conforme o contrato da API.
- Testes do coletor, da busca, da autorização e do download.

## Estratégia de implementação

1. **Descobrir os arquivos.** Percorrer o acervo acumulado e identificar continuamente os objetos novos. Registrar o progresso por chave e SHA-256. Reconciliar o acervo periodicamente para recuperar interrupções e localizar entradas ainda pendentes.
2. **Extrair os atos.** Priorizar metadados estruturados. Extrair texto por página dos PDFs de edições e encaminhar digitalizações para OCR quando necessário. Registrar os identificadores, o tipo do ato, o órgão, o município, o exercício e a data conforme a evidência da fonte.
3. **Vincular e deduplicar.** Priorizar controle PNCP e identificadores oficiais. Usar município, órgão, espécie, número e exercício como evidência complementar. Aceitar termos publicados depois do ano do registro original quando o vínculo for confirmado. Reaproveitar registros e arquivos identificados pela origem e pelo conteúdo.
4. **Publicar os registros.** Incorporar os lotes aos catálogos consultados pela API, com retomada e publicação consistente. Usar a mesma rotina para histórico e novos arquivos. Registrar volumes, tempos e pendências por fonte, UF e exercício.
5. **Unificar a busca e a entrega.** Fazer os resultados existentes incluírem os atos incorporados. Aplicar os filtros aos campos normalizados e deduplicar antes de ordenar e paginar. Usar a ação de baixar atual para os documentos do R2.
6. **Testar e preparar a publicação.** Validar a jornada completa em ambiente isolado. Medir a disponibilidade após os uploads. Após autorização de envio, conferir a busca e o download com uma sessão de usuário em produção.

## Regras de negócio identificadas

- O upload concluído inicia a incorporação automática. Metadados suficientes permitem vínculo direto. Edições integrais passam pela identificação dos atos antes de alimentar as fichas.
- Uma edição pode conter atos de vários tipos e órgãos. Vincular cada ato conforme a evidência da fonte.
- Preservar a apresentação atual. Manter a proveniência e as pendências no processamento e na auditoria.
- Correspondências ambíguas ficam na fila interna de conferência e retornam ao fluxo automático após resolução.

## Regras multi-tenant e segurança

- Aplicar a autenticação e a permissão de Licitações às buscas e aos downloads. Usar o contexto da sessão para preferências, buscas salvas e dados privados da conta.
- Limitar o leitor de originais ao prefixo oficial. Resolver o documento e validar a associação à ficha na API antes de entregar o arquivo pelo download autorizado.
- Manter chaves, hashes e referências no catálogo interno. Aplicar limites de tamanho, tempo e descompactação para o processamento de arquivos grandes.

## Validações necessárias

- Validar a integridade, o formato e a revisão do objeto antes de incorporar os dados.
- Aplicar filtros de município, órgão, data, tipo e número a metadados confirmados.
- Conferir a retomada antes e depois da publicação de um lote e a deduplicação de registros e documentos.
- Conferir o nome, o formato e a identidade do arquivo entregue.

## Testes necessários

### Frontend

- Verificar filtros, grids, paginação, fichas e ações de download atuais com registros provenientes de várias origens.

### Backend

- Verificar ZIP estruturado, PDF de edição, edição digitalizada, referência entre exercícios diferentes, duplicata e correspondência ambígua.
- Verificar filtros combinados e paginação entre PNCP e acervo. Testar a permissão de acesso e a integridade do download.

### Ponta a ponta

- Enviar um PDF e um ZIP em ambiente isolado. Confirmar processamento automático, busca na grid atual e download com o mesmo conteúdo do original.
- Validar casos de municípios, UFs e anos diferentes, com edital, contrato, aditivo, retificação e rescisão. Usar o Contrato 254/2025 e o ato 9055527 de São Pedro de Alcântara como um dos controles.
- Interromper e retomar uma carga de ensaio, confirmar a integridade dos resultados e medir o tempo entre o envio e a disponibilidade.

## Comandos de validação sugeridos

~~~powershell
npm run typecheck
npm run build:tenders
npm --prefix apps/tenders/api run build
npm --prefix apps/tenders/api test
~~~

Selecionar os testes de frontend aplicáveis e usar banco e R2 de teste quando as verificações gravarem dados.

## Riscos e pontos de atenção

- Uma edição pode reunir atos de vários órgãos. Confirmar as referências para associar cada ato à ficha correta.
- O tempo de incorporação pode variar para ZIPs grandes e documentos que dependam de OCR. Medir a disponibilidade por formato e fonte e registrar as causas de pendência.
- Mesclar registros depois da paginação pode perder ou duplicar resultados. Unificar identidade, filtros e ordenação antes da paginação.
- A busca ao vivo do PNCP e as ações específicas da conta exigem testes de regressão.

## Perguntas em aberto

A interface e a disponibilidade esperada foram definidas. Os testes devem medir o tempo real de incorporação por formato, fonte e volume.

## Critérios de aceite

- O usuário encontra os atos incorporados nas buscas, grids e fichas atuais e baixa os documentos pelo mesmo fluxo de hoje.
- Cada objeto elegível do R2 inicia o processamento automático. O resultado fica consultável ao concluir a incorporação.
- Os objetos elegíveis do acervo histórico e os novos ficam contabilizados por fonte, UF, exercício e estado do processamento. Toda pendência tem a causa registrada até a resolução.
- A mesma ficha reúne os anexos confirmados das diferentes origens e mantém uma ocorrência por documento.
- A bateria de testes confirma filtros combinados, paginação, retomada, integridade e controle de acesso.

## Observações para a implementação

- Usar este plano como fonte do escopo aprovado e partir da versão atual do repositório.
- Reaproveitar o parser e os testes locais de SC após conferir a compatibilidade com os formatos de edição do acervo.
- Usar amostras e ambiente isolado para validar extração e publicação. A publicação em produção segue a autorização de envio do projeto.
