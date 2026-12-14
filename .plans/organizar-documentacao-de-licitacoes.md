# Plano: Organizar documentos de habilitação, declarações e propostas

## Origem

- Task de origem em [organizar-documentacao-de-licitacoes.md](tasks/organizar-documentacao-de-licitacoes.md).
- Classificação `fullstack` e `database`.
- Plano aprovado em 14/12/2026, com uma versão readequada por proposta original.

## Resumo

Simplificar a aba Documentos de habilitação, completar o catálogo da aplicação, vincular atestados aos contratos comprobatórios e oferecer as versões original e readequada na mesma proposta. Preservar documentos, datas, assinaturas, vínculos e propostas já gravados. O catálogo fica disponível mesmo em contas que ainda não anexaram arquivos.

## Escopo

### Dentro do escopo

- Retirar da aba Documentos de habilitação a fileira de filtros Todos, Válido, Vencendo, Vencido, Revisar em breve, Revisão atrasada, Revisão programada e Sem validade, além de Continuar para declarações. A busca, a categoria, o botão Adicionar documento e as colunas de situação e prazo fazem parte da aba.
- Usar as cinco classificações de habilitação e a lista integral de tipos da task. Documentos de identificação do sócio e do administrador e CPF do sócio pertencem à classificação societária da empresa. Procuração, identificação e CPF do procurador pertencem à ficha em Configurações → Usuários.
- Disponibilizar os sete tipos da task na aba Declarações. Cada arquivo tem validade opcional própria, registro de assinatura e acesso às vias anteriores.
- Permitir múltiplos atestados ativos na conta, com associação aos respectivos contratos comprobatórios.
- Criar uma versão readequada a partir da proposta original salva. Exibir ambas na mesma entrada da lista de propostas.

### Fora do escopo

- Ficha Cadastral do Fornecedor e revisão da finalidade ou funcionamento da aba Sanções. A certidão correcional da CGU integra o catálogo de habilitação.
- Fornecimento de modelos e arquivos iniciais, geração de PDFs, emissão ou renovação automática de certidões.

## Leitura de Contexto

- `AGENT.md` e `CLAUDE.md` descrevem o fluxo de aprovação, o banco de Licitações e o isolamento por conta. `apps/tenders/api/README.md` documenta o Render e o runner de migrations do produto.
- `DocumentationScreen.tsx` cuida da navegação entre abas. `DocumentationFilesTab.tsx` compartilha tabela e formulário entre habilitação e declarações. `PersonalDocuments.tsx` já usa as fichas de Usuários para documentos pessoais. A interface usa `CompactTable` de Licitações e `Dialog`, `Field` e `Select` de `packages/ui/src`. As mudanças usam os componentes existentes e dispensam novos assets em `public/`.
- `domains.ts` define `DOCUMENT_TYPES`, entregue por `domainLists.ts`. `documento.tipo` é um texto de até 30 caracteres. A migração `0013_document_review_and_proposals.sql` restringe a coluna de assinatura ao tipo `DECLARACAO`. A classificação e os tipos novos são dados do catálogo em código.
- `proposalDrafts.ts` grava cabeçalho, itens e documentos selecionados em uma transação. Cada salvamento substitui os itens do rascunho e incrementa `revisao` para detectar edição concorrente. Uma versão comercial da proposta precisa de um registro próprio para preservar o conteúdo da versão anterior.

## Impacto por Área

### Frontend

- Obter classificação, titularidade e grupo de documento do catálogo compartilhado com a API. Usar os mesmos metadados no seletor de tipos, na tabela, na busca e no filtro de categoria.
- Atualizar os formulários de declarações e documentos pessoais. Exibir prazo de declaração sem apagar a indicação da assinatura ou da via anterior.
- Oferecer, no detalhe do atestado, acesso aos contratos vinculados e as ações de vincular e desvincular. Reutilizar o fluxo existente de anexo, abertura e download de documentos do cofre.
- Na proposta, usar o editor atual para Original e Readequada, com a ação Criar readequada disponível para uma original salva. Carregar e atualizar separadamente os dados da versão aberta.

### Backend

- Centralizar no catálogo a classificação, o reconhecimento de declarações e a visibilidade dos tipos de identificação. Aplicar os metadados nas validações de entrada, nas regras de vinculação, no registro de assinaturas, na conferência documental e nas notificações.
- Validar a conta, a visibilidade e os tipos dos dois documentos antes de criar um vínculo. Uma exclusão de documento pode limpar suas associações, preservando o documento do outro lado. A remoção da associação tem sua própria operação.
- Criar a readequada em uma transação, copiando o conteúdo já salvo da original. Reutilizar as regras de acesso do editor de propostas para copiar itens, valores, exigências e documentos que o usuário pode utilizar.

### Banco de Dados

- Criar uma nova migração aditiva no runner de Licitações para permitir assinatura nos sete tipos de declaração, preservando o tipo genérico e as assinaturas atuais. Sincronizar a restrição SQL com os identificadores do catálogo e validar que continuam dentro do limite da coluna.
- Guardar a associação em uma tabela de vínculos entre documentos do cofre. Usar chaves estrangeiras compostas por conta e documento nos dois lados, unicidade por par e exclusão em cascata apenas para a linha do vínculo quando um dos documentos deixar de existir. Indexar os dois sentidos de acesso usados pela API.
- Acrescentar à tabela de propostas uma referência opcional à proposta original. Usar chave estrangeira composta por conta e proposta, unicidade para uma readequada por original e proteção contra referência à própria linha. A API cria somente um nível de versões. Os rascunhos já gravados são originais com a referência vazia. Itens e documentos continuam associados ao ID da versão a que pertencem.
- Conservar os identificadores de tipos já gravados e as referências nas exigências de propostas. Os tipos amplos continuam pesquisáveis pelo significado antigo. Usar identificadores específicos para novas opções quando um tipo amplo existente puder representar arquivos distintos.

### Infra/Deploy

- Usar o armazenamento privado existente e o runner de migrations do produto. Conferir as permissões efetivas dos papéis de banco usados no serviço e nos testes, inclusive para a tabela de vínculos.
- Validar a migração em um PostgreSQL descartável com o alvo confirmado. Em eventual publicação autorizada, aplicar a migração antes de ativar a API que usa o schema novo e liberar a interface depois de verificar a API. Manter a compatibilidade com os registros e fluxos existentes nessa transição.
- Execução de migrations e publicação no Render dependem de autorização explícita para o ambiente correspondente.

## Arquivos Provavelmente Afetados

- Abas e formulários em [DocumentationScreen.tsx](../apps/tenders/web/src/screens/DocumentationScreen.tsx), [DocumentationFilesTab.tsx](../apps/tenders/web/src/components/DocumentationFilesTab.tsx), [DocumentFormDialog.tsx](../apps/tenders/web/src/components/DocumentFormDialog.tsx), [PersonalDocuments.tsx](../apps/tenders/web/src/components/settings/PersonalDocuments.tsx) e [vault.ts](../apps/tenders/web/src/utils/vault.ts).
- Catálogo, cofre e notificações em [domains.ts](../apps/tenders/api/src/domains.ts), [domainLists.ts](../apps/tenders/api/src/services/domainLists.ts), [vaultInput.ts](../apps/tenders/api/src/services/vaultInput.ts), [vaultDocuments.ts](../apps/tenders/api/src/services/vaultDocuments.ts), [vault.ts da API](../apps/tenders/api/src/routes/vault.ts) e [documentNotifications.ts](../apps/tenders/api/src/collector/documentNotifications.ts).
- Propostas em [ProposalDraftsTab.tsx](../apps/tenders/web/src/components/ProposalDraftsTab.tsx), [proposalDraftService.ts](../apps/tenders/web/src/services/proposalDraftService.ts), [proposalDocuments.ts](../apps/tenders/web/src/utils/proposalDocuments.ts), [proposalDrafts.ts da API](../apps/tenders/api/src/routes/proposalDrafts.ts) e [serviço de propostas](../apps/tenders/api/src/services/proposalDrafts.ts).
- Persistência em [schema.ts](../apps/tenders/api/src/db/schema.ts) e uma nova migração em [migrations](../apps/tenders/api/migrations).

## Estratégia de Implementação

1. Remover os controles solicitados na aba de habilitação, inclusive a passagem do evento de avanço para Declarações. Conservar as regras que alimentam situação e prazo e o fluxo de navegação pela barra de abas.
2. Definir o catálogo a partir da lista integral da task. Reaproveitar os códigos equivalentes para CNPJ, certidões já existentes, atestado, procuração e identificação pessoal. Para versões anteriores de contrato social, balanço e declaração genérica, conservar os códigos, os rótulos usados para localizar registros antigos e sua edição. Apresentar os tipos específicos para novos cadastros. Preservar as regras de coexistência de atestados e demais arquivos de mesmo tipo que representam documentos distintos. Aplicar OCR somente aos formatos já suportados e manter preenchimento de prazos no formulário.
3. Ampliar a família de declarações no catálogo, no banco, nas validações e na interface. Permitir que datas e assinatura sejam tratadas de forma independente para os novos tipos. Na troca de arquivo, reutilizar o fluxo de criação de nova via e manter a anterior com seus dados, assinatura e arquivo.
4. Incluir o vínculo documental e apresentar os contratos no detalhe do atestado. Validar tipos, estado e permissões no servidor. Na substituição de arquivo que cria uma nova via, conservar a relação acessível para a via anterior referenciada por proposta e manter o vínculo disponível no documento corrente. Reutilizar as rotas autorizadas do cofre para acessar os arquivos.
5. Adicionar o vínculo da readequada à original. Na criação, copiar no servidor a revisão salva da original solicitada pelo editor. Validar essa revisão, o acesso e a ausência de outra versão readequada em uma transação. A unicidade no banco impede duplicação em pedidos repetidos ou concorrentes. Abertura, salvamento e consulta da readequada usam seu próprio ID e revisão. Preservar o vínculo com o edital, a ordem dos itens, os valores, as exigências e os documentos acessíveis que foram copiados.
6. Verificar a abertura e edição dos dados anteriores, atualizar os testes direcionados e percorrer os fluxos na interface em tamanhos de tela representativos.

## Segurança, Dados e Multi-Tenant

- Derivar a conta da sessão de Licitações. Filtrar por `accountId` nas leituras, gravações e junções via Drizzle. Revalidar as permissões na API para criação de vínculos, cópia de proposta e abertura de anexos.
- Restringir os novos tipos de identificação e CPF de sócios e administradores ao titular, mesmo na classificação societária. Aplicar visibilidade consistente no cofre, nas exigências e seleções de propostas, nas ações com IDs enviados pelo cliente e nos avisos. A ficha do procurador segue a autorização atual de documentos pessoais.
- Manter anexos no R2 e acesso por URL assinada de curta duração. A readequada referencia documentos autorizados que já estão no cofre. O vínculo entre atestado e contrato armazena os IDs, sem duplicar os arquivos.
- Avaliação de RLS para esta mudança. O produto resolve o tenant na aplicação e a conexão de banco atende várias contas pelo mesmo papel. A implementação mantém esse modelo, reforçando as chaves compostas e as verificações na API. Ativar RLS exigiria configurar e validar o contexto de conta nas conexões como trabalho separado.

## Validações Necessárias

- Em uma conta vazia, abrir o cadastro nos três locais e conferir todas as opções da task. Verificar que a listagem tem zero documentos até o primeiro upload.
- Em uma conta com dados anteriores, conferir busca, categoria, arquivos, prazos, assinaturas, histórico e referências a propostas. Confirmar que os filtros removidos desapareceram apenas da habilitação.
- Cadastrar duas declarações de tipos diferentes com datas distintas. Registrar assinatura, substituir o arquivo de uma declaração e conferir acesso à via anterior e prazo da via atual.
- Cadastrar dois atestados, vincular e desvincular seus contratos e conferir que os demais arquivos permanecem acessíveis. Exercitar troca de arquivo já selecionado em proposta.
- Criar uma readequada, editar quantidades ou valores nela e reabrir as duas versões. Conferir que o conteúdo da original se mantém e que uma segunda criação concorrente resulta em uma única readequada.
- Exercitar tentativas de consultar ou vincular objetos de outra conta e de acessar arquivos restritos com uma sessão de colaborador. Conferir ausência nos avisos e nas seleções de propostas.

## Testes Recomendados

- Executar `npm run typecheck`, `npm test` e `npm run build:tenders`, além de `npm --prefix apps/tenders/api run build` e `npm --prefix apps/tenders/api test`.
- Cobrir a família de declarações, classificação, datas e aviso de assinatura com os testes existentes de `vault`, `vaultInput`, `proposalDocuments` e `documentNotifications`.
- Estender os testes com banco de `vaultDocuments` e `proposalDrafts` para integridade de vínculos, compatibilidade com dados anteriores, permissões, preservação da original e concorrência. Usar as suítes `.db.test.ts` com a conexão explicitamente apontada para o PostgreSQL descartável autorizado.

## Riscos e Pontos de Atenção

- Renomear um tipo antigo agrupado como se representasse um documento específico pode classificar incorretamente arquivos já gravados. Preservar os códigos e o significado original dos casos ambíguos.
- Aplicar a lógica de declaração somente no formulário pode causar bloqueio no banco ou perder o estado de assinatura na seleção de documentos de propostas. Atualizar o fluxo completo.
- Uma regra de visibilidade aplicada apenas à lista pode expor identificação por abertura direta, proposta ou aviso. Cobrir todos os meios de acesso no backend.
- Copiar itens pelo estado local pode duplicar uma revisão antiga ou incluir dados de edição ainda não salvos. Usar a revisão do servidor e a unicidade na criação da readequada.

## Perguntas em Aberto

- Nenhuma decisão de produto bloqueia a implementação. A identificação do PostgreSQL descartável e a autorização de execução da migração serão tratadas na etapa de validação.

## Critérios de Aceite

1. A aba Documentos de habilitação tem busca, categoria, inclusão, situação e prazo. Os oito filtros por situação e o botão Continuar para declarações foram removidos.
2. A lista integral de tipos da task está disponível nas áreas definidas, com uma opção por documento e zero arquivos criados pelo catálogo.
3. Os documentos do sócio e do administrador aparecem junto aos societários para o titular. Os do procurador estão disponíveis em sua ficha de Usuários, conforme as permissões vigentes.
4. Cada um dos vários atestados cadastrados pode exibir seu contrato comprobatório, com acesso ao arquivo e desvinculação segura.
5. Os sete tipos de declaração são independentes, com datas opcionais por arquivo, registro de assinatura e histórico.
6. A original e a readequada são consultáveis na mesma proposta. A edição da readequada preserva integralmente a original e a aplicação impede uma segunda readequada.
7. Documentos e propostas anteriores continuam acessíveis com os dados, anexos, prazos e vínculos existentes.

## Instruções Para /implementar

- Usar este plano e a task de origem como especificação. Preservar os componentes e serviços existentes nos fluxos de tela, upload, assinatura e proposta.
- Implementar mudanças locais de interface e API e preparar a migração nova. Manter as migrations anteriores e o `.env` intactos. Verificar o alvo e obter autorização explícita para executar migrations.
- Registrar os resultados da validação e usar `/finalizar` para revisar a alteração e preparar o commit local. A publicação no Render requer sua própria autorização.
