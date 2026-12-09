# Plano para baixar documentos de Licitações no app

## Origem

- Solicitação de download direto de editais, contratos e aditivos no detalhe de Licitações.
- Classificação `fullstack`.
- Segunda etapa do trabalho, após o plano de listas e paginação.

## Resumo

Entregar os arquivos oficiais pelo FinGerence. A aba **Arquivos** de Editais e o detalhe de Contratos apresentam **Baixar** sempre que a fonte disponibilizar o documento.

## Escopo

### Dentro do escopo

- Adicionar **Baixar** aos editais e anexos já localizados pela API.
- Listar os arquivos do contrato assinado e os demais anexos em Contratos. Mostrar os arquivos do aditivo junto do termo correspondente.
- Atender o PNCP e as fontes municipais já integradas que fornecem endereços diretos validados. Quando a origem só oferecer página de consulta, mostrar **Consultar no portal oficial** com o endereço correspondente.
- Diferenciar ausência de arquivo publicado, indisponibilidade temporária da fonte e falha de download.

### Fora do escopo

- Espelhar todos os arquivos no R2, colecionar documentos em lote ou alterar o cron.
- Integrar novas fontes ou rotas que exijam cadastro ou login externo.
- Alterar listas, banco, migrations, infraestrutura ou permissões de produção.

## Leitura de Contexto

- `AGENT.md` e `CLAUDE.md` definem isolamento por conta e o fluxo de autorização.
- A aba Arquivos lê metadados da API pelo identificador do edital. O botão atual abre a URL retornada pela fonte.
- O detalhe de Contratos já recebe a referência oficial e o sequencial dos termos conhecidos. Para contratos do PNCP, a origem oferece consultas próprias para documentos do contrato e documentos de cada termo.
- O resolvedor municipal existente localiza links de alguns portais. A cobertura depende do documento publicado por cada órgão. [Manual de Integração do PNCP](https://pncp.gov.br/manual/pt-br/latest/singlehtml/)

## Impacto por Área

### Frontend

Exibir as ações de download e os estados de carregamento, erro e ausência nas telas de detalhe. Manter o contexto da tela ao baixar o arquivo.

### Backend

Listar e entregar documentos sob demanda, com rotas autenticadas e identificação do registro e do documento. Consultar os metadados separadamente da busca de listas.

### Banco de Dados

Usar identificadores e referências existentes. O escopo não requer migration nem armazenamento persistente de arquivos.

### Infra/Deploy

O tráfego de download passa pela API. Medir tempo e volume em amostras de arquivos reais antes da publicação. O envio ao Render depende de confirmação separada.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/components/NoticePncpTabs.tsx`
- `apps/tenders/web/src/components/ContractDetailView.tsx`
- `apps/tenders/web/src/services/noticesService.ts`
- `apps/tenders/api/src/routes/notices.ts` e `apps/tenders/api/src/routes/contracts.ts`
- `apps/tenders/api/src/services/pncpDetails.ts`, `contractDetail.ts` e `municipalDocuments.ts`, no mesmo diretório de serviços

## Estratégia de Implementação

1. Confirmar as respostas de listagem e download do PNCP com amostras oficiais de edital, contrato e termo. Identificar os tipos de arquivo e as fontes municipais cujos conectores já entregam links de arquivo.
2. Resolver cada documento no servidor a partir de identificadores do registro e do documento. Para aditivos, validar o vínculo com o contrato e o sequencial do termo. Reusar a resolução atual de metadados quando ela atender ao novo fluxo.
3. Entregar o arquivo com nome seguro e disposição de download. Aplicar prazo e limite de tamanho e transmitir o conteúdo sem acumular arquivos inteiros na API.
4. Ligar **Baixar** aos arquivos identificados e reservar a ação de portal para registros com página oficial disponível. Sinalizar de forma distinta os casos de arquivo ausente e de erro temporário.

## Segurança, Dados e Multi-Tenant

Reutilizar autenticação e autorização do módulo. O servidor aceita identificadores e resolve o endereço oficial. Restringir host, protocolo e redirecionamentos a destinos conhecidos. Verificar tipo e tamanho do conteúdo e tratar respostas HTML do portal como falha de download. Preservar os vínculos autorizados de conta onde aplicáveis e manter tokens fora dos pedidos à fonte.

## Validações Necessárias

- Rodar a checagem de tipos, os testes e os builds relevantes de frontend e API.
- Baixar pelo app um edital, um contrato assinado e um aditivo reais. Conferir o nome, a abertura do arquivo e o vínculo do aditivo com o termo exibido.
- Conferir a autorização e os estados para arquivo ausente, origem indisponível, retorno HTML, redirecionamento fora da origem permitida e arquivo acima do limite.
- Conferir ao menos uma fonte municipal da cobertura inicial e manter explícita, no relatório de validação, a cobertura das fontes testadas.

## Testes Recomendados

Usar respostas de fonte simuladas para testes repetíveis de metadados e download. Usar as amostras públicas para validar a integração, sem depender delas na suíte automatizada.

## Riscos e Pontos de Atenção

Alguns órgãos publicam apenas metadados ou páginas de consulta. Outros podem mudar os endereços ou ficar temporariamente indisponíveis. O download sob demanda reduz a necessidade de armazenamento e depende da resposta da origem. Limitar tempo e tamanho protege a API de tráfego excessivo.

## Perguntas em Aberto

Confirmar na implementação quais conectores municipais já entregam arquivos válidos e quais formatos oficiais precisam ser aceitos na primeira etapa.

## Critérios de Aceite

- É possível baixar um edital, um contrato e um aditivo oficiais dentro do app.
- Cada aditivo exibe os arquivos daquele termo.
- Os detalhes distinguem documento disponível, arquivo indisponível e consulta no portal oficial.
- A API entrega apenas documentos associados a uma referência válida de fonte oficial, observando as permissões existentes.

## Instruções Para /implementar

Implementar como segunda etapa. Validar com fontes públicas e ambiente local. Registrar as origens atendidas, as amostras verificadas e as limitações observadas.
