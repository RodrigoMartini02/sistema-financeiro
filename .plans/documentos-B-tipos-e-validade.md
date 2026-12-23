# Plano: Documentos B — base de tipos, validade obrigatória e situação simplificada

## Origem

- Task/arquivo de origem: `.plans/tasks/documentos-B-tipos-e-validade.md` (índice: `.plans/tasks/documentos-00-indice.md`)
- Classificação: `fullstack` + `database` (duas migrations) + `infra/deploy` (coletor do PC)
- Depende de: task A em produção com a `0034` aplicada (commit `b8f6b497`).

## Resumo

Todo documento passa a ser tratado igual: um arquivo com emissão e vencimento. O tipo de documento fica só com **nome, página e grupo** (Empresa, Certidões, Contábeis, Pessoais); os tipos padrão do sistema são fixos em toda conta; a situação tem três estados (Válido, Vencendo a partir de 5 dias antes, Vencido) com contador de dias, mais "Sem arquivo"; um único aviso aos 5 dias.

## Escopo

### Dentro do escopo

- `tipo_documento`: sai `titular`, `exige_validade`, `validade_padrao_dias`, `substitui_anterior`, `por_exercicio`, `vincula_contrato`, `link_emissor`; entram `grupo` e `sistema`.
- Tipos padrão do sistema (cópia em cada conta, `sistema = true`, código fixo, sem edição nem arquivamento).
- `documento`: sai `revisar_em`; `emitido_em` e `valido_ate` obrigatórios; sem vencimento informado, o formulário sugere emissão + 60 dias.
- Situação com 3 estados + contador de dias + "Sem arquivo"; declarações mantêm "Assinatura registrada" e "Pendente".
- Aviso único `DOCUMENTO_VENCE_5D`, 5 dias antes do vencimento.
- Leitores dos atributos removidos: painel de exigências, regras de conferência, preparação, propostas, editor, área de arrastar, sugestões de busca.
- Duas migrations (`0035` aditiva e `0036` destrutiva) e documentação.

### Fora do escopo

- Colunas e visual da grade (task C), exceto o selo de situação com contador.
- Leitura automática das datas (task D).
- Lista de obrigatórios e bloqueio (task F).
- Remoção do vínculo atestado ↔ contrato e da seção de atestados em Contratos (task F).
- Papéis "Representante" e termo "dependente" (task E).

## Decisões confirmadas (Rodrigo, 23/12/2026)

1. **Grupo Pessoais = tipo de pessoa** (substitui `titular`): o documento exige pessoa e é privado (substitui `isPrivateDocument` por owner). **Grupo Contábeis pede exercício** (substitui `por_exercicio`). Exceção à diretriz "classificação só organiza", exigida pela task F.
2. **Tipos padrão como cópia por conta** com `sistema = true` (sem tabela global; FK `(conta_id, tipo)` e isolamento mantidos). Lista, todos na página `habilitacao`:

   | Código | Nome | Grupo |
   |---|---|---|
   | `CARTAO_CNPJ` | Cartão CNPJ | EMPRESA |
   | `CONTRATO_SOCIAL` | Contrato Social | EMPRESA |
   | `ALTERACAO_CONTRATUAL` | Alteração contratual | EMPRESA |
   | `BALANCO` | Balanço patrimonial | CONTABEIS |
   | `ATESTADO_CAPACIDADE` | Atestado de capacidade técnica | EMPRESA |
   | `DOCUMENTO_PESSOAL` | Documento pessoal | PESSOAIS |
   | `VINCULO_EMPRESA` | Vínculo com a empresa | PESSOAIS |
   | `CERTIFICACAO` | Certificação | PESSOAIS |
   | `PROCURACAO` | Procuração | PESSOAIS |

   Exemplos editáveis continuam: Proposta comercial, Declaração de ME/EPP, Orçamento. Sai o exemplo "Certidão Negativa de Débitos Federais" (contas que já o têm mantêm como tipo livre, grupo Certidões). Tipo livre com nome igual ao de um tipo padrão é renomeado para "<nome> — da conta" na `0035`.
3. **Vínculo atestado ↔ contrato fica até a F**, identificado pelo código `ATESTADO_CAPACIDADE` (também em `suggestedTerms`). Contrato comprobatório: documento de habilitação, grupo diferente de Pessoais, que não é o atestado.
4. **`substituido_em` explícito fica** (troca de arquivo de documento já usado em proposta/preparação/editor e reemissão de declaração). Sai o "vigente" calculado por `substitui_anterior`: vigente = sem `substituido_em`. Vias antigas só no histórico do documento, sem selo (inclusive nas declarações).
5. **Aviso `DOCUMENTO_VENCE_5D`**; `DOCUMENTO_VENCE_30D` e `DOCUMENTO_VENCE_7D` saem do código e do CHECK; avisos antigos desses tipos são apagados na `0036`.
6. **Grupo** só aparece no cadastro de tipos da página `habilitacao`; nas outras páginas grava `EMPRESA`.
7. **Datas obrigatórias em todo documento**, inclusive declarações e anexos da proposta. Documento emitido pelo editor grava emissão = hoje e vencimento = hoje + 60.

## Leitura de Contexto

Lidos: `AGENT.md`, `CLAUDE.md`, tasks 00, B, C, D, E (início) e F (escopo). Conferido no código (sobre `b8f6b497`):

- `migrations/0031_document_types.sql`: `tipo_documento` com PK `(conta_id, codigo)`, `ux_tipo_documento_nome (conta_id, lower(nome))`, CHECKs de página/titular/validade, 4 exemplos semeados, FK `documento_tipo_fkey (conta_id, tipo)`, grants a `fingerence_tenders_local`, `licitacoes_app` e `licitacoes_coletor`.
- `api/src/db/schema.ts`: `tenderDocumentTypes` (linhas ~433-459), `tenderDocuments` (~461-513, `reviewOn`, `supersededAt`, `accountingYear` com FK para `exercicio_contabil`).
- `api/src/domains.ts:192-290`: `DOCUMENT_OWNERS`, `DocumentTypeDefinition`, `DEFAULT_DOCUMENT_TYPES`, `DEFAULT_DOCUMENT_REVIEW_DAYS`, `isAccountingDocument`, `isPrivateDocument`; `TENDER_NOTIFICATION_TYPES` com `DOCUMENTO_VENCE_30D/7D`.
- `api/src/services/documentTypes.ts`: entrada zod com os 7 atributos, `seedDocumentTypes`, `listDocumentTypes` (semeia conta vazia), criar/editar/arquivar.
- `api/src/services/documentStatus.ts`: `DOCUMENT_WARNING_DAYS = 30`, `DOCUMENT_URGENT_DAYS = 7`, `expiryNoticeType`.
- `api/src/services/vaultDocuments.ts`: vigente por `latestOnly` (linhas ~150-155), `isCertificateType`/`isContractEvidenceType` (~272-280), owner PESSOA na criação (~303, ~389), troca de arquivo com nova via (~440-500).
- `api/src/services/vaultInput.ts:175-320`: `reviewOn`, `reviewDateWithoutValidity`, `validityRequired`, exercício por `isAccountingDocument`.
- `api/src/collector/documentNotifications.ts`: quatro faixas (30/15/7/1), lê `titular`, `substitui_anterior`, `revisar_em`; roda no coletor do PC.
- `api/src/services/documentStudio.ts:378-404`: documento do editor com `issuedOn` e sem validade; pessoa por `type.owner`.
- `api/src/services/preparationRules.ts:160-235`, `api/src/services/proposalDrafts.ts:72-153`, `api/src/routes/vault.ts`.
- Notificações: CHECK em `migrations/0006_vault.sql`; `services/notificationInbox.ts:40-43`; web `layout/NotificationsBell.tsx:42-43`, `utils/labels.ts:65-66`, `utils/notifications.ts:25-32`, `types.ts:642-643`.
- Web: `standing` em `components/DocumentationFilesTab.tsx` (Via anterior, revisão programada/em breve/atrasada, sem validade), `utils/vault.ts` (rótulos, `buildDocumentEntries`, erros de revisão), `utils/countdown.ts` (prazo de edital, base de estilo).

## Impacto por Área

### Frontend

Configurações → Tipos de documento; formulário do documento; selo de situação com contador na grade; área de arrastar; documentos da proposta; painel de exigências; preparação; sino de notificações.

### Backend

Serviço de tipos; cofre (entrada, criação, edição, listagem, vínculo de atestado); situação e avisos (coletor); preparação; propostas; editor.

### Banco de Dados

- `0035_document_groups.sql` (aditiva, antes do deploy da B):
  - `ALTER TABLE licitacoes.tipo_documento ADD grupo varchar(10) NOT NULL DEFAULT 'EMPRESA'` com CHECK (`EMPRESA`, `CERTIDOES`, `CONTABEIS`, `PESSOAIS`) e `ADD sistema boolean NOT NULL DEFAULT false`.
  - Preenche `grupo`: `titular = 'PESSOA'` → PESSOAIS; `por_exercicio` → CONTABEIS; `exige_validade` em habilitação → CERTIDOES; demais → EMPRESA.
  - Renomeia tipo livre cujo nome colida com um tipo padrão ("<nome> — da conta").
  - Insere os 9 tipos padrão em toda conta de `conta_habilitada` (`ON CONFLICT (conta_id, codigo) DO UPDATE SET sistema = true, nome, pagina, grupo`), preenchendo as colunas antigas com valores compatíveis com o código antigo (`titular` PESSOA nos Pessoais, `por_exercicio` no Balanço, `vincula_contrato` no Atestado).
  - Preenche datas faltantes: `emitido_em = coalesce(emitido_em, criado_em::date)`; `valido_ate = coalesce(valido_ate, revisar_em, emitido_em + 60)`.
  - Acrescenta `DOCUMENTO_VENCE_5D` ao CHECK de `notificacao.tipo` (mantendo os antigos).
- `0036_document_type_cleanup.sql` (destrutiva, depois do deploy da B e do coletor do PC):
  - Guarda: aborta se houver documento sem emissão ou vencimento.
  - `DROP` dos 7 atributos de `tipo_documento` (e dos CHECKs `tipo_documento_titular` e `tipo_documento_validade`) e de `documento.revisar_em`.
  - `ALTER COLUMN emitido_em SET NOT NULL`, `valido_ate SET NOT NULL`; CHECK `emitido_em <= valido_ate`.
  - Apaga notificações `DOCUMENTO_VENCE_30D/7D` e tira os dois tipos do CHECK.
- Sem RLS (o módulo não tem); tipos padrão continuam com `conta_id`. Grants por tabela cobrem as colunas novas.

### Infra/Deploy

Sequência: deploy da A → `0034` → `0035` → deploy da B (Render) → publicar o coletor novo no PC (`scripts/publish-collector-release.ps1`, com autorização) → `0036`. Cada migration só com confirmação explícita. Sem alteração de `.env` nem da Render.

## Arquivos Provavelmente Afetados

API (`apps/tenders/api`):

- `migrations/0035_document_groups.sql`, `migrations/0036_document_type_cleanup.sql` — criar
- `src/db/schema.ts`, `src/domains.ts`
- `src/services/documentTypes.ts`, `src/services/documentTypesTestSupport.ts`, `src/routes/documentTypes.ts`
- `src/services/documentStatus.ts`, `src/services/documentRecency.ts` (comentário)
- `src/services/vaultInput.ts`, `src/services/vaultDocuments.ts`, `src/routes/vault.ts`
- `src/collector/documentNotifications.ts`, `src/collector/runs.ts` (comentário)
- `src/services/notificationInbox.ts`
- `src/services/preparationRules.ts`, `src/services/preparations.ts`, `src/services/proposalDrafts.ts`
- `src/services/documentStudio.ts`
- testes: `documentTypes*.test.ts`, `documentStatus.test.ts`, `vaultInput.test.ts`, `vaultDocuments.db.test.ts`, `collector/documentNotifications*.test.ts`, `preparationRules*.test.ts`, `routes/routes.db.test.ts`, `documentCatalog.test.ts` e os que usarem os atributos (conferir com busca)
- `README.md`, `src/tenders.http`

Web (`apps/tenders/web/src`):

- `components/settings/DocumentTypesSettings.tsx`, `hooks/useDocumentTypes.ts`, `types.ts`
- `components/DocumentFormDialog.tsx`, `components/DocumentationFilesTab.tsx` (`standing`, `typeCategory`, `contractEvidenceType`, vínculo de atestado), `utils/vault.ts`
- `components/settings/DocumentIntake.tsx`, `utils/companyIntake.ts`, `utils/keywordSuggestions.ts`
- `utils/proposalDocuments.ts`, `components/ProposalDocumentsPanel.tsx`, `components/documents/RequirementsPanel.tsx`, `components/PreparationFiles.tsx`, `services/proposalDraftService.ts`
- `layout/NotificationsBell.tsx`, `utils/labels.ts`, `utils/notifications.ts`
- testes correspondentes (`*.test.ts`)

Outros: `apps/tenders/PREPARACAO.md`.

## Estratégia de Implementação

1. **Migrations** `0035` e `0036` (criar; não executar). Aplicar a `0035` no banco local só com confirmação, para os testes de banco.
2. **Domínio (API)**: `DocumentTypeDefinition = { id, name, page, group, system, archived }`; `DOCUMENT_GROUPS` com nomes de tela; `SYSTEM_DOCUMENT_TYPES` (tabela da decisão 2) e `DEFAULT_DOCUMENT_TYPES` (3 exemplos); `isPersonalDocumentType` (grupo PESSOAIS) e `isAccountingDocumentType` (grupo CONTABEIS) no lugar de `isPrivateDocument`/`isAccountingDocument`; `CERTIFICATE_TYPE = 'ATESTADO_CAPACIDADE'`; `DEFAULT_DOCUMENT_VALIDITY_DAYS = 60` no lugar de `DEFAULT_DOCUMENT_REVIEW_DAYS`; notificação `DOCUMENTO_VENCE_5D`.
3. **Schema Drizzle**: `tenderDocumentTypes` com `group` e `system`, sem os 7 atributos; `tenderDocuments` sem `reviewOn`, datas `notNull()`. (O código novo não referencia as colunas que a `0036` apaga.)
4. **Tipos (API)**: entrada zod `{ name, page, group }` (`group` só aceito diferente de EMPRESA em habilitação); `seedDocumentTypes` insere padrão + exemplos; editar/arquivar tipo `system` → 409 "Tipo padrão do sistema não pode ser alterado."; criar não usa códigos reservados (já `T` + hex).
5. **Situação e avisos**: `documentStatusOn` com `DOCUMENT_WARNING_DAYS = 5` e validade sempre presente; `expiryNoticeType` → `DOCUMENTO_VENCE_5D` quando `0 ≤ dias ≤ 5`; `documentNotifications`: vigente = sem `substituido_em`, sem faixas nem revisão, uma chave por documento e vencimento, destinatário pelo grupo PESSOAIS; `notificationInbox` com o tipo novo.
6. **Cofre (API)**: `vaultInput` exige emissão e vencimento (vencimento ≥ emissão), sem `reviewOn`, exercício só para Contábeis; `vaultDocuments`: vigente = sem `substituido_em`, pessoa obrigatória para Pessoais, atestado por código, contrato comprobatório pela regra da decisão 3; `documentStudio`: pessoa pelo grupo, vencimento = emissão + 60; `preparationRules`, `preparations`, `proposalDrafts`, `routes/vault.ts`: sem os atributos removidos (privado = Pessoais; especial = Pessoais, Contábeis ou atestado).
7. **Web — tipos e formulário**: `DocumentTypesSettings` com nome, página e grupo (grupo só em habilitação), tipos do sistema com selo "Padrão" e sem ações; `DocumentFormDialog`: emissão e vencimento obrigatórios, sugestão de + 60 ao preencher emissão sem vencimento, sem revisão nem link "Emitir", pessoa e exercício pelo grupo.
8. **Web — situação**: `standing` com Válido/Vencendo/Vencido + contador ("vence em N dias", "vence hoje", "vencido há N dias"), "Sem arquivo" nas linhas vazias, declarações com Assinatura registrada/Pendente; helper puro `documentCountdownLabel` em `utils/vault.ts` com teste; vias antigas só no histórico (inclusive declarações); `typeCategory` pelo grupo.
9. **Web — demais leitores**: `DocumentIntake`, `companyIntake`, `keywordSuggestions`, `proposalDocuments` (seleção do mais recente válido do tipo), `ProposalDocumentsPanel` (sem "renovar" por `latestOnly`, sem "Revisar em"), `RequirementsPanel`, `PreparationFiles`, `proposalDraftService`, sino/rótulos/notificações.
10. **Testes** atualizados e novos (situação de 5 dias, contador, aviso único, tipo do sistema bloqueado, datas obrigatórias, emissão + 60 do editor).
11. **Documentação**: README da API (tipos, grupos, padrão, situação, aviso, migrations e ordem), `PREPARACAO.md`, `tenders.http`.
12. **Validações e teste visual**.

## Segurança, Dados e Multi-Tenant

- Toda query de tipo continua filtrada por `conta_id`; tipos padrão são linhas da própria conta.
- Documento pessoal (grupo Pessoais): mesma regra de visibilidade de hoje (só quem pode ver documentos pessoais), agora pelo grupo.
- `0035` altera dados existentes de forma determinística (grupo, datas faltantes, renomeação em colisão); `0036` apaga colunas e notificações de aviso antigas, com guarda de datas. Nada executado sem confirmação; banco pode apontar para produção.
- Sem alteração de `.env`.

## Validações Necessárias

- `npm run typecheck` (cada workspace) e `npm --prefix apps/tenders/api run build`; erro preexistente `collector/logger.ts:71` relatado, sem erro novo.
- `npm test`, `npm --prefix apps/tenders/api test`, `npm --prefix apps/finance/api test`.
- `npm --prefix apps/tenders/api run test:tenders-db` no banco local, com confirmação (as 8 falhas preexistentes de `www.pncp.gov.br` e dono de tabela podem continuar; nenhuma nova).
- `npm run build:tenders` e `npm run build:main`.
- `0035` e `0036` aplicadas no banco local, só com confirmação (ida completa).
- Busca final: nenhuma leitura de `validityRequired`, `defaultValidityDays`, `latestOnly`, `linksContract`, `issuerUrl`, `reviewOn`, `owner` de tipo, `DOCUMENTO_VENCE_30D/7D`, `DEFAULT_DOCUMENT_REVIEW_DAYS`; `accountingYear` só como campo do documento.
- **Teste visual** (skill `/implementar`): Configurações → Tipos de documento (criar, editar, tipo padrão bloqueado); formulário do documento (datas obrigatórias, sugestão + 60, pessoa em Pessoais, exercício em Contábeis); grade de habilitação (selos e contador, Sem arquivo); área de arrastar; documentos da proposta e painel de exigências; sino de notificações; modo escuro e largura de celular.

## Testes Recomendados

- `documentStatus`: 6 dias válido; 5 a 0 vencendo; −1 vencido; aviso só entre 0 e 5.
- `documentTypes`: entrada só com nome/página/grupo; grupo fora de habilitação recusado; tipo `system` não edita nem arquiva; seed cria padrão e exemplos sem duplicar.
- `vaultInput`: sem emissão ou vencimento recusa; vencimento antes da emissão recusa; exercício só em Contábeis.
- `vaultDocuments` (banco): Pessoais exige pessoa da conta; dois documentos do mesmo tipo ficam ambos vigentes; troca de arquivo usado gera via antiga; atestado por código.
- `documentNotifications`: um aviso por documento aos 5 dias, sem repetir; nova validade avisa de novo; Pessoais só para o titular.
- `documentStudio`: documento do editor com vencimento = emissão + 60.
- Web: `documentCountdownLabel`, `standing`, `proposalDocuments` (mais recente válido), rótulos do sino.

## Riscos e Pontos de Atenção

- **Ordem de migrations, deploy e coletor do PC**: `0036` antes do deploy quebra a API; antes da publicação do coletor quebra a etapa de avisos no PC.
- **Tamanho**: ~30 arquivos de produção e muitos testes; implementar por etapas da estratégia, rodando typecheck a cada bloco.
- **Comportamento de preparação e propostas** muda (sem "vigente por tipo"): conferir seleção automática e conferência.
- **Colisão de nomes** de tipos padrão com tipos da Aether (tratada na `0035`).
- **Exceção à diretriz** "classificação só organiza" (decisão 1), documentada no README.

## Perguntas em Aberto

Nenhuma. As 7 decisões foram confirmadas com as recomendações.

## Critérios de Aceite

- Cadastro de tipo só com nome, página e grupo; tipos padrão aparecem em toda conta e não podem ser editados ou arquivados.
- Não é possível salvar documento sem emissão e vencimento; sem vencimento, o formulário sugere emissão + 60 dias; o editor grava emissão + 60.
- Situação mostra só Válido / Vencendo (≤ 5 dias) / Vencido / Sem arquivo, com contador de dias; declarações com Assinatura registrada / Pendente.
- Rotina diária gera um único aviso por documento, 5 dias antes do vencimento.
- Nenhum código lê os atributos removidos; typecheck, testes e builds passam; teste visual registrado.
- `0035` e `0036` criadas, com a ordem de aplicação documentada; nenhuma executada sem confirmação.

## Instruções Para /implementar

- Só começar depois de a task A estar em produção com a `0034` aplicada (confirmar com Rodrigo).
- Seguir a estratégia na ordem 1 → 12, com typecheck ao fim de cada bloco.
- Não executar `0035`/`0036` em nenhum banco sem confirmação; nunca em produção nesta etapa.
- Não alterar `.env`, Render nem publicar o coletor do PC sem autorização.
- Não fazer commit, push ou deploy (isso é do `/finalizar`, com confirmação).
- Fazer o teste visual antes do resumo final e relatar telas conferidas, problemas corrigidos e pendências.
