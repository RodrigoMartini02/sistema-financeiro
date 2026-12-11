# Plano — Anexos oficiais de CE, PR e RJ em Licitações

## Origem

- Solicitação de vincular documentos públicos aos editais, contratos e aditivos das fontes municipais de CE, PR e RJ. Continuação de [Contratos de concorrentes e histórico](contratos-de-concorrentes-e-historico.md) e [Download de documentos](licitacoes-download-documentos.md).
- Classificação `backend-only`.
- Plano preliminar aprovado em conversa.

## Resumo

Resolver o documento público pelo vínculo com o registro oficial e disponibilizá-lo pelo botão Baixar nas telas de Arquivos e Anexos. Começar pelo Ceará, seguir pelo Paraná e usar Niterói como piloto do Rio de Janeiro. Validar cada fonte com um registro real e aproveitar as referências e as rotas já usadas pelo módulo.

## Escopo

### Dentro do escopo

- Usar referências oficiais verificadas para localizar os documentos de publicação do edital, o contrato original e os aditivos identificados pela fonte. Respeitar a etapa correspondente no histórico.
- Recuperar vínculos públicos tanto para novas coletas quanto para registros já catalogados. Fazer a recuperação histórica em recortes pequenos e preservar chaves de contratos, IDs de editais, favoritos e acompanhamentos.
- Distinguir uma consulta temporariamente indisponível de um registro cujo documento não está disponível para download. Mostrar somente arquivos com relação confirmada ao registro.

### Fora do escopo

- Redesenho da interface, mudança das grades e ampliação de permissões.
- Documentos restritos, armazenamento de uma cópia dos PDFs e varredura de portais desconhecidos.
- Migração de schema, edição de configuração ou execução em produção nesta etapa.

## Leitura de Contexto

### Ceará

O SIM identificou o edital `2026.01.06.001` de Massapê com o controle `0759869100011610000012026`. O coletor reconhece apenas a forma com separadores, que nesse caso é `07598691000116-1-000001/2026`. O PNCP retornou o mesmo número de edital e os arquivos da compra. Uma leitura parcial do edital retornou HTTP 206 com assinatura de PDF. O link testado no portal do TCE-CE exibiu uma tela de acesso. [Dados Abertos do SIM](https://api-dados-abertos.tce.ce.gov.br/sim/) · [Edital de Massapê no PNCP](https://pncp.gov.br/app/editais/07598691000116/2026/1)

### Paraná

O leitor do SIM-AM recebe `idPessoa`, `idLicitacao` ou `idContrato` e o exercício. O cadastro local usa um hash para identificar os registros. O PIT oferece páginas públicas com parâmetros de entidade, licitação ou contrato. A correspondência entre os IDs e a disponibilidade do arquivo precisam ser verificadas na mesma amostra. [Licitação no PIT](https://pit.tce.pr.gov.br/Licitacao/LicitacaoDetalhes/Detalhes?IdEntidade=12355&IdLicitacao=2575894&NrAnoLicitacao=2026) · [Contrato no PIT](https://pit.tce.pr.gov.br/Contrato/ContratoDetalhes/Detalhes?IdContrato=3312939&IdEntidade=2000102)

### Rio de Janeiro

A API do TCE-RJ retorna órgão, exercício, edital, processo e indicação da publicação. O pregão `250/2026`, cadastrado pela Prefeitura de Niterói como processo `344013`, tem publicação municipal com edital, esclarecimentos e homologação. No mesmo recorte, o número `90010/2026` aparece em entidades diferentes, o que exige conferir o órgão junto do número. [Catálogo do TCE-RJ](https://dados.tcerj.tc.br/api/v1/) · [Publicação municipal do pregão 250/2026](https://niteroi.rj.gov.br/sma-pregao-eletronico-no-250-2026/)

## Impacto por Área

### Frontend

As telas continuam usando as rotas de arquivos e o botão Baixar existente. Validar nelas a lista de arquivos, o estado de indisponibilidade e o download por documento.

### Backend

Normalizar referências oficiais na coleta, vincular os registros no catálogo e reaproveitar a consulta de anexos do PNCP e dos portais municipais. Restringir as consultas de arquivos aos detalhes. As grades continuam usando os dados já catalogados.

### Banco de Dados

Usar a referência de origem já existente para editais no PostgreSQL e contratos no catálogo R2. Tratar a recuperação histórica como atualização pontual de vínculos. Preservar a referência do contrato ao edital de origem e as chaves de registros antigos. A proposta usa o schema atual.

### Infra/Deploy

Validar o acesso dos serviços responsáveis pela coleta e pelo download, pois o acesso público do SIM pode ser sensível à origem da conexão. O reprocessamento com escrita em produção e a publicação no Render exigem autorização separada.

## Arquivos Provavelmente Afetados

- `apps/tenders/api/src/collector/municipalSources.ts`, `municipalRuns.ts`, `tceCeSource.ts` e `tcePrSource.ts`, no mesmo diretório.
- `apps/tenders/api/src/services/municipalDocuments.ts`, `pncpDetails.ts`, `contractDocuments.ts` e `officialDocuments.ts`, no mesmo diretório.
- Testes do coletor em `apps/tenders/api/src/collector/municipalComplementarySources.test.ts` e testes de arquivos em `apps/tenders/api/src/services/officialDocuments.test.ts`.

## Estratégia de Implementação

1. Ceará. Normalizar os controles de compra fornecidos pelo SIM. Conferir CNPJ, tipo, sequência e exercício antes de resolver o endereço oficial. Verificar o formato do controle de contrato em amostras próprias antes de aplicar a mesma regra. Usar a consulta de arquivos do PNCP quando a referência identificar o mesmo registro.
2. Paraná. Conferir uma licitação e um contrato do XML contra suas páginas no PIT. Recuperar a referência detalhada quando os identificadores corresponderem. Quando o PIT indicar outra publicação, validar o endereço e o documento publicado pelo órgão.
3. Rio de Janeiro. Usar o pregão de Niterói como piloto. Conferir município, órgão, exercício e número do processo ou edital com a publicação municipal. Em contratos, conferir o instrumento e o vínculo com o processo. Habilitar outras origens municipais à medida que a correspondência puder ser validada.
4. Registros existentes. Testar em ambiente isolado a atualização de vínculos com status e metadados iguais aos da coleta anterior. O fluxo de editais atuais só usa a referência oficial na associação inicial e pode interromper a atualização ao encontrar o mesmo hash. A nova regra deve reconhecer a alteração do vínculo sem mudar a identidade do registro. Preparar um lote piloto com contagem de encontrados, atualizados, ambíguos e sem arquivo.
5. Integrar o resultado ao resolvedor existente. Combinar apenas arquivos verificados, deduplicar pelo vínculo oficial e consultar links quando Arquivos ou Anexos são abertos. Manter o download autenticado e os limites atuais do servidor.

## Segurança, Dados e Multi-Tenant

- Usar endereços do próprio catálogo ou das origens oficiais verificadas. Validar protocolo, domínio, caminho e redirecionamentos. Reusar os limites de duração e tamanho e a validação do conteúdo do arquivo.
- Manter autenticação e permissões atuais de Licitações. Preservar o isolamento de favoritos e acompanhamentos por conta. Usar Drizzle se houver consulta nova no PostgreSQL.
- Tratar como ambíguo o registro que corresponder a mais de um processo. Em páginas que exigem acesso restrito, procurar publicação pública equivalente por referência oficial e registrar a indisponibilidade quando faltar esse vínculo.

## Validações Necessárias

- Massapê. Confirmar que o registro com controle compacto resolve para a compra correta e que Baixar entrega seu edital pelo app.
- Paraná e Rio de Janeiro. Conferir pelo menos um exemplo real com download por origem habilitada. Em Niterói, usar também um caso com número repetido em órgãos distintos para verificar a associação.
- Contratos e aditivos. Confirmar que o arquivo aparece na etapa a que pertence. Verificar registros antigos após repetir o lote piloto e conferir que os vínculos de favoritos e acompanhamento continuam resolvendo.
- Conferir os casos de resposta HTML no endereço do arquivo, falha temporária, registro ambíguo, documento ausente ou acima do limite. Revalidar os downloads existentes do PNCP e das demais fontes.

## Testes Recomendados

- Testes automatizados com respostas simuladas para controles compactos e formatados, reprocessamento idempotente, casos com números repetidos e validação do arquivo.
- Build e suíte da API de Licitações. Verificação de ponta a ponta nas telas Arquivos e Anexos com amostras oficiais.

## Riscos e Pontos de Atenção

- Páginas públicas podem listar anexos e responder com HTML de acesso ao abrir um arquivo. Confirmar o conteúdo retornado antes de habilitar o download.
- O mesmo número de edital pode existir em órgãos ou exercícios diferentes. Exigir uma correspondência única antes de atualizar o vínculo.
- Um lote histórico amplo aumenta o custo da coleta e o risco de duplicação. Medir a cobertura e o custo do primeiro recorte antes de expandir.

## Perguntas em Aberto

- Quais registros do Paraná oferecem um arquivo diretamente no PIT e quais dependem da publicação do órgão?
- Qual é a cobertura de contratos e aditivos públicos em cada fonte e quais municípios além de Niterói têm um vínculo verificável?
- Quais janelas históricas podem ser recuperadas com as referências já coletadas e quais exigem nova coleta pontual?

## Critérios de Aceite

- O edital de Massapê pode ser baixado no FinGerence pelo vínculo normalizado da compra.
- Cada origem habilitada tem uma amostra real que confirma a correspondência e o download do documento correto.
- O vínculo de um registro antigo pode ser atualizado novamente sem duplicar o registro nem afetar favoritos e acompanhamentos.
- A entrega registra a cobertura validada de CE, PR e RJ e os casos que dependem de outra publicação oficial.

## Instruções Para /implementar

Ler `AGENT.md` e `CLAUDE.md`. Começar pelo caso de Massapê e aplicar as validações de cada etapa antes de avançar para a próxima fonte. Usar dados de teste ou consultas públicas de leitura. Solicitar autorização própria antes de qualquer reprocessamento com escrita em produção e encaminhar a publicação pelo fluxo de `/finalizar`.
