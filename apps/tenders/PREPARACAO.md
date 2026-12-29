# Fin-Gerence Licitações · Preparar licitação

O fluxo começa em **Rastreador → Editais → Vou participar**. Em **Licitação → Meus editais**, abra o cartão ou o detalhe do edital. O acompanhamento comercial e o progresso da preparação são independentes. Mover o edital para outra coluna conserva o histórico. Em **Licitação → Documentos**, escolha o edital para ver, item por item, o que ele exige e o que a empresa tem. O usuário baixa os arquivos em um ZIP e faz o envio no portal da licitação.

## Navegação e acesso

Rotas relativas a `/licitacoes/app`. O menu expandido, o menu recolhido e o menu móvel compartilham `TendersSidebar`. A autorização continua no servidor, pela conta resolvida em `createRequireTenderAccess`. O corpo de uma operação de preparação não aceita uma conta livre.

| Grupo ou contexto | Destino | Rota | Acesso |
| --- | --- | --- | --- |
| Rastreador | Início, Editais, Contratos, Concorrentes | `/`, `/buscar`, `/contratos`, `/concorrentes` | Módulo ativo |
| Rastreador | Editais → Sugestões para sua empresa | `/buscar` | Gerir empresa |
| Licitação | Meus editais | `/acompanhamento` | Módulo ativo |
| Licitação | Documentos | `/documentos` | Módulo ativo |
| Edital | Preparar licitação | `/editais/:id/preparacao` | Titular ou dependente habilitado. Início em Vou participar |
| Configurações | Empresa | `/configuracoes/empresa` | Ver empresa. Edição conforme permissão |
| Configurações | Dependentes | `/configuracoes/dependentes` | Pessoas da conta. Acessos geridos pelo titular |
| Configurações | Documentos da empresa | `/configuracoes/documentos-empresa` | Ver empresa |
| Configurações | Modelos de documentos | `/configuracoes/modelos-documentos` | Gerir empresa |
| Configurações | Timbrados | `/configuracoes/timbrados` | Gerir empresa |
| Configurações | Integrações de IA | `/configuracoes/integracoes-ia` | Titular |
| Configurações | Assinatura | `/configuracoes/assinatura` | Titular |
| Configurações | Contas habilitadas | `/configuracoes/contas` | Administrador da plataforma |
| Configurações | Coleta | `/configuracoes/coleta` | Administrador da plataforma |

O avatar mantém **Meus dados** e **Sair**. A edição de senha depende da sessão autenticada. Leitura, histórico e abertura de notificações permanecem no sino.

## Sugestões em Editais

**Minhas palavras** mostra as etiquetas pessoais. Abra **Sugestões para sua empresa** para consultar até 16 termos dos CNAEs da empresa. Termos já salvos ficam disponíveis em Minhas palavras. Clique para incluir ou retirar sugestões e use **Buscar** para aplicar a seleção com os demais filtros.

**Salvar etiquetas** guarda palavras para reutilização. Após pesquisar, **Salvar busca** permite conferir os critérios compatíveis e escolher se deseja receber avisos. Prazos, número, esfera e demais filtros exclusivos da tela continuam na pesquisa atual. Uma busca salva aberta mantém os critérios originais. Para fazer uma nova seleção, retire o filtro da busca salva.

## Transferência das operações

| Antes | Local de trabalho atual |
| --- | --- |
| Documentação, proposta de preço | Preparação, **Preparar proposta**. Itens do edital, preços, descontos, representante, documentos selecionados, original e readequada ficam no contexto. A emissão usa a revisão salva. |
| Oportunidades | **Editais → Sugestões para sua empresa**. Os links `/configuracoes/oportunidades` e `?config=oportunidades` levam a `/buscar`. |
| Proposta antiga sem edital | **Meus editais → Propostas sem edital** permite conferir e vincular o original e a readequada a uma participação. |
| Documentação, habilitação | Arquivos permanentes em **Documentos da empresa**. Conferência, seleção, envio e substituição no checklist por edital. |
| Tipos de documento | **Configurações → Tipos de documento**: nome, página e grupo; os 33 tipos padrão do sistema são só leitura e já aparecem em **Documentos** para anexar. Todo documento tem emissão; o vencimento depende do tipo (contrato social e contábeis não vencem) e fica Vencendo a partir de 5 dias antes. Ao anexar no "Adicionar documento", a leitura no navegador (`utils/documentReader.ts`: texto do PDF ou OCR da imagem) preenche só a emissão e o vencimento; sem vencimento no arquivo de um tipo que o exige, emissão + 60 dias; datas lidas de imagem pedem conferência antes de salvar. |
| Documentação, declarações | Acervo, vias e confirmação de assinatura em **Documentos da empresa**. Criação, vínculo e conferência por exigência na preparação. |
| Contabilidade, atestados, ficha do fornecedor | Acervo da empresa, incluindo exercícios e ficha cadastral. O atestado é um documento comum, sem vínculo com contratos (task F). O dependente vê o acervo e só altera os documentos da própria ficha. |
| Pessoas, representantes e quadro societário | **Dependentes** e **Empresa**. O preenchimento de dados ausentes e a concessão de login continuam explícitos. |
| Modelos, timbrados e variáveis | Grades em Configurações e painel de variáveis dentro do editor. Sem modelos prontos do sistema: cada conta cria os seus a partir do documento em branco. |

`legacyTarget` trata `/documentacao`, `/pessoas`, `/sancoes` (abre Documentos → Habilitação), `/admin/contas`, `/configuracoes` e consultas antigas `config` e `aba`. Preserva o contexto do edital quando presente e os parâmetros de retorno da cobrança. A página `DocumentationScreen`, o modal `SettingsModal`, o hook `useSettingsModal` e `NotificationPreferences` foram removidos.

`SettingsScreen` usa `CompanyWorkspace`, `CompanyProfileSection`, `DependentsSection`, `DocumentationFilesTab`, `ProposalAiSettingsPanel`, `BillingPanel`, `AdminAccountsScreen` e `CollectionPanel`. `PreparationScreen` usa `ProposalDraftsTab`, `ProposalAnalysisPanel`, `DocumentFormDialog`, `NoticeFilesTab` e `AttachmentPreviewDialog`. `DocumentsScreen` compartilha `Session`, `WritingEditor`, `FieldLibrary` e `Preview` entre as operações de produção e configuração.

## API e persistência

Rotas autenticadas sob `/api/tenders`.

| Operação | Comportamento |
| --- | --- |
| `GET /preparations/:id` | O de/para do edital em Vou participar: revisão, exigências na ordem do edital (sinal, motivos, arquivos e conferência), avisos, lembretes, contagem e fontes. |
| `POST /preparations/:id` | Recebe `revision` e `action`: `sync`, `validate`, `add`, `edit`, `link`, `reopen`, `sign` e `review`. Revisão antiga ou análise em andamento retornam 409. |
| `GET /preparations/:id/download?conteudo=...` | Um ZIP com os arquivos da lista: `tudo`, `habilitacao`, `declaracoes`, `empresa`, `certidoes` ou `contabeis`. Até 300 MB, e 10 pedidos a cada 5 minutos por usuário. |
| `POST /proposal-drafts/:id/notice` | Associa uma proposta antiga à participação da conta e atualiza a readequada. |
| `/document-studio` | Lista por natureza, nome, tipo, situação, período e edital. Abre revisões, salva, emite e serve o PDF privado. |
| `/vault/documents` | Aceita origem no edital para arquivos específicos, valida o acompanhamento e conserva vias referenciadas. |

A migração incremental [0022_notice_preparation.sql](api/migrations/0022_notice_preparation.sql) acrescenta `preparacao`, `preparacao_documento`, `documento.edital_origem_id` e `documento_editor.documento_id`, índices e permissões. A revisão da preparação é um retrato JSONB com conta, edital, número, autor e data. Os vínculos de arquivos usam chaves compostas por conta. A gravação serializa alterações da mesma participação e verifica a versão vista pelo usuário.

A migração pressupõe a 0021. Em ambiente existente, conferir o histórico antes de aplicar apenas as migrações pendentes. A 0022 precisa preceder a API nova. A publicação e a aplicação fora do ambiente de teste ficam para uma etapa autorizada. Nenhum arquivo antigo recebe uma classificação ou um vínculo deduzido retroativamente.

## Análise e revisão

1. A análise só inicia sob solicitação, com o provedor e a chave da conta (`claude-haiku-5-5` na Anthropic, `gpt-4.1-mini` na OpenAI). O provedor recebe o texto do edital e a lista de tipos de documento da conta. Nenhum arquivo da empresa é enviado. O resultado fica guardado e só é refeito quando o edital, os arquivos ou as regras mudam.
2. A leitura abre PDF, Word (DOCX), ODT, TXT, CSV e ZIP com esses arquivos: até 12 arquivos, 6 MB por arquivo solto (30 MB por ZIP), 600 páginas e 1,5 milhão de caracteres no conjunto, e até 24 páginas escaneadas. O edital segue inteiro em um pedido, com até 5 minutos por análise. O que não pôde ser lido (RAR, 7z, DOC antigo, Excel, escaneado longo) aparece como "Não lido", com o nome do arquivo.
3. A IA só lista o que o edital exige: item, documento, condição, prazo, modelo, para quem vale e avisos (visita, amostra, garantias). A página vem da busca do trecho no texto do edital, e o número do item também é confirmado (`services/noticeExcerpts.ts`). Itens, valores e prazo vêm só do portal.
4. A comparação é regra do sistema (`services/preparationRules.ts`), sem IA. Cada exigência procura o arquivo pelo tipo de documento e confere validade no dia da licitação, prazo de emissão, exercícios, edital de origem e assinatura registrada. Resultado: **em ordem** (tem e está válido), **para conferir** (há uma dúvida) ou **falta**. Poderes, quantitativos, índices e conteúdo assinado dependem de conferência humana.
5. "Conferido" é marcado pela pessoa, com nome e data, e vale para aquelas versões dos arquivos: trocar um arquivo desfaz a marca. Registrar a assinatura não assina o arquivo.
6. Ficam em grupos recolhidos, fora da contagem: o que não vale para o porte ou o tipo da empresa (`services/companyFit.ts`), o que só vem depois de vencer e o que a pessoa marcou como "Não se aplica". O que vai com a proposta aparece como lembrete.
7. Uma nova leitura preserva o que a pessoa incluiu, corrigiu ou excluiu e marca o que mudou (`services/preparationMerge.ts`). O que a leitura nova não trouxe só sai da lista quando o trecho também sumiu do edital. Sem IA, a lista pode ser preenchida à mão.
8. A emissão grava uma via privada do PDF, com referência entre editor e cofre na mesma transação. A repetição idêntica recupera a emissão existente. Rascunhos, modelos e timbrados não são arquivos finais. O checklist localiza o PDF pelo edital e pela exigência, sem novo upload. A desvinculação conserva o original.
9. "Baixar documentos" monta um ZIP na hora, sem guardar nada (`services/preparationDownload.ts`): os arquivos em uso na lista, numerados na ordem do edital, com o item no nome (`1 - Habilitação/01 - 9.1.1 b - Contrato social.pdf`). O mesmo arquivo em dois itens vai uma vez, com os dois números. Ficam fora os vencidos, os rascunhos, os grupos recolhidos e tudo que é da proposta, para o preço não ir junto. A janela mostra o que falta e o que conferir, mas deixa baixar.

## Limites de validação

O ambiente de verificação usou PostgreSQL isolado, usuários e dados fictícios e serviços substitutos para o PNCP, o provedor de IA, a consulta cadastral e o armazenamento. São necessários testes próprios para credenciais reais, anexos digitalizados complexos e o desempenho com acervos grandes. A conversão de Word pode alterar a diagramação. Em formato obrigatório, conferir o original e anexar a versão preenchida se necessário. A restrição de identificação bloqueia o timbrado e campos estruturados de identidade. O texto livre e o nome do arquivo ainda precisam de revisão.
