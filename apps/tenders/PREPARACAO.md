# Fin-Gerence Licitações · Preparar licitação

O fluxo começa em **Rastreador → Editais → Vou participar**. Em **Licitação → Meus editais**, abra o cartão ou o detalhe do edital. O acompanhamento comercial e o progresso da preparação são independentes. Mover o edital para outra coluna conserva o histórico. O pacote é baixado pelo usuário e a confirmação de prontidão é interna.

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
| `GET /preparations?ids=...` | Progresso do quadro em lote, com versões e prazos atuais. |
| `GET /preparations/:id` | Revisão, fontes, arquivos visíveis, correspondências, estados e pendências. |
| `POST /preparations/:id` | Recebe `revision` e `action`. Admite `sync`, `add`, `edit`, `link`, `sign`, `review`, `reopen`, `validate`, `finish` e `package`. Conflitos de versão retornam 409. |
| `GET /preparations/:id/packages/:revision` | Entrega o ZIP do manifesto autorizado da revisão solicitada. |
| `POST /proposal-drafts/:id/notice` | Associa uma proposta antiga à participação da conta e atualiza a readequada. |
| `/document-studio` | Lista por natureza, nome, tipo, situação, período e edital. Abre revisões, salva, emite e serve o PDF privado. |
| `/vault/documents` | Aceita origem no edital para arquivos específicos, valida o acompanhamento e conserva vias referenciadas. |

A migração incremental [0022_notice_preparation.sql](api/migrations/0022_notice_preparation.sql) acrescenta `preparacao`, `preparacao_documento`, `documento.edital_origem_id` e `documento_editor.documento_id`, índices e permissões. A revisão da preparação é um retrato JSONB com conta, edital, número, autor e data. Os vínculos de arquivos usam chaves compostas por conta. A gravação serializa alterações da mesma participação e verifica a versão vista pelo usuário.

A migração pressupõe a 0021. Em ambiente existente, conferir o histórico antes de aplicar apenas as migrações pendentes. A 0022 precisa preceder a API nova. A publicação e a aplicação fora do ambiente de teste ficam para uma etapa autorizada. Nenhum arquivo antigo recebe uma classificação ou um vínculo deduzido retroativamente.

## Análise e revisão

1. A análise só inicia sob solicitação. O serviço de propostas reutiliza fontes, itens, preferência de provedor e credencial da conta. O identificador da análise inclui a versão das regras, o edital, o prazo, os arquivos e os itens estruturados.
2. A leitura considera até 12 arquivos, 6 MiB por arquivo, 160 páginas por PDF, 420 mil caracteres no conjunto e até 24 páginas para leitura visual. Textos extensos seguem em lotes com a origem e a numeração das páginas. PDF, TXT e CSV são processados conforme o conteúdo disponível. O limite, uma falha ou evidência incerta exigem conferência.
3. A extração registra trecho, página, cláusula, condição, prazo, lote, fase, assinatura, modelo oficial e restrição de identificação quando disponíveis. Os dados do cofre são comparados no servidor. Os provedores recebem o material oficial necessário à análise.
4. A comparação usa a conta, o edital de origem, tipo, pessoa, exercício, vigência, prazo de emissão, assinatura e revisão comercial. Na dúvida o usuário seleciona ou corrige. A adequação de poderes, quantitativos, índices, formato oficial e conteúdo assinado depende de conferência humana. Uma confirmação de assinatura registra a conferência do usuário e não assina o arquivo.
5. Uma reanálise preserva inclusões manuais e marca divergências. Uma leitura parcial não exclui automaticamente o que deixou de ser encontrado. Nos casos sem IA a lista pode ser preenchida e validada manualmente. Exigências futuras e excluídas ficam fora do total atual. A conferência é vinculada às versões dos arquivos. Uma proposta alterada exige nova emissão ou revisão.
6. A emissão grava uma via privada do PDF, com referência entre editor e cofre na mesma transação. A repetição idêntica recupera a emissão existente. Rascunhos, modelos e timbrados não são arquivos finais. O checklist localiza o PDF pelo edital e pela exigência, sem novo upload. A desvinculação conserva o original.
7. A montagem do ZIP parte dos arquivos conferidos. O usuário revisa a seleção e pode filtrar por categoria. A API grava o manifesto, deduplica por documento e envia os bytes sem recompressão, um arquivo por vez. O navegador recebe o pacote como um único arquivo. Dados internos da análise ficam fora do ZIP.

## Limites de validação

O ambiente de verificação usou PostgreSQL isolado, usuários e dados fictícios e serviços substitutos para o PNCP, o provedor de IA, a consulta cadastral e o armazenamento. São necessários testes próprios para credenciais reais, anexos digitalizados complexos e o desempenho com acervos grandes. A conversão de Word pode alterar a diagramação. Em formato obrigatório, conferir o original e anexar a versão preenchida se necessário. A restrição de identificação bloqueia o timbrado e campos estruturados de identidade. O texto livre e o nome do arquivo ainda precisam de revisão.
