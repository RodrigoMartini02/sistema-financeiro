# Plano: Preparação inteligente de licitações no Fin-Gerence

## Origem

- Documento aprovado em 16/12/2026 — “Fin-Gerence — Reorganização das Configurações, Documentos e Preparação Inteligente de Licitações”, versão de 53 seções. Substitui a proposta anterior de separar Propostas e Documentação na sidebar.
- Anexo de origem — `fceecc9f-2e2b-4228-9687-247d6f502e94/Texto colado.txt`. SHA-256 `c085ff18ae400738b4a0e41b586526fc3201227443396a70f738296f125402cd`.
- Classificação — `fullstack` + `database` + `documentação`.
- Escopo aprovado para planejamento. Execução local na etapa `/implementar`. Aplicação de migrações e publicação exigem autorizações específicas.
- Repositório — `fingerence`. No levantamento, `main` local e remota em `e642f43f`, sem alterações locais. Conferir novamente antes de implementar.

## Resumo

O usuário configura a empresa uma vez, escolhe **Vou participar** em Editais e passa a resolver cada participação em **Meus editais → Preparar licitação**. O checklist reúne exigências verificáveis, documentos, proposta e revisão. Da própria pendência será possível anexar, substituir, criar, retomar ou conferir o documento, retornando ao mesmo ponto. A preparação termina com confirmação interna por pessoa autorizada e download dos arquivos escolhidos.

O acervo institucional fica em **Configurações → Documentos da empresa**. Documentos pessoais ficam na ficha do dependente. **Licitação → Documentos** concentra a produção e consulta de documentos emitidos ou em elaboração. O mesmo arquivo pode ser apresentado em vários contextos por referência à versão adequada.

## Escopo

### Dentro do escopo

- Reorganizar a navegação, substituir o modal de Configurações por dez páginas independentes e simplificar o menu do usuário. Preservar o sino, alertas, buscas salvas, histórico e leitura.
- Reaproveitar os cadastros, consulta por CNPJ, quadro societário, pessoas, acessos, acervo, sanções, catálogo, modelos, timbrados, variáveis e editor.
- Eliminar a tela independente Documentação depois de transferir todas as operações, inclusive edição de propostas antigas, readequação, assinatura, arquivos, históricos e consultas secundárias.
- Integrar análise assistida e preparação manual, exigências condicionais e futuras, evidências, revisão, documentos, composição de preços, reanálise e pacote ZIP.
- Ampliar API, persistência, testes e documentação técnica de Licitações. Preservar os dados e as URLs antigas relevantes.

### Fora do escopo

- Finanças, site público, identidade de outros produtos, lógica de coleta do PNCP, alteração de `.env` ou mudança da infraestrutura publicada.
- Menus independentes para Preparar licitação, Checklist, Propostas, Declarações ou Variáveis. Segunda sidebar, página intermediária de atalhos ou recriação das abas antigas.
- Assinatura eletrônica simulada, garantia de habilitação ou envio de documentos e propostas ao portal de compras.
- Cobranças reais, chamadas pagas de IA nos testes, alterações no banco de produção, commit, push, merge ou deploy nesta etapa.

## Leitura de Contexto

Foram lidos `AGENT.md`, `CLAUDE.md`, a especificação atualizada e os trechos pertinentes do README de Licitações. Foram inspecionados os arquivos de referência do frontend e da API, o catálogo, a interface compartilhada, os assets, o schema, as migrações e os scripts de validação. O levantamento foi estático, sem consultar o banco ou testar produção.

| Constatação na base analisada | Consequência para a implementação |
|---|---|
| `TendersShell` abre `SettingsModal` com `useSettingsModal` e `?config=`. O avatar também chama esse fluxo. | Centralizar definição das páginas, títulos, permissões e tradução de endereços antigos. Preservar o retorno do Mercado Pago. |
| `DocumentationScreen` alterna proposta, habilitação e declarações. Há atalhos no detalhe do edital, alertas e links para pessoas, cofre e sanções. | Cobrir o caminho de cada entrada antes de retirar a tela. A API de sanções já existe. |
| `CompanyWorkspace` reúne cadastro, dependentes, documentos, oportunidades e atalhos do editor. A consulta societária pode precisar da confirmação de dados incompletos. | Separar páginas sem perder o cabeçalho e as validações. Evitar pessoas duplicadas e concessões de acesso automáticas. |
| O editor já mantém revisões e bloqueia a sobrescrita de PDFs finais. O tipo interno do item distingue documento, modelo, timbrado e configurações. | Acrescentar finalidade documental do catálogo, origem e vínculos sem perder a compatibilidade com revisões antigas. |
| `Preview.tsx` guarda manualmente uma cópia como `OUTRO_EMPRESA`. A listagem percorre páginas de 100 itens e acumula toda a biblioteca no navegador. | Classificar na criação, referenciar o PDF original na finalização e paginar com filtros no servidor. |
| O cofre já preserva algumas vias substituídas. Outros caminhos podem sobrescrever a linha e remover o arquivo anterior. | Preservar vias e vínculos do editor, preparação e proposta. Rever também exclusão de pessoas, substituições e limpeza de objetos. |
| O salvamento de propostas existentes impede mudar o edital. Há versão original e readequada, com controle de revisão. | Criar operação específica para associar propostas legadas sem edital, com validação de conta e revisão. |
| A análise atual consolida fontes, itens e evidências, controla execução concorrente e reaproveita resultados por conta, edital, provedor e versão. | Estender o serviço existente. Persistir a evolução das exigências e as decisões humanas separadamente do último resultado da IA. |
| A leitura atual limita a 12 arquivos, 6 MiB por arquivo, 24 páginas visuais, 160 páginas e 155 mil caracteres de texto. | Processar material extenso em partes com limites seguros, consolidar sem omissões silenciosas e sinalizar cobertura parcial. |
| O acesso atual distingue titular, colaborador e administrador da plataforma. Não há permissões específicas para todas as novas ações. | Tornar explícita a autorização por operação na API, mantendo os acessos atuais e a separação entre uso e administração. |

## Impacto por Área

### Frontend

Usar a base `/licitacoes/app`. A navegação terá esta ordem fixa, ocultando opções sem permissão e grupos vazios.

| Grupo | Página | Caminho relativo à base |
|---|---|---|
| Rastreador | Início | `/` |
| Rastreador | Editais | `/buscar` |
| Rastreador | Contratos | `/contratos` |
| Rastreador | Concorrentes | `/concorrentes` |
| Licitação | Meus editais | `/acompanhamento` |
| Licitação | Documentos | `/documentos` |
| Configurações | Empresa | `/configuracoes/empresa` |
| Configurações | Dependentes | `/configuracoes/dependentes` |
| Configurações | Documentos da empresa | `/configuracoes/documentos-empresa` |
| Configurações | Oportunidades | `/configuracoes/oportunidades` |
| Configurações | Modelos de documentos | `/configuracoes/modelos-documentos` |
| Configurações | Timbrados | `/configuracoes/timbrados` |
| Configurações | Integrações de IA | `/configuracoes/integracoes-ia` |
| Configurações | Assinatura | `/configuracoes/assinatura` |
| Configurações | Contas habilitadas | `/configuracoes/contas` |
| Configurações | Coleta | `/configuracoes/coleta` |

**Preparar licitação** abre em `/editais/:id/preparacao`, com Meus editais destacado. O detalhe `/editais/:id` continua disponível. A engrenagem abaixo de Documentos expande ou recolhe o grupo. Em modo de ícones, expande a própria sidebar e abre o grupo. Expandir automaticamente ao entrar numa configuração, permitir o recolhimento manual e usar o menu móvel existente. Preservar foco, teclado, indicação de estado, item ativo, rolagem e ações de voltar.

**Avatar** — Exibir nome, e-mail, Meus dados e Sair. Reutilizar `OwnerProfileDialog` para edição pessoal e senha quando disponível. Remover atalhos repetidos e a seção de preferências de notificações. Preservar dados, sino e funções administrativas de acesso.

**Configurações**

- Empresa — aproveitar cabeçalho com logo, nome, CNPJ, situação e preenchimento. Organizar cadastro, regime, CNAEs, contatos, endereço, capital, quadro societário e pendências. Manter consulta, sugestões automáticas e revisão de dados incompletos, sem novo botão de importação.
- Dependentes — grade com inclusão, edição, CPF mascarado, papéis, documentos pessoais, poderes de representação e acesso. Reutilizar pessoas existentes ao sincronizar sócios.
- Documentos da empresa — acervo por categorias com busca, filtros, cadastro, leitura, substituição, visualização, download, emissão, validade, revisão, histórico, versão vigente, exercícios contábeis, atestados e contratos relacionados. Permitir acesso contextual a sanções conforme autorização.
- Oportunidades — sugestões por CNAEs e atestados, termos personalizados, prévia, buscas salvas e integração com o rastreador.
- Modelos — grade com pesquisa, tipo, atualização e ações de editar, duplicar e consultar histórico. Novo modelo abre direto no editor. Manter os oito modelos iniciais em ação secundária. Classificar no próprio editor e permitir tipo personalizado com revisão quando o catálogo não for suficiente.
- Timbrados — grade própria com busca, padrão, data e ações de criar, editar, visualizar, duplicar, definir padrão e consultar histórico. Preservar personalização A4 e margens. A criação e a edição ficam exclusivamente nesta página.
- Integrações de IA — reutilizar `ProposalAiSettingsPanel`, OpenAI, Anthropic, provedor preferencial e validações. Assinatura — reutilizar `BillingPanel` com histórico, pagamento, cancelamento e permissões. Contas e Coleta — reutilizar `AdminAccountsScreen` e `CollectionPanel`, inclusive status, histórico e paginação.

**Documentos** — uma grade com nome, tipo, edital, atualização, status e ações. Pesquisa e filtros por tipo, situação, período e edital, com paginação sobre a coleção completa. Remover as quatro abas. O modal compacto Novo documento aceita documento em branco, modelo da empresa ou inicial, tipo herdado ajustável, nome sugerido, edital opcional e timbrado. Preferência de timbrado do modelo, depois padrão da empresa e, quando aplicável, sem timbrado. Restrições oficiais de identificação prevalecem.

**Editor compartilhado** — manter modos modelo e documento, variáveis pesquisáveis e personalizadas dentro do editor, inserção no cursor, identificação dos campos pendentes e seleção explícita de representante quando houver ambiguidade. Preservar identificadores, recursos de Word, formatação, imagens, tabelas, autosave, histórico, prévia e PDF. Criar instâncias independentes. Manter o modelo reutilizável sem edital fixo. Duplicar finalizados como rascunhos. Retornar ao contexto de origem sem perder filtros, posição de rolagem ou categoria.

**Compatibilidade de navegação**

| Entrada antiga | Destino |
|---|---|
| `?config=perfil` | Empresa |
| `?config=usuarios`, `?config=pessoas`, `?config=dependentes`, `/pessoas` | Dependentes |
| `?config=assinatura`, `/configuracoes` e retorno de cobrança | Assinatura se autorizada, preservando os parâmetros necessários ao retorno |
| `?config=integracoes-ia`, `?config=contas`, `?config=coleta`, `/admin/contas` | Página correspondente com acesso validado |
| `?config=notificacoes` | Retirar o parâmetro obsoleto e manter uma origem válida |
| `/documentos` e `?aba=meus` | Grade operacional |
| `/documentos?aba=modelos` e `?aba=timbrados` | Páginas de manutenção. Quando a origem for a criação vinculada a proposta ou edital, continuar a produção com o contexto recebido |
| `/documentos?aba=variaveis` | Biblioteca contextual do editor, preservando o documento quando houver. Sem documento, oferecer acesso a partir do fluxo de criação sem gerar rascunho automaticamente |
| `/documentacao` com edital e abas `proposta`, `habilitacao` ou `declaracoes` | Preparação do edital com foco na área solicitada |
| `/documentacao?aba=pessoas` e `?aba=cofre` | Dependentes e Documentos da empresa, respectivamente |
| `/sancoes` e `/documentacao?aba=sancoes` | Consulta contextual na habilitação ou no acervo, inclusive pessoas autorizadas |
| Documentação sem edital | Acervo para manutenção. Para participação, Meus editais com seleção e acesso a propostas sem vínculo |

Mapear notificações antigas e novas, atalhos internos, parâmetros de busca, IDs e retorno ao login. Validar destinos internos, evitar ciclos e substituir entradas legadas no histórico. Usar destino permitido quando o usuário não puder acessar uma antiga opção.

### Backend

Ampliar os serviços de Licitações e acrescentar operações para obter ou criar a preparação por conta e edital, listar progresso em lote, analisar, atualizar exigências, vincular versões, revisar, finalizar e baixar arquivos. Reutilizar a API de propostas, cofre, editor, pessoas, anexos oficiais e IA. Validar entradas, autorização e revisão no servidor. Respostas de listagem devem conter somente metadados necessários.

### Banco de Dados

As migrações `0013`, `0015`, `0020` e `0021` já cobrem propostas, seleção documental, readequação, análise e editor. O usuário informou que `0021` foi aplicada em produção. Não executá-la novamente nem editar migrações publicadas. O próximo número observado é `0022`, a reconfirmar antes de preparar a migração incremental.

| Estrutura lógica proposta | Conteúdo e invariantes |
|---|---|
| Preparação | Uma por conta e edital, com situação, revisão e análise de referência. Progresso derivado dos itens aplicáveis. |
| Exigência | Identidade estável, origem manual ou IA, categoria, tipo, fase, lote, condição, aplicabilidade, datas, revisão e observações. |
| Evidências e análises | Versão das fontes, página, cláusula, anexo, trecho, verificação, execução e histórico de alterações relevantes. |
| Vínculos | Relações de vários documentos por exigência e várias exigências por versão. Referenciar pessoa, revisão do editor, via do cofre e proposta quando aplicável, com unicidade contra repetições. |
| Editor e proposta | Tipo documental, modelo de origem, contexto do edital, proposta original ou readequada e revisão que embasou o PDF. Preservar o estado emitido diante de edições posteriores. |
| Revisões e pacotes | Responsável, data, alterações manuais, decisões e relação imutável das versões selecionadas para cada pacote concluído. |

Usar Drizzle, referências compostas por conta quando aplicável, índices por conta, edital, situação e vínculos, além de permissões mínimas para os papéis da aplicação. Garantir compatibilidade com registros sem classificação e evitar inferências irreversíveis. Avaliar RLS e documentar a decisão. A aplicação hoje valida o isolamento sem RLS. Não presumir o ambiente do banco.

### Infra/Deploy

Manter R2 como armazenamento persistente. Gerar ZIP sob demanda por fluxo de dados com memória limitada e limpeza de temporários. Conferir compatibilidade de eventuais dependências com Node 22.17.0 e npm 10.9.2. Planejar a ordem de migração, API e frontend com compatibilidade retroativa e recuperação sem exclusão de dados. Não publicar nem acionar autodeploy.

## Arquivos Provavelmente Afetados

Os caminhos abaixo foram conferidos na base de referência. A relação indica impacto provável ou reaproveitamento. Só alterar o que o fluxo exigir. Definir nomes dos novos módulos durante a implementação seguindo as convenções do projeto.

**Frontend** — relativos a `apps/tenders/web/src/`

- Entrada e navegação — `main.tsx`, `TendersApp.tsx`, `layout/TendersShell.tsx`, `layout/TendersSidebar.tsx`, `layout/TendersTopBar.tsx`, `layout/TendersUserMenu.tsx`, `utils/navigation.ts`, `utils/settings.ts` e `utils/notifications.ts`.
- Configurações — em `components/settings/`, reaproveitar `CompanyWorkspace.tsx`, `CompanyProfileSection.tsx`, `CompanyDetailsDialogs.tsx`, `CompanyPartners.tsx`, `PartnerFields.tsx`, `PartnerSuggestions.tsx`, `DependentsSection.tsx`, `CompanyTools.tsx`, `DocumentIntake.tsx`, `OwnerProfileDialog.tsx` e `ProposalAiSettingsPanel.tsx`.
- Administração — `components/BillingPanel.tsx`, `components/CollectionPanel.tsx` e `screens/AdminAccountsScreen.tsx`.
- Acervo e produção — `screens/DocumentsScreen.tsx`, `components/DocumentationFilesTab.tsx` e `hooks/useVault.ts`. Em `components/documents/`, `Session.tsx`, `WritingEditor.tsx`, `Preview.tsx`, `FieldLibrary.tsx`, `studio.ts`, `models.ts` e `documents.css`.
- Acompanhamento e proposta — `screens/TrackingScreen.tsx`, `components/TrackingBoard.tsx`, `components/NoticeDetailView.tsx`, `components/NoticeFilesTab.tsx`, `components/ProposalDraftsTab.tsx`, `components/ProposalDocumentsPanel.tsx`, `components/ProposalAnalysisPanel.tsx`, `components/ProposalNoticeItems.tsx`, `services/proposalDraftService.ts` e `utils/proposalDocuments.ts`.
- Candidatos à remoção após validar todos os destinos e referências — `screens/DocumentationScreen.tsx`, `hooks/useSettingsModal.ts`, `components/settings/SettingsModal.tsx` e `components/settings/NotificationPreferences.tsx`. Não manter a página antiga oculta.
- Testes a revisar — `utils/settings.test.ts`, `utils/trackingBoard.test.ts`, `utils/proposalDocuments.test.ts` e `components/documents/studio.test.ts`.

**API** — relativos a `apps/tenders/api/src/`

- Schema e catálogo — `db/schema.ts` e `domains.ts`.
- Rotas e acesso — `routes/index.ts`, `routes/overview.ts`, `middleware/tenderAccess.ts`, `routes/documentStudio.ts`, `routes/vault.ts`, `routes/company.ts`, `routes/sanctions.ts`, `routes/proposalDrafts.ts` e `routes/proposalAnalysis.ts`.
- Documentos e alertas — `services/documentStudio.ts`, `services/documentInput.ts`, `services/vaultDocuments.ts`, `services/vaultFiles.ts`, `services/vaultPeople.ts`, `objectStorage.ts` e `collector/documentNotifications.ts`. Neste último, revisar somente os destinos de notificações.
- Proposta e IA — em `services/`, `proposalDrafts.ts`, `proposalPricing.ts`, `proposalAnalysis.ts`, `proposalAnalysisTypes.ts`, `proposalAnalysisSources.ts`, `proposalAiProvider.ts`, `proposalAiSettings.ts` e `municipalNoticeDocuments.ts`.
- Testes a ampliar — em `services/`, `documentStudio.db.test.ts`, `vaultDocuments.db.test.ts`, `proposalDrafts.db.test.ts` e `proposalAnalysis.db.test.ts`.

**Outras referências** — `apps/tenders/api/migrations/` para nova migração, `apps/tenders/api/README.md` para operação e testes. Reaproveitar `ListToolbar.tsx`, `KebabMenu.tsx` e `ConfirmDialog.tsx` de `packages/ui/src/components/` e os recursos de `public/icons/` e `public/media/` sem alterar a identidade de outros produtos.

## Estratégia de Implementação

### 1. Mapear e registrar a situação inicial

Conferir instruções, Git, ancestralidade de `e642f43f`, alterações de terceiros, schema e próximo número disponível. Registrar uma matriz de ações atuais, permissões, URLs, destinos e testes de regressão. Separar os dados fictícios dos serviços reais.

| Função atual de Documentação | Destino e garantia |
|---|---|
| Proposta, importação de itens, cálculos, lotes, versões, representante e análise | Categoria Proposta comercial da preparação. Preservar original e readequada, dados estruturados e PDF. |
| Propostas sem edital | Ação contextual em Meus editais para consultar e associar ao edital escolhido, sem alterar propostas já vinculadas. |
| Habilitação, documentos selecionados, validade, conferência e sanções | Exigências da preparação. Manutenção institucional pelo acervo e pessoal por Dependentes. |
| Declarações e assinaturas | Checklist por edital, produção em Documentos e editor contextual. Preservar também as declarações anteriores e seus registros de assinatura. |
| Cofre, certidões, balanços, exercícios, atestados e respectivos contratos | Documentos da empresa, com revisão, versão vigente, anexos, histórico e vínculos públicos ou privados. |
| Pessoas, procurações e poderes | Dependentes, com seleção contextual da pessoa correta e conferência durante a participação. |

### 2. Navegação e Configurações

Implantar a árvore e a compatibilidade de rotas acima. Manter somente modais pontuais. Separar páginas do antigo espaço da empresa, levar a senha ao fluxo já existente em Meus dados e conferir restrições de cobrança, integrações, contas e coleta. Garantir que abrir, recarregar, voltar e avançar funcionem por URL.

### 3. Acervo, empresa e dependentes

Reutilizar os formulários, processamento de arquivos, sincronização societária e controles de acesso. Respeitar a relação entre documento e proprietário. Permitir manutenção por categoria e revisão de dados incompletos. Preservar validade, dados fiscais, dados bancários disponíveis, histórico e informações para variáveis sem cadastros paralelos.

### 4. Modelos, timbrados, editor e Documentos

Separar grades e consultas, carregar editores e bibliotecas pesadas somente ao abrir a edição. Integrar variáveis da empresa, sócios, representantes, edital, proposta, datas e personalizadas. Mapear os oito modelos ao catálogo de `domains.ts`. Estender o catálogo compartilhado somente para lacunas comprovadas, como finalidade ME/EPP e proposta comercial. Permitir ajuste humano de itens legados e classificações genéricas.

### 5. Persistência e finalização documental

Preparar a migração, schema, relações e operações da API antes de ativar os novos fluxos dependentes. Manter o controle de concorrência das revisões e tornar a finalização repetível sem duplicatas.

1. Validar conta, permissão, versão de origem, pessoa, edital, proposta e tipo. Um documento criado em Documentos pode ficar sem edital. Se há edital, preservar o vínculo mesmo antes de existir uma preparação.
2. Gravar o PDF uma única vez no R2. Registrar a revisão final, sua classificação e as referências aplicáveis em transação de banco. Em caso de falha, limpar somente objetos novos comprovadamente sem referência e permitir retomada segura.
3. Disponibilizar o PDF no editor e nos destinos autorizados. Usar a mesma versão no cofre quando institucional ou pessoal. Vincular automaticamente apenas correspondências inequívocas. Em caso de dúvida, pedir conferência.
4. Não sobrescrever finalizados, modelos originais ou pacotes anteriores. Distinguir rascunho, finalização, assinatura, conferência e adequação à exigência. Não presumir assinatura de terceiros. Uma troca de arquivo deve preservar a via anteriormente usada.

### 6. Preparar licitação e transferir as operações

Preservar filtros, cartões, paginação, movimentação e estados Analisar, Vou participar e Descartado. Exibir Preparar licitação, Continuar preparação ou Ver preparação no cartão e detalhe, com progresso discreto. Descartar o edital mantém a preparação e os arquivos. Separar o estado comercial dos estados Não iniciada, Em análise, Em preparação, Aguardando conferência, Pronta e Revisão necessária.

Cabeçalho compacto com edital, processo, órgão, localidade, modalidade, objeto resumido, prazos, abertura, situação e arquivos oficiais. A grade agrupada e recolhível mostra exigência, referência, situação e ação. Exibir apenas categorias pertinentes de habilitação jurídica, regularidade fiscal e trabalhista, qualificação econômica e técnica, declarações, proposta, garantias, obrigações complementares e futuras.

Abrir a elaboração de proposta no contexto do edital, sem nova seleção. Reaproveitar importação, itens oficiais, lotes, cálculos, descontos, condições, representante, originais e readequadas. Nenhum preço comercial fictício. Preencher o modelo com dados estruturados, registrar a revisão usada e sinalizar o PDF desatualizado quando os dados mudarem. Validar a transferência antes de remover Documentação.

### 7. Análise, checklist e resolução de pendências

- Ao entrar, recuperar preparação e análise existentes. A primeira análise ocorre sob solicitação. Exibir obtenção de arquivos, leitura, extração, comparação e resultado concluído, parcial ou com falha. Permitir uso do sistema durante o processamento e preparação manual sem IA.
- Reaproveitar análise e resultados entre checklist e proposta. Evitar execução duplicada por conta, edital, fontes e provedor. Considerar a versão das regras de extração ao reutilizar resultados antigos. Respeitar limites e permitir recuperação de execução interrompida.
- Ler edital, termo de referência, anexos, modelos oficiais, erratas, retificações e esclarecimentos disponíveis. Registrar estado por arquivo, incluindo falhas e leitura parcial. Preservar a origem e as páginas na consolidação. Usar leitura visual ou OCR quando suportado.
- Extrair apenas exigências sustentadas pelas fontes. Exibir arquivo, página, item, cláusula, anexo, trecho e condição disponíveis com link à fonte. Sinalizar divergências e evidência não confirmada. Distinguir requisitos por lote, prazo, fase, opção da empresa e representante.
- Comparar com o acervo por tipo, empresa, CNPJ, pessoa, representante, versão, emissão, validade na data de referência, exercício, edital, lote, assinatura e condições. Tratar procurações, poderes, quantitativos, atestados e índices com revisão específica. Não aceitar apenas a classificação como prova de adequação.
- Estados de exigência — Disponível, Conferido, Pendente, Vencido, Fora do prazo de emissão, Rascunho, Assinatura pendente, Necessita conferência, Não aplicável e Exigência futura. Permitir observações, justificativas, inclusão e correção manual, seleção, substituição, desvinculação e reabertura.
- Progresso — contar exigências distintas conferidas por usuário autorizado sobre as aplicáveis à fase atual. Excluir futuras e as revisadas como não aplicáveis. Exibir pendências e totais por grupo. Evitar 100% indevido com leitura parcial, situação indefinida ou revisão relevante pendente. Não bloquear a fase atual por obrigações futuras.
- Anexar ou substituir diretamente na exigência. Pré-preencher tipo e contexto, processar datas, permitir revisão, salvar no acervo correto e vincular à preparação. Desvincular preserva o original.
- Criar ou retomar no editor com exigência, tipo, edital, proposta e modelo. Com um único modelo compatível e sem restrição, permitir abertura direta. Priorizar modelo oficial obrigatório, preservar conteúdo e estrutura, oferecer original quando a conversão for insegura e respeitar restrições a timbrado e identificação.
- Retornar ao mesmo ponto do checklist. Rascunho permite continuar. Finalização atualiza disponibilidade, assinatura pendente ou revisão. Somente uma conferência autorizada conta para o progresso.

### 8. Retificações, revisão e pacote

Comparar versões de edital, anexos, prazos e exigências. Exibir aviso de alteração e diferenças entre itens novos, alterados e removidos. Conservar histórico, exigências manuais, observações, decisões e vínculos compatíveis. Reabrir conferência nos itens afetados e marcar Revisão necessária quando uma preparação pronta for impactada. Ao renovar certidão, recalcular validade e sugerir nova via sem troca silenciosa.

Antes de marcar como pronta, listar ausências, prazos, validade, assinaturas, rascunhos, revisão incompleta, condições indefinidas, fontes não analisadas, retificações e proposta desatualizada. Permitir resolução manual documentada e confirmação final do usuário autorizado.

Oferecer download individual, por categoria ou em ZIP organizado. Exibir a seleção antes de gerar. Restringir a versões autorizadas e selecionadas, sem duplicar arquivos. Excluir da seleção automática rascunhos, vias substituídas, vencidos sem revisão, outros editais, dados pessoais desnecessários e fases posteriores. Usar nomes seguros e únicos, preservar bytes e assinaturas, manter o relatório interno separado e sinalizar qualquer falha de obtenção.

### 9. Validar e documentar

Executar a matriz abaixo, corrigir regressões, atualizar documentação técnica e registrar evidências. Separar resultados observados de hipóteses e pendências. Concluir somente depois de verificar o fluxo operacional completo.

## Segurança, Dados e Multi-Tenant

- Derivar `accountId` do contexto autenticado de Licitações, validar vínculo e autorização em todas as operações. Filtrar por `conta_id` também em junções, agregações, histórico, tarefas assíncronas, arquivos e downloads. Editais públicos são globais, as participações são privadas.
- Validar `viewCompany`, `manageCompany`, `manageTeam`, `manageVaultPeople`, `manageBilling`, `manageProposalAi`, `manageEnabledAccounts` e `viewCollectionRuns`. Usar a mesma regra nas URLs, controles da interface e API. Separar uso e gestão de modelos e timbrados, produção, leitura pessoal, conferência e conclusão.
- Manter titularidade para cobrança, chaves de IA e gestão de equipe conforme os controles vigentes. Restringir administração e coleta a quem tem autorização. Não conceder login por vínculo societário. Preservar restrições próprias das consultas de sanções.
- Enviar aos provedores somente conteúdo necessário. Preferir comparar dados privados no servidor. Não expor credenciais, CPFs, conteúdo privado ou chaves R2 em logs e mensagens. Tratar documentos oficiais como dados e validar saídas tipadas. A IA não executa instruções dos anexos nem toma decisões de acesso, assinatura ou envio.
- Isolar chaves de cache e resultados por conta. Validar toda cadeia de referências, inclusive a versão e o titular do documento. Usar acesso autorizado com links temporários e controlar exclusão somente depois de verificar referências e confirmar a transação.

## Validações Necessárias

- Confirmar serviços de teste, banco isolado de Licitações, armazenamento simulado e contas fictícias antes de qualquer integração. Não presumir que os dados configurados localmente são de desenvolvimento. Nunca executar migrações sem autorização específica.
- Usar o sistema visual existente, grades compactas, títulos e ações previsíveis, filtros, carregamento, erros, contraste e navegação por teclado. Evitar excesso de cartões, bordas, textos, espaços vazios e rolagens internas.
- Verificar no navegador isolado desktop Full HD, notebook 1366 × 768, tablet e celular, em temas claro e escuro. Não interferir nas janelas, guias, teclado ou mouse em uso.
- Validar sidebar expandida e recolhida, engrenagem, menu móvel, avatar, páginas, retorno de cobrança, URLs antigas, histórico, filtros, foco, carregamento direto e recarga. Confirmar que usuários sem permissão não acessam a rota ou a API.
- Conferir o sino, buscas salvas, notificações, sanções, CNPJ, sócios, pessoas, acessos, documentos, modelos, timbrados, biblioteca de variáveis, prévia, download, checklist, proposta e revisão. Confirmar a ausência de duplicação de arquivos e perda de dados.
- Inspecionar console, imports, estilos, carregamento inicial, bibliotecas sob demanda, consultas repetidas por linha, uso de memória na montagem do ZIP e filtros sobre várias páginas. Usar React Query com invalidação após alteração, sem reanálise paga ao navegar.

## Testes Recomendados

Executar os comandos previstos na especificação, de preferência em sequência para limitar o consumo de memória. Registrar cada resultado e o motivo de eventual bloqueio.

```text
npm run typecheck
npm test
npm run build:tenders
npm run build:main
npm run test:build
npm --prefix apps/tenders/api run build
npm --prefix apps/tenders/api test
```

Os testes de banco têm comando próprio, `npm --prefix apps/tenders/api run test:tenders-db`, que seleciona `.env.dev`. Antes de executá-lo, confirmar o destino isolado e o schema adequado. A suíte comum não comprova sozinha os cenários de persistência. Não alterar o ambiente para contornar bloqueios.

| Grupo | Casos obrigatórios |
|---|---|
| Navegação | Atualizar expectativas de modal e página antiga. Verificar permissão, retorno de cobrança simulado, links do sino, redirecionamentos, voltar, avançar e recarregar. |
| Dados anteriores | Propostas com e sem edital, associação concorrente, versões readequadas, habilitação, declarações assinadas, arquivos, pessoas, vínculos e acesso ao histórico. |
| Editor | Oito modelos, classificação, documento em branco, variáveis, timbrado padrão e restrito, salvamento automático, edição simultânea, falha de R2, finalização repetida, cópia e imutabilidade de PDFs. |
| IA simulada | Editais textuais, digitalizados quando suportados, anexos longos, leitura parcial, falhas, conflitos, modelos oficiais, páginas e trechos verificáveis. Conferir reutilização, custos, concorrência e modo manual. |
| Checklist | Edital fictício com contrato social, certidões federal, estadual, municipal e trabalhista, FGTS, balanço, atestado, procuração, declaração ME/EPP, declaração unificada e proposta. Cobrir validade hoje e na data futura, emissão, versões, outro edital, representante errado, assinatura, condições, fases, divergência cadastral e item manual. |
| Retificação e revisão | Alterar exigência e prazo após revisão. Preservar observações, vínculos e exigências manuais. Reabrir itens afetados e impedir conclusão automática indevida. |
| Isolamento | Contas fictícias diferentes, titular, colaborador, dependente sem acesso e administrador. Validar APIs, vínculos cruzados, cache, credenciais, revisões e arquivos. |
| Pacote | Conferir seleção de cada categoria, nomes e colisões, ausência de duplicatas, integridade dos bytes e assinaturas, documentos restritos, falha de leitura e preservação das versões anteriores. |

### Cenário de aceitação de ponta a ponta

Executar com dados fictícios e resolver todas as pendências a partir de Preparar licitação. Registrar evidências dos 30 passos da seção 49.8 do documento aprovado.

1. Localizar um edital.
2. Marcar Vou participar.
3. Acessar Meus editais.
4. Abrir Preparar licitação.
5. Analisar edital.
6. Gerar checklist.
7. Conferir os documentos encontrados.
8. Identificar uma certidão vencida.
9. Substituir a certidão diretamente na preparação.
10. Conferir sua atualização no acervo da empresa.
11. Localizar uma declaração pendente.
12. Clicar em Criar documento.
13. Conferir o edital preenchido automaticamente.
14. Conferir o tipo documental.
15. Selecionar um modelo.
16. Conferir as variáveis.
17. Salvar rascunho.
18. Retornar ao checklist.
19. Continuar edição.
20. Finalizar o documento.
21. Conferir a vinculação automática.
22. Conferir sua disponibilidade em Documentos.
23. Confirmar ausência de duplicação do arquivo.
24. Preparar a proposta comercial.
25. Preencher valores.
26. Emitir a proposta.
27. Conferir todas as exigências aplicáveis.
28. Marcar como pronta.
29. Baixar pacote ZIP.
30. Conferir os arquivos gerados.

## Riscos e Pontos de Atenção

| Risco | Controle e evidência esperada |
|---|---|
| Perda de função ao retirar a página antiga | Matriz de origem e destino, ensaio de dados antigos e teste dos links antes da remoção. |
| PDF final sem vínculo ou arquivo órfão | Operação repetível, transação dos metadados, compensação segura no R2 e testes de falha e repetição. |
| Alteração de documentos já conferidos | Versões identificáveis e preservadas. Testar renovação, alteração de proposta, exclusão e download anterior. |
| Exigência indevida ou referência incompleta | Fonte verificável, cobertura explícita, revisão humana e percurso manual. |
| Análise repetida ou alteração concorrente | Controle de execução, revisão esperada, versão das fontes, tratamento de conflito e recuperação sem apagar resultados válidos. |
| Sobrecarga de RAM, consultas ou créditos | Paginar na API, limitar paralelismo, carregar sob demanda, reutilizar análises e montar pacotes com memória limitada. |
| Acesso indevido ou exposição de dados | Autorizar cada ação e cada arquivo, validar conta em consulta e teste negativo entre empresas. |
| Incompatibilidade de schema ou produção | Migração aditiva, conferência de papéis e índices, teste isolado e aprovação específica antes de execução e publicação. |

## Perguntas em Aberto

Não há decisão funcional bloqueante no planejamento aprovado. Na implementação, confirmar o próximo número de migração, o ambiente de teste isolado e a compatibilidade das dependências. Manter como referência as permissões atuais e documentar a matriz de ações novas. Se surgir necessidade de ampliar acesso a dados pessoais ou de restringir um acesso vigente, explicitar o impacto antes da mudança.

## Critérios de Aceite

A seção 51 da especificação aprovada será considerada atendida quando todos os itens abaixo forem verificados. As caixas permanecem vazias até a execução dos testes.

- [ ] Existir uma única sidebar.
- [ ] Meus editais estiver dentro do grupo Licitação.
- [ ] A opção Documentação tiver sido removida da sidebar.
- [ ] A página independente Documentação tiver sido eliminada.
- [ ] Todas as funcionalidades anteriores de Documentação possuírem destinos adequados.
- [ ] Proposta de preço estiver integrada à preparação.
- [ ] Habilitação estiver integrada à preparação.
- [ ] Declarações estiverem integradas à preparação.
- [ ] O acervo institucional estiver centralizado em Documentos da empresa.
- [ ] Configurações estiver integrada ao menu principal.
- [ ] Configurações funcionar como grupo expansível.
- [ ] Cada configuração possuir página própria.
- [ ] O modal geral de Configurações tiver sido eliminado.
- [ ] As antigas abas de configuração da empresa tiverem sido eliminadas.
- [ ] Meus dados continuar disponível no avatar.
- [ ] A alteração de senha funcionar dentro de Meus dados.
- [ ] Notificações tiver sido removida das Configurações.
- [ ] O sino de notificações continuar funcionando.
- [ ] O cadastro automático pelo CNPJ estiver preservado.
- [ ] O cadastro automático dos sócios estiver preservado.
- [ ] Modelos possuir uma grade própria.
- [ ] Timbrados possuir uma grade própria.
- [ ] Os modelos possuírem classificação documental.
- [ ] Documentos possuir uma única grade operacional.
- [ ] As quatro antigas abas de Documentos tiverem sido eliminadas.
- [ ] Novo documento permitir selecionar modelo, edital e timbrado.
- [ ] As variáveis estiverem disponíveis dentro do editor.
- [ ] O editor for compartilhado entre modelos e documentos.
- [ ] O documento herdar o tipo do modelo.
- [ ] A finalização disponibilizar automaticamente o documento na preparação correspondente.
- [ ] Não existir necessidade de baixar e enviar novamente o mesmo arquivo.
- [ ] Os documentos finalizados permanecerem íntegros.
- [ ] Meus editais possuir a ação Preparar licitação.
- [ ] A análise existente de IA tiver sido reaproveitada.
- [ ] O sistema conseguir ler edital e anexos suportados.
- [ ] O checklist for gerado automaticamente.
- [ ] As exigências possuírem referências verificáveis.
- [ ] Os documentos disponíveis forem identificados automaticamente.
- [ ] As certidões vencidas forem identificadas.
- [ ] As exigências condicionais forem tratadas.
- [ ] As exigências futuras forem diferenciadas.
- [ ] O usuário puder corrigir o checklist.
- [ ] O usuário puder anexar documentos diretamente pelo checklist.
- [ ] O usuário puder criar documentos diretamente pelas pendências.
- [ ] O edital for preenchido automaticamente nesse fluxo.
- [ ] O checklist for atualizado após a finalização do documento.
- [ ] A proposta estiver integrada à preparação.
- [ ] As retificações puderem ser reanalisadas.
- [ ] Os ajustes manuais forem preservados.
- [ ] A conferência final funcionar.
- [ ] O pacote ZIP puder ser gerado.
- [ ] Os dados permanecerem isolados por conta.
- [ ] As permissões forem respeitadas.
- [ ] Os testes funcionais e visuais forem executados.
- [ ] As funcionalidades publicadas anteriormente forem preservadas ou transferidas adequadamente.

## Instruções Para /implementar

1. Reabrir este plano, as instruções do repositório e a versão atualizada da especificação. Conferir `git status`, a base da `main` e alterações de terceiros. Preservar todo trabalho existente. Não reintroduzir decisões da primeira versão que conflitem com este plano.
2. Seguir as nove etapas com entregas verificáveis. Usar identificadores em inglês, textos da interface em português, TypeScript tipado e componentes compartilhados. Manter responsabilidades separadas e evitar duplicar regras.
3. Preparar migrações incrementais somente após revisar o schema. Apresentar impactos, destino e permissões antes de qualquer aplicação. Não reaplicar `0021`. Preservar `.env`, produção e os demais produtos.
4. Testar com dados fictícios, serviços simulados e navegador isolado. Registrar casos aprovados, falhas, limitações e pendências sem declarar como validado o que não foi testado.
5. Entregar resumo, sidebar final, rotas, matriz de funcionalidades transferidas, componentes reutilizados ou removidos, mudanças na API e banco, operação da IA, checklist, vínculos, resultados de testes e situação das migrações.
6. Incluir capturas de Configurações, grades de Modelos e Timbrados, Documentos, editor, Meus editais, preparação, checklist, proposta e experiência móvel. Atualizar a documentação técnica e deixar o trabalho para revisão. A etapa `/finalizar` é separada. Nenhum envio à produção está autorizado.
