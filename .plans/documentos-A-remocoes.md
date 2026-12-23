# Plano: Documentos A — remoções (bloco duplicado, sanções e barra de progresso)

## Origem

- Task/arquivo de origem: `.plans/tasks/documentos-A-remocoes.md` (índice: `.plans/tasks/documentos-00-indice.md`)
- Classificação: `fullstack` + `database` + `documentação`

## Resumo

Só remoções, nada novo:

1. Aba Documentos → Documentos de habilitação: sai o painel `QualificationTools` (lista "Regularidade fiscal e trabalhista" com "Histórico (n)", consulta de sanções e "Habilitação econômico-financeira → Ver exercícios e certidão"). Fica a área de arrastar documentos acima da grade.
2. Sanções: removidas de todo o código de Licitações (web, API, coletor, domínio, schema, testes, documentação da API). `/sancoes` abre a aba de habilitação sem `area=sancoes`.
3. Configurações → Empresa: sai a barra "x% completo" e as seis regras. `suggestedTerms` continua, em arquivo renomeado.
4. Migration nova apaga `licitacoes.consulta_sancao` (vazia). Criada nesta etapa, executada só com confirmação e depois do deploy.

## Escopo

### Dentro do escopo

- Remover `QualificationTools`, `CompanyAccountingDocuments` e o componente `Renewals`; manter `DocumentIntake` (área de arrastar).
- Remover sanções: `components/Sanctions.tsx`, rotas, serviços, fonte do portal, `sanctions-probe`, `SANCTION_*`/`SanctionRecord`, `tenderSanctionChecks`, exclusão por pessoa em `vaultPeople`, testes, `tenders.http`, README e `PREPARACAO.md`. Parar de ler `PORTAL_TRANSPARENCIA_API_KEY` e `PORTAL_TRANSPARENCIA_REQUEST_INTERVAL_MS`.
- Migration `0034_drop_sanctions.sql`.
- Remover a barra de progresso (`Checklist`, `companyReadiness`, `fiscalCertificates`, `isPowerOfAttorney`, prop `canSeePeople`).
- Remover o código que ficar sem uso: `useAddVaultAccountingYear`, seção `accounting` e prop `year` do `DocumentationFilesTab`, importações órfãs.
- **Decisão 1 (confirmada):** renomear `utils/companyReadiness.ts` para `utils/keywordSuggestions.ts`, com só `suggestedTerms`.
- **Decisão 2 (confirmada):** remover a seção `accounting` e a prop `year` do `DocumentationFilesTab`.

### Fora do escopo

- Grade (task C), tipos e validade (task B), leitura automática (task D).
- `apps/site/src/screens/public/legalContent.ts` e `legalText.test.ts` (Termos e Privacidade ficam como estão).
- `.portal/plans/` e planos antigos em `.plans/` (histórico).
- `migrations/0007_sanctions.sql` (fica no histórico; não editar migration aplicada).
- Erro de tipos preexistente em `apps/tenders/api/src/collector/logger.ts:71`.
- Mover `DocumentIntake.tsx` para fora de `components/settings`.
- Rota da API de ano contábil e serviço `addVaultAccountingYear` (continuam: a área de arrastar usa).

## Leitura de Contexto

Lidos: `AGENT.md`, `CLAUDE.md`, a task e o índice. Conferidos no código (23/12/2026, sobre `aaf10bc0`):

- `web/src/screens/DocumentsScreen.tsx:72-77` renderiza `QualificationTools` na aba `habilitacao`, mantendo-o montado enquanto `intakePending` (seleção de arquivos não se perde ao trocar de aba).
- `web/src/components/settings/CompanyProfileSection.tsx:196-213` (`QualificationTools`): `DocumentIntake` (só `manageCompany`), `<Sanctions/>` e o bloco "Habilitação econômico-financeira" com diálogo `CompanyAccountingDocuments` (linhas 25-80).
- `web/src/components/settings/DocumentIntake.tsx:210-239`: `Renewals` usa `fiscalCertificates` de `companyReadiness`.
- `web/src/components/settings/CompanyWorkspace.tsx:17-85,145`: `Checklist` com `companyReadiness`; só aparece com `canManageCompany && canSeePeople`. `canSeePeople` vem de `SettingsScreen.tsx:34` e não tem outro uso.
- `web/src/utils/companyReadiness.ts`: `fiscalCertificates`, `isPowerOfAttorney`, `companyReadiness` (só a barra/Renewals) e `suggestedTerms` (usado por `CompanyKeywordSuggestions.tsx` e `companyIntake.test.ts`).
- `web/src/hooks/useVault.ts:89-92` `useAddVaultAccountingYear`: único uso em `CompanyAccountingDocuments`.
- `web/src/components/DocumentationFilesTab.tsx`: `section="accounting"` e `year` só usados por `CompanyAccountingDocuments` (outros usos: `qualification`/`proposal` em `DocumentsScreen`, `personal` em `CompanyPartners`, `contracts` em `ContractsScreen`).
- `web/src/utils/settings.ts:50-62` e `settings.test.ts:63`: `/sancoes` → `aba=habilitacao&area=sancoes`.
- API: `routes/sanctions.ts`, `routes/index.ts:26,74`, `routes/deps.ts:13,33-36,48,57`, `server.ts:15,37-38`, `services/sanction*.ts` (+ testes), `collector/sanctionProbe.ts` (+ teste), `collector/cli.ts` (linhas 5, 20, 54, 82, 136, 171, 222, 391-411, 479-510, 528-529), `cli.test.ts:237-257`, `domains.ts:336-372`, `db/schema.ts:42-43,557-590`, `services/vaultPeople.ts:4,287,317-321`.
- Testes com `sanctions`: `app.test.ts:27`, `services/proposalAnalysis.db.test.ts:53`, `routes/routes.db.test.ts:42-43,54,188,205,1572-~1690`.
- Docs: `api/README.md` (linhas ~25, 78, 93, 203-204, 247, 518, 539, 558, 569, 814-838, 1038-1040, 1197), `PREPARACAO.md:44,48`, `api/src/tenders.http:343-357`.
- Busca por `sanction|sanç|sancoes|PORTAL_TRANSPARENCIA`: único falso positivo é "Cansanção" em `api/src/data/ibge-municipalities.json`.
- Migrations: última é `0033_contract_job_kind.sql`; `consulta_sancao` só aparece na `0007`, sem permissões ao coletor.

## Impacto por Área

### Frontend

- Aba de habilitação: só área de arrastar (para quem tem `manageCompany`) e grade. Quem não tem `manageCompany` deixa de ver qualquer bloco abaixo da grade.
- Configurações → Empresa: banner sem o anel de progresso nem o diálogo "Conferência do cadastro".
- Links antigos `/sancoes` e `/documentacao?aba=sancoes` → `/documentos?aba=habilitacao`.
- Sugestões de palavras-chave da busca inalteradas.

### Backend

- Sem rotas `/sanctions` nem dependência `sanctions` em `TendersApiDeps`/`tendersApiDepsFromPool`.
- `updatePerson` deixa de apagar consultas de sanções ao trocar CPF.
- Coletor sem o comando `sanctions-probe`.

### Banco de Dados

- `0034_drop_sanctions.sql` apaga `licitacoes.consulta_sancao` (índices, constraints e FK vão junto). Aborta se houver linhas.
- Sem RLS envolvida (remoção de tabela). Isolamento por conta inalterado.

### Infra/Deploy

- Ordem obrigatória: commit → push (confirmação) → deploy na Render → migration em produção (confirmação) → Rodrigo retira `PORTAL_TRANSPARENCIA_API_KEY` (e `PORTAL_TRANSPARENCIA_REQUEST_INTERVAL_MS`, se existir) da Render.
- O coletor publicado no PC (`publish-collector-release.ps1`) com `sanctions-probe` não usa banco: sem impacto até a próxima publicação.

## Arquivos Provavelmente Afetados

Web (`apps/tenders/web/src`):

- `screens/DocumentsScreen.tsx` — editar
- `screens/SettingsScreen.tsx` — editar (tirar `canSeePeople`)
- `components/settings/CompanyProfileSection.tsx` — editar
- `components/settings/DocumentIntake.tsx` — editar
- `components/settings/CompanyWorkspace.tsx` — editar
- `components/DocumentationFilesTab.tsx` — editar
- `components/CompanyKeywordSuggestions.tsx` — editar (import)
- `components/Sanctions.tsx` — apagar
- `hooks/useVault.ts` — editar
- `utils/companyReadiness.ts` → `utils/keywordSuggestions.ts` — renomear e enxugar
- `utils/companyIntake.test.ts` — editar
- `utils/settings.ts`, `utils/settings.test.ts` — editar

API (`apps/tenders/api`):

- `src/routes/sanctions.ts` — apagar
- `src/services/sanctions.ts`, `sanctionSource.ts`, `sanctionInput.ts`, `sanctionStatus.ts` — apagar
- `src/services/sanctions.db.test.ts`, `sanctionSource.test.ts`, `sanctionInput.test.ts`, `sanctionStatus.test.ts` — apagar
- `src/collector/sanctionProbe.ts`, `sanctionProbe.test.ts` — apagar
- `src/routes/index.ts`, `src/routes/deps.ts`, `src/server.ts` — editar
- `src/collector/cli.ts`, `src/collector/cli.test.ts` — editar
- `src/domains.ts`, `src/db/schema.ts`, `src/services/vaultPeople.ts` — editar
- `src/app.test.ts`, `src/services/proposalAnalysis.db.test.ts`, `src/routes/routes.db.test.ts` — editar
- `src/tenders.http` — editar
- `migrations/0034_drop_sanctions.sql` — criar
- `README.md` — editar

Outros:

- `apps/tenders/PREPARACAO.md` — editar

## Estratégia de Implementação

1. **Aba de habilitação**
   - `DocumentIntake.tsx`: apagar `Renewals` e a linha `<Renewals … />`; remover imports órfãos (`fiscalCertificates`, `formatIsoDate`, `ExternalLink`, `FileCheck2`, `History`, `VaultDocument`). Trocar a prop `company` por `useCompanyProfile()` dentro do componente (retornar carregamento/erro enquanto não houver empresa), mantendo `onPending`, o aviso de `beforeunload` e o restante.
   - `CompanyProfileSection.tsx`: apagar `QualificationTools` e `CompanyAccountingDocuments`; remover imports órfãos (`Sanctions`, `FormEvent`, `Files`, `Dialog`, `Field`/`Input`/`Select`, `findDocumentType`, `isAccountingDocument`, `useDocumentTypes`, `useCompanyProfile`, `useAddVaultAccountingYear`, `useVaultDocuments`, `getBrasiliaTodayIso`, `DocumentationFilesTab`, `DocumentIntake` — conferir cada um contra o restante do arquivo).
   - `DocumentsScreen.tsx`: no lugar de `QualificationTools`, renderizar `<DocumentIntake onPending={setIntakePending} />` apenas com `access.permissions.manageCompany`, dentro de um contêiner com o mesmo contorno do `panelClass` atual, mantendo a condição `group === 'habilitacao' || intakePending` e o `hidden`.
   - `useVault.ts`: remover `useAddVaultAccountingYear` (e o import de `addVaultAccountingYear` se ficar órfão no hook).
   - `DocumentationFilesTab.tsx`: remover `'accounting'` de `DocumentSection`, do rótulo e de `sectionAccepts`; remover a prop `year` e os usos (linhas ~249, 284, 327, 410); `inProfile` passa a ser `section === 'personal'`.

2. **Barra de progresso**
   - `CompanyWorkspace.tsx`: apagar `Checklist`, a prop `canSeePeople` e imports órfãos (`useState`, `CheckCircle2`, `ChevronDown`, `CircleDashed`, `Dialog`, `useVaultDocuments`, `useVaultPeople`, `companyReadiness`, `useDocumentTypes`, `useCompanyRegistry`, `CompanyProfile` se órfão).
   - `SettingsScreen.tsx`: tirar `canSeePeople`.
   - Renomear `companyReadiness.ts` para `keywordSuggestions.ts` com só `suggestedTerms` (e imports necessários: `partnerNameKey`, tipos). Atualizar `CompanyKeywordSuggestions.tsx` e `companyIntake.test.ts` (remover as asserções de `companyReadiness`, manter as de `suggestedTerms`; ajustar o nome do teste).

3. **Sanções no web e link antigo**
   - Apagar `components/Sanctions.tsx`.
   - `settings.ts`: `/sancoes` vira só `aba=habilitacao`; remover a linha que define `area=sancoes`. `?aba=sancoes` em `/documentacao` também cai em `habilitacao`.
   - `settings.test.ts:63`: esperar `aba=habilitacao`; acrescentar caso para `/documentacao?aba=sancoes`.

4. **Sanções na API e no coletor**
   - Apagar os arquivos listados.
   - `routes/index.ts`: tirar import e `routes.use('/sanctions', …)`.
   - `routes/deps.ts`: tirar `SanctionSource`, o campo `sanctions`, o parâmetro de `tendersApiDepsFromPool` e as menções nos comentários.
   - `server.ts`: tirar `createPortalSanctionSourceFromEnv` e o comentário; chamar `tendersApiDepsFromPool(pool, contractStore, userFiles)`.
   - `collector/cli.ts`: tirar imports, o comentário de uso, `'sanctions-probe'` da lista, do tipo `CliCommand`, da ajuda, das opções aceitas, `parseSanctionsProbeOptions`, `runSanctionsProbe` e o despacho; ajustar `CommandWithoutRuntime`. `cli.test.ts`: apagar os dois testes de `sanctions-probe` e conferir se a lista de comandos/ajuda é verificada em outro teste.
   - `domains.ts`: apagar o bloco `SANCTION_BASES` … `SanctionRecord`.
   - `db/schema.ts`: apagar `tenderSanctionChecks` e os imports `SanctionBase`/`SanctionRecord`.
   - `vaultPeople.ts`: apagar o `delete(tenderSanctionChecks)` e o import; atualizar o comentário de `updatePerson`.
   - Testes: tirar `sanctions: null` de `app.test.ts` e `proposalAnalysis.db.test.ts`; em `routes.db.test.ts`, tirar imports, o 6º parâmetro de `withApi`, `sanctions` no objeto de deps e o teste "sanções por HTTP".

5. **Documentação**
   - `api/README.md`: lista de migrations (incluir `0034_drop_sanctions.sql`), árvore (`sanctionProbe.ts`, serviços), tabela de variáveis (`PORTAL_TRANSPARENCIA_*`), comando `sanctions-probe`, nota da `0007` sobre o coletor (registrar que a tabela foi apagada pela `0034`), seções de testes, seção "Documentação › Sanções", lista de rotas, trecho de Configurações (linha ~1197).
   - `PREPARACAO.md:44,48`: tirar a linha de sanções; manter `/sancoes` na lista de `legacyTarget` dizendo que abre a habilitação.
   - `tenders.http`: apagar os três blocos de sanções.

6. **Migration (criar, não executar)** — `apps/tenders/api/migrations/0034_drop_sanctions.sql`:
   - Cabeçalho no padrão: origem (este plano), motivo, que deve ser aplicada **depois** do deploy do código sem sanções, comandos do runner (`--banco local` e `--banco producao --confirmo`), aviso de não executar sem confirmação, sem `BEGIN/COMMIT`.
   - Guarda: bloco `DO $$ … $$` que lança exceção se `licitacoes.consulta_sancao` tiver alguma linha.
   - `DROP TABLE licitacoes.consulta_sancao;`

7. Validações (seção abaixo) e busca final por referências.

## Segurança, Dados e Multi-Tenant

- Nenhum dado de usuário perdido (tabela vazia em produção em 23/12/2026); a guarda da migration impede apagar se houver linhas.
- Nenhuma query nova; isolamento por conta inalterado. Remoção de tabela não exige avaliar RLS.
- Remove uma integração externa e a leitura de um segredo (`PORTAL_TRANSPARENCIA_API_KEY`).
- Nunca alterar `.env`. Nunca executar a migration sem confirmação explícita, nem no banco local. Antes de qualquer comando de banco, conferir o alvo (`.env.dev` pode apontar para produção).

## Validações Necessárias

- `npm run typecheck` (raiz + workspaces), conferindo a saída de cada workspace.
- `npm --prefix apps/tenders/api run build` (typecheck da API). Erro preexistente em `collector/logger.ts:71` é relatado, não corrigido; nenhum erro novo é aceito.
- `npm test` (raiz, inclui `scripts/frontBoundaries.test.ts`).
- `npm --prefix apps/tenders/api test` e `npm --prefix apps/finance/api test`.
- `npm --prefix apps/tenders/api run test:tenders-db`, só depois de confirmar que `.env.dev` aponta para o banco local.
- `npm run build:tenders` e `npm run build:main`.
- Busca final em `apps/tenders` por `sanction|sanç|sancao|sancoes|PORTAL_TRANSPARENCIA`: só podem sobrar `migrations/0007_sanctions.sql`, `migrations/0034_drop_sanctions.sql`, "Cansanção" no JSON do IBGE e o link legado `/sancoes` em `settings.ts`, `settings.test.ts` e `PREPARACAO.md`.
- Conferência manual com `/run`: aba de habilitação (área de arrastar + grade; selecionar arquivo, trocar de aba e voltar mantém a seleção); `/sancoes` abre a habilitação; Configurações → Empresa sem anel; Buscar → sugestões da empresa aparecem; cadastro de pessoa (anexos pessoais via `DocumentationFilesTab section="personal"`), Contratos e abas Proposta/Declarações sem regressão.

## Testes Recomendados

- `settings.test.ts`: `/sancoes` e `/documentacao?aba=sancoes` → `aba=habilitacao` sem `area`.
- `companyIntake.test.ts`: asserções de `suggestedTerms` mantidas, com import do arquivo novo.
- `cli.test.ts`: `sanctions-probe` vira comando desconhecido (erro de uso), se houver padrão para isso.
- Sem testes novos de API: a remoção é coberta pelo typecheck e pelos testes existentes.

## Riscos e Pontos de Atenção

- **Ordem deploy → migration.** Se a migration rodar antes do deploy, o código antigo falha ao trocar o CPF de uma pessoa (apaga em `consulta_sancao`) e `/sanctions` dá 500.
- **`DocumentIntake` busca a empresa sozinho:** preservar seleção pendente, `onPending` e o aviso de `beforeunload`.
- **`DocumentationFilesTab` é compartilhado** (habilitação, proposta, contratos, pessoal): conferir os quatro usos depois de tirar `accounting`/`year`.
- Usuários sem `manageCompany` deixam de ver qualquer bloco abaixo da grade (esperado pelos critérios de aceite).
- Erro de tipos preexistente em `collector/logger.ts:71` pode mascarar erros novos na saída do typecheck da API: comparar com a saída antes da mudança.

## Perguntas em Aberto

Nenhuma. Decisões 1 (renomear para `keywordSuggestions.ts`) e 2 (remover `accounting`/`year` do `DocumentationFilesTab`) confirmadas por Rodrigo em 23/12/2026.

## Critérios de Aceite

- A aba Documentos de habilitação mostra só a área de arrastar e a grade.
- Nenhuma referência a sanções no código de Licitações (web, API, coletor, testes, documentação da API), exceto as migrations `0007`/`0034` e o link legado; `/sancoes` abre a aba de habilitação.
- Configurações → Empresa sem barra de progresso; sugestões de palavras-chave da busca continuam funcionando.
- Typecheck (cada workspace e a API, sem erro novo), testes da raiz e das duas APIs e builds passam.
- `0034_drop_sanctions.sql` criada e não executada sem confirmação.

## Instruções Para /implementar

- Seguir a Estratégia na ordem 1 → 7.
- Não executar a migration `0034` em nenhum banco sem confirmação explícita; em produção, só depois do deploy do código.
- Não alterar `.env`, `legalContent.ts`, `0007_sanctions.sql` nem planos antigos.
- Não fazer commit, push ou deploy; isso fica para `/finalizar` e confirmação separada.
- Ao final, relatar: arquivos alterados/apagados/criados, saída das validações (incluindo o erro preexistente do `logger.ts:71`) e o resultado da busca final por referências.
- Lembrar Rodrigo, depois do deploy e da migration, de retirar `PORTAL_TRANSPARENCIA_API_KEY` (e `PORTAL_TRANSPARENCIA_REQUEST_INTERVAL_MS`, se existir) da Render.
