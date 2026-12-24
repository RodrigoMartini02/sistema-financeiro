# Auditoria /limpar — projeto inteiro (24/12/2026)

Seis auditores por área (só leitura) e um supervisor que conferiu os achados no código. Relatórios brutos dos auditores ficaram no scratchpad da sessão. Nenhuma alteração aplicada.

Relatório consolidado do supervisor: auditoria /limpar do FinGerence

Os caminhos são relativos a `c:\Users\rodri\Music\Projetos\fingerence`. Trabalhei só em leitura: nenhum arquivo foi alterado e nenhum teste, build ou comando de banco foi executado. Conferi pessoalmente os 62 achados de severidade alta e média e cerca de 110 dos baixos. Os baixos que não reverifiquei estão marcados "(não reverificado)".

---

## SEVERIDADE ALTA

### [colisão de trava] apps/tenders/api/src/collector/contractNotifications.ts:145
**O que:** `insertNotifications` usa `pg_advisory_xact_lock(7274006)` fixo. É o mesmo número de `COLLECTOR_LOCK_KEYS.diaryArchives`, que `runDiaryArchives` segura como trava de sessão durante todo o `diaries --apply`, e sem fim com `--follow`. Os avisos `CONTRATO_NOVO_CONCORRENTE` ficam bloqueados enquanto o acervo roda. No sentido inverso, o acervo sai com "já está em execução" se a transação de um aviso estiver aberta. As chaves 7_274_007 e 7_274_008 estão fora do registro.
**Evidência:** `git grep "7_274_0\|727400" -- apps` mostra:
- `contractNotifications.ts:145` (`7274006`);
- `repository.ts:29` (`diaryArchives: 7_274_006`);
- `dailySchedule.ts:8` (`SLOT_MUTEX = 7_274_008`);
- `notificationDelivery.ts:54` (`7274007`).

`diaryArchiveRuns.ts:360-372` pega a trava com `tryAcquireCollectorLock` (`pg_try_advisory_lock` de sessão, `repository.ts:45-49`) e só a solta no `finally` do laço. A fila (`jobRunner.ts:128`) só separa `PNCP_CONTRATOS` de `DIARIO_PUBLICACAO`. Fora da fila não há proteção.
**Confiança:** confirmed
**Severidade:** alta
**Recomendação:** criar uma chave própria em `COLLECTOR_LOCK_KEYS` para os avisos de concorrente e registrar ali também 7_274_007 e 7_274_008, com comentário. Não mexe em banco.
**Origem:** 01

### [dado sensível em log] apps/tenders/api/src/utils/requestInput.ts:23
**O que:** `sendRequestError`, o tratamento padrão de todo `tenderRoute`, registra o objeto de erro inteiro. No Drizzle 0.45.2, o `DrizzleQueryError` leva a consulta e os parâmetros na mensagem e na propriedade `params`. Uma falha inesperada de banco vai para o log com e-mail, CPF e hash de senha.
**Evidência:**
- `requestInput.ts:23`: `console.error(context, { userId, error })`.
- `handler.ts` (`tenderRoute`) cai nessa função.
- `node_modules/drizzle-orm/errors.js`: `Failed query: ${query}\nparams: ${params}`.
- O caminho concreto é `POST /team` (`routes/team.ts:50-56`), que chama `accountMemberCreation.ts:83-96` e insere e-mail, CPF e hash bcrypt.
- O risco já é conhecido no projeto: `writingPerson` (`vaultPeople.ts:169-180`), `commercial.ts:50` e `authHandler.ts:6` já se protegem.
- **Observação do supervisor:** Finanças tem o mesmo padrão em `apps/finance/api/src/utils/requestInput.ts:36` e em cerca de 84 `console.error('…', error)` nas rotas, com o mesmo drizzle-orm 0.45.2.
**Confiança:** confirmed
**Severidade:** alta
**Recomendação:** registrar só `error.name` e, da `cause`, só `code` e `constraint`, como já faz `writingPerson`. Aplicar o mesmo filtro em Finanças.
**Origem:** 02

### [rota destrutiva sem consumidor] apps/finance/api/src/routes/years.ts:55
**O que:** o router de anos (GET, POST e DELETE) está montado em `/api/years` e `/api/anos` (`server.ts:125-126`) e nenhum frontend o chama. O `DELETE /:year` chama `deleteUserYear`, que apaga receitas e despesas do ano filtrando só por `usuario_id`, sem `conta_id`. Um membro apagaria os lançamentos que fez na conta do titular, e a rota não exige permissão de tela.
**Evidência:**
- `yearService.ts:8-27`: todos os `delete` e `update` usam só `userId` e `year`.
- A rota não passa por `requireScreenAccess`.
- Buscando `years` e `anos` como caminho em `apps/finance/web/src`, `apps/site/src`, `apps/tenders/web/src` e `packages/ui/src`, só aparece texto de `painelFormat.ts`.
**Confiança:** confirmed. O efeito entre contas decorre do filtro por usuário; o volume real depende dos dados.
**Severidade:** alta
**Recomendação:** remover a rota, os dois mounts e `yearService` depois que o dono confirmar que não há cliente externo. A tabela `anos` fica como está e, se for o caso, sai por migration nova aprovada.
**Origem:** 04

### [rota destrutiva sem consumidor] apps/finance/api/src/routes/users.ts:651
**O que:** `DELETE /api/users/:id/clear-data` e `DELETE /api/users/me/cancel` (linha 203) não têm consumidor, e o router de usuários é montado sem `requireActivePlan`. `clearUserFinancialData` apaga despesas, receitas, categorias e cartões só por `usuario_id`, em todas as contas. Também zera `dados_financeiros`, onde fica o código de recuperação de senha.
**Evidência:**
- `clearFinancialDataService.ts:41-48`.
- `server.ts:105-106`.
- Os frontends só chamam `/usuarios/me`, `/users/me/password` e `/usuarios/current/photo` (`usuariosService.ts:25-42`).
- `git grep clear-data|me/cancel` nos frontends não acha nada.
**Confiança:** confirmed (sem uso e filtro só por usuário). A falta de devolução de estoque é suspected.
**Severidade:** alta
**Recomendação:** remover as duas rotas.
**Origem:** 04

### [bug visível em produção] apps/tenders/web/src/controls.css:657
**O que:** a grade de Dependentes passou a ter 2 colunas, mas no celular (menos de 640px) a última célula, "Função e acesso", ainda recebe o rótulo `::before` "Validade da procuração". A regra `th:first-child { width: 42% }` (604-606) foi pensada para 3 colunas.
**Evidência:**
- `controls.css:657-661`.
- `DependentsSection.tsx:120-135` tem só as colunas `name` e `role`.
- `CompactTable` (`ListView.tsx:78`) não acrescenta célula de ação.
- `main` está igual a `origin/main` (0f51c135), então isso já está publicado.
**Confiança:** confirmed
**Severidade:** alta
**Recomendação:** tirar o `::before` e rever as larguras para 2 colunas.
**Origem:** 03 (o 02 também citou fora da área; unido)

### [URL inexistente no pagamento] apps/finance/api/src/routes/plans.ts:109
**O que:** a volta do checkout do Mercado Pago é `${FRONTEND_URL}/dashboard.html`, e esse arquivo não existe. Quem paga pelo checkout volta para uma página inexistente.
**Evidência:**
- Na raiz só existem `app.html`, `assistant.html`, `demo.html`, `index.html` e `tenders.html`.
- `mercadoPagoCharges.ts:105` usa esse endereço em `back_urls.success/failure`.
- O web usa essa rota: `PlanosScreen.tsx:58` chama `/planos/subscribe`.
**Confiança:** confirmed
**Severidade:** alta
**Recomendação:** trocar por `/app.html` (por exemplo `/app.html?planos=1`), como o resto do código.
**Origem:** 04

---

## SEVERIDADE MÉDIA (confirmed)

### [código morto grande] apps/tenders/web/src/components/ProposalDraftsTab.tsx:362
**O que:** todo o modo "não inline" está morto, cerca de 90 linhas (362-450) mais as queries, estados e efeitos ligados a ele. As 8 props `documents`, `storageAvailable`, `canConfigureAi`, `onContinue`, `requirementId`, `anonymous`, `officialModel` e `officialFile` nunca chegam. Só esse ramo usa `ProposalDocumentsPanel` (150 linhas), `ProposalAnalysisPanel` (166 linhas), `utils/proposalDocuments.ts` (60 linhas) e o teste dele.
**Evidência:**
- O único uso é `DocumentContext.tsx:44`, com `inline`.
- O `grep inline` mostra os ramos `!inline` (92, 291-292, 307, 314, 319, 330).
- Os dois painéis só aparecem em `ProposalDraftsTab.tsx:427,433`.
**Confiança:** confirmed
**Severidade:** média
**Recomendação:**
- tirar o modo não inline, a prop `inline`, os dois painéis, `proposalDocuments.ts` e `.test.ts`, e os imports que sobrarem;
- manter `people` e `representatives`.
**Origem:** 03 (dois achados unidos)

### [pagamento obsoleto] apps/finance/api/src/routes/paypal.ts:79
**O que:** o router PayPal (`/api/paypal`, `server.ts:134`) não tem consumidor. Os preços fixos `4.99`/`422.28` e os tipos `mensal`/`anual` contradizem `PLAN_OFFERS` (Starter 4,99 e Premium 9,99, só mensal). Mesmo assim, `capture-order` e o webhook público ativam o plano: `anual` vira Premium por 365 dias (`plan-access.ts:19,111`).
**Evidência:**
- `paypal.ts:44-54`, `79`, `137-139` e `150-182`.
- `planPayments.ts:11-14`.
- Nos frontends não há nenhuma referência a "paypal".
- Se não houver credenciais, a rota responde 503 (`paypal.ts:58,74`).
**Confiança:** confirmed (código). Se `PAYPAL_*` está definido em produção é suspected; não abri o `.env`.
**Severidade:** média
**Recomendação:** o dono confirma que não há webhook PayPal cadastrado. Depois, remover o router, o mount e a linha de `tendersProxy.test.ts:208`. Tirar as variáveis do `.env` exige confirmação do dono a cada mudança.
**Origem:** 04

### [rotas sem consumidor] apps/finance/api/src/routes/users.ts:259
**O que:** a API de Finanças tem cerca de 20 rotas e 9 aliases que nenhum dos três frontends chama:
- em `users.ts`: `GET /stats/general` (259), `GET /` (284), `POST /` (336), `GET/PUT /:id/categorias` (396/422), `GET /:id/cartoes` (454), `GET/PUT/DELETE /:id` (494/521/614) e `PUT /:id/status` (580);
- `ratings.ts` (GET público e POST que grava);
- `POST /assistant/financial-draft` (`assistant.ts:89`);
- `GET /expenses/categories` (`expenses.ts:217`);
- `POST /categories/default` (204) e `PUT /:id/favorite` (458), que grava `cartao_favorito_id` sem conferir se o cartão é da conta;
- `POST /plans/activate` (270) e `POST /auth/logout` / `verify-password` (`auth.ts:359-364`), que eram baixa no relatório original;
- os aliases `/api/categories`, `/cards`, `/receitas`, `/despesas`, `/compromissos`, `/financeiro`, `/representatives`, `/classificacoes-receita` e `/assistente`.
**Evidência:**
- Varredura nos frontends: cada alias tem 0 usos; as versões em uso são `cartoes` (5), `expenses` (22), `incomes` (15), `categorias` (3) e assim por diante.
- `git grep` de `stats/general`, `ratings`, `avaliacoes`, `financial-draft`, `categories/default`, `plans/activate`, `logout` e `verify-password` nos frontends não acha nada.
- Conferi que cada rota existe no arquivo e linha citados.
**Confiança:** confirmed (frontends). A existência de clientes externos é suspected.
**Severidade:** média
**Recomendação:** remover em blocos depois que o dono confirmar que não há cliente externo. `/api/plans` fica por causa do webhook do Mercado Pago. Tabelas e colunas (`avaliacoes`, `usuarios.avaliacao_feita`) só saem por migration nova.
**Origem:** 04 (seis achados unidos num item)

### [lógica congelada] apps/finance/api/src/services/categoryAI.ts:65
**O que:** `saveLearning`, `suggestCategories` e `updatePopularCategories` não têm uso. Ninguém grava em `aprendizado_categoria`, mas `classifyCategory` lê essa tabela a cada classificação (`fetchLearning`, linha 90).
**Evidência:** `git grep -w` mostra só as definições. `classifyCategory` é usado em `assistantSlotSession.ts:41` e `financialAssistant.ts:535`.
**Confiança:** confirmed. Se houver dados antigos na tabela, eles ainda influenciam a classificação (isso depende do banco).
**Severidade:** média
**Recomendação:** remover as três funções. O dono decide se o aprendizado volta ou sai; se sair, a tabela vai por migration própria.
**Origem:** 04

### [bundle] apps/finance/web/src/services/apiClient.ts:2
**O que:** o banco fake da demonstração (`services/demo/*`, 1.401 linhas) é importado de forma estática pelo `apiClient`. Por isso entra nos bundles do app, do assistente e do site público.
**Evidência:**
- `apiClient.ts:2-3`, com uso em ramo de execução na linha 53.
- `wc -l services/demo/*.ts` dá 1401.
- Cadeia até o site: `apps/site/src/SiteApp.tsx:19` → `analyticsService.ts:1` → `apiClient`.
**Confiança:** confirmed
**Severidade:** média
**Recomendação:** registrar o resolvedor fake a partir de `demoMain.tsx`, ou usar `import()` dinâmico.
**Origem:** 05

### [inconsistência] apps/finance/web/src/layout/AppShell.tsx:219
**O que:** `CONFIG_ITEM_IDS` tem `'usuarios'`, que não existe em `ITEMS`, e não tem `'classificacoes-receita'` nem `'permissoes'`. Com isso, `?config=permissoes` não reabre o painel ao recarregar a página.
**Evidência:**
- `AppShell.tsx:219-227`.
- `ConfigPanel.tsx:30-53`: o tipo ainda declara `'usuarios'`, e `ITEMS` tem `classificacoes-receita` e `permissoes`.
- As mensagens `usuariosFiltros` e `usuariosDesativarExcluir` têm 1 ocorrência cada (só a definição).
**Confiança:** confirmed
**Severidade:** média
**Recomendação:** derivar `CONFIG_ITEM_IDS` de `ITEMS`, tirar `'usuarios'` do tipo e apagar as duas mensagens.
**Origem:** 05

### [erro silencioso] apps/finance/web/src/screens/finance/calendar/CalendarView.tsx:234
**O que:** `AppointmentDialog` recebe `isSaving={false}` fixo e nunca recebe `error`. Uma falha ao salvar some sem aviso, e nada impede o duplo envio. `deleteAppointment` não tem uso.
**Evidência:**
- `CalendarView.tsx:230-241`.
- `screens/finance/AppointmentDialog.tsx:24-30,139-151`.
- `deleteAppointment` aparece só na definição (`appointmentsService.ts:21`).
**Confiança:** confirmed
**Severidade:** média
**Recomendação:** usar `useMutation` e passar `isPending` e a mensagem de erro. O dono decide se a exclusão de compromisso volta.
**Origem:** 05

### [regra divergente] apps/finance/web/src/components/financial-assistant/FinancialAssistant.tsx:128
**O que:** o assistente aceita `.webp`, mas a regra comum de comprovantes recusa: a foto é lida e depois falha como comprovante. O assistente também recusa GIF, planilha e DOC, que a regra aceita.
**Evidência:**
- `FinancialAssistant.tsx:128-132` inclui `image/webp`.
- `attachmentRules.ts:36-45` não tem webp.
- `draftFiles.ts:31-33` chama `attachmentProblem`.
**Confiança:** confirmed
**Severidade:** média
**Recomendação:** derivar tipos e limites de `ATTACHMENT_RULES`.
**Origem:** 05

### [cache duplicado] apps/tenders/web/src/components/LegacyProposals.tsx:20
**O que:** as mesmas requisições ficam em chaves de cache diferentes:
- `fetchProposalNotices` em `['documentNotices', account]` (`DocumentsScreen.tsx:150`, `WritingEditor.tsx:74`) e em `['tenders','proposal-notices', account]` (`LegacyProposals.tsx:24`, `QuoteForm.tsx:146`);
- `fetchProposalDrafts` em `['tenders','proposal-drafts']` e em `['documentProposals']` (`WritingEditor.tsx:78`).

Vincular uma proposta antiga só invalida `['tenders','proposal-drafts']`, então a lista do editor fica velha. Além disso, o `if/else` de `navigate` (41-44) monta a mesma URL nos dois ramos.
**Evidência:** `git grep` das quatro chaves; `LegacyProposals.tsx:15-46`.
**Confiança:** confirmed
**Severidade:** média
**Recomendação:** centralizar em `queryKeys.ts` com o prefixo `tenders` e simplificar o `navigate`.
**Origem:** 03

### [texto legal público] apps/site/src/screens/public/legalContent.ts:70
**O que:** os Termos (70) e a Privacidade (131, 204) descrevem as pessoas do cofre como "representantes legais, procuradores e responsáveis técnicos". Desde a migration 0037, os papéis são Sócio, Sócio-administrador, Representante e Equipe.
**Evidência:**
- `grep` nas linhas 70, 131 e 204.
- `apps/tenders/api/migrations/0037_dependent_and_representative.sql:6-8`.
- O cabeçalho de `legalContent.ts:9-10` pede revisão quando o comportamento mudar.
**Confiança:** confirmed
**Severidade:** média
**Recomendação:** quem responde pelo texto jurídico revisa e atualiza `lastModified` em `publicPages.json`.
**Origem:** 06

### [SEO] apps/site/src/SiteApp.tsx:64
**O que:** `PublicSeo` só roda fora da vitrine. `/loja/*` e `/catalogo/*` são reescritos para `/index.html`, então vitrine, sacola, checkout e pedido saem com canonical e og da home e com `robots index, follow`.
**Evidência:**
- `SiteApp.tsx:61-67`.
- `generate-public-route-html.mjs:71-78` grava canonical e robots só das páginas do sitemap.
- `README` de Licitações, linha 151, documenta os rewrites.
**Confiança:** confirmed
**Severidade:** média
**Recomendação:** canonical e og próprios na vitrine, e `noindex` em pedido, checkout e sacola.
**Origem:** 06

### [prefixo fixo no R2] apps/tenders/api/scripts/diaries/arquivar-diarios-r2.cjs:11
**O que:** o arquivador grava sempre em `producao/diarios-oficiais/originais/v1` e ignora `R2_STORAGE_PREFIX`. O leitor usa `<prefixo>/diarios-oficiais/originais/v1/` (`diaryArchives.ts:4`). O mesmo literal aparece em `coletar-sigpub.cjs:182` e `coletar-dom-sc.ps1:211`. Isso contorna a proteção de `config.ts:301-303`, que recusa `producao` com banco local.
**Evidência:** `grep -rn "producao/diarios"`; `config.ts:120,221,301`.
**Confiança:** confirmed
**Severidade:** média
**Recomendação:** ler o prefixo do ambiente, com `producao` como padrão explícito, nos três scripts.
**Origem:** 01

### [checagem de dono ausente] apps/finance/api/src/routes/push.ts:65
**O que:** `DELETE /push/subscribe` apaga por `endpoint` sem filtrar por usuário, embora o comentário diga "só o dono pode remover". O auditor citou a linha 180, mas o arquivo tem 75 linhas; o trecho certo é 56-66.
**Evidência:** `push.ts:54-66`: `.where(eq(pushSubscriptions.endpoint, endpoint))`. A exploração exige conhecer o endpoint de outra pessoa, que é uma URL secreta.
**Confiança:** confirmed (o auditor marcou suspected)
**Severidade:** média
**Recomendação:** acrescentar `eq(pushSubscriptions.userId, req.user.id)`.
**Origem:** 04

### [fontes externas] index.html:23
**O que:** o site público carrega do Google as fontes Cinzel, Figtree e JetBrains Mono (folha bloqueante, antes do aceite de cookies), mas usa só a DM Sans local (`public-v5.css:1-17`).
**Evidência:**
- `index.html:23-25`.
- Nenhum uso de `config-scope`, Cinzel ou `cfg-mono` em `apps/site/src`.
- **Correção do supervisor:** a parte sobre `tenders.html:13` está errada para a Figtree. Licitações usa Figtree por `.config-scope` (`TendersShell.tsx:160` e `globals.css:352`) e Cinzel na `TendersSidebar.tsx:68`. Só a JetBrains Mono parece sobrar em Licitações.
**Confiança:** confirmed (uso no site). O aspecto LGPD é suspected.
**Severidade:** média
**Recomendação:** tirar a folha do `index.html`. Em `tenders.html`, tirar só a JetBrains Mono, depois de conferir.
**Origem:** 06

---

## SEVERIDADE MÉDIA (suspected)

### [resíduo de banco] apps/tenders/api/src/collector/noticePayloadExport.ts:8
**O que:** o comando `notices-payload-export` exporta `licitacoes.edital.payload`. Essa coluna não existe no banco próprio de Licitações, então o comando sempre sai com código 1. Dependem dele `COLLECTOR_LOCK_KEYS.noticesExport`, `ARCHIVE_DATASETS.legacyNotices`, o comando no `cli.ts` e trechos do README.
**Evidência:** `grep payload migrations/*.sql` só acha `hash_payload` (`0001_baseline.sql:254`); `cli.ts:660-663`.
**Confiança:** suspected (é banco; conferir em `information_schema` de produção)
**Severidade:** média
**Recomendação:** depois da conferência, remover comando, chave e conjunto. Não editar migrations aplicadas.
**Origem:** 01

### [painel religa tarefa legada] apps/tenders/api/scripts/collector-panel/windows.mjs:8
**O que:** o painel local cuida da tarefa "Licitacoes - rotina diaria". A tarefa `register-collection-tasks.ps1:49` desativa essa mesma tarefa como legada, porque junto com a fila uma espera a trava da outra (linhas 11-13).
**Evidência:** as duas linhas; `package.json:22`; README:482-485 trata o painel como atual.
**Confiança:** suspected (o painel ainda é usado?)
**Severidade:** média
**Recomendação:** o dono decide entre aposentar o painel ou apontá-lo para a fila.
**Origem:** 01

### [permissão] apps/tenders/api/src/routes/vault.ts:253
**O que:** `PATCH /vault/people/:id` e `POST /vault/people` não conferem se a ficha é do dependente que pede. O `DELETE` (linha 269) confere. Um dependente pode trocar CPF, papéis (Representante) e vincular `userId` de fichas de outras pessoas.
**Evidência:**
- `vault.ts:244-258` não chama `assertDocumentWriteAllowed`.
- `updatePerson` (`vaultPeople.ts:273-292`) aceita `userId` quando a ficha não tem vínculo.
- O README:778 diz que membros autorizados editam fichas, mas o comentário de `vaultPeople.ts:16` diz "só o titular". O título do commit 93e96acf ("dependente só altera a própria ficha") deixa a intenção ambígua.
**Confiança:** suspected (decisão de produto)
**Severidade:** média
**Recomendação:** o dono define a regra. Se for "só a própria ficha", aplicar `assertDocumentWriteAllowed` no PATCH e barrar a troca de `userId`.
**Origem:** 02

### [sem limitador] apps/tenders/api/src/routes/auth.ts:90
**O que:** `POST /auth/register` é público e não tem limitador. Ele consulta a BrasilAPI e cria conta e período de teste. `/login`, `/forgot-password` e `/company-lookup` têm limitador.
**Evidência:**
- `auth.ts:49-121`.
- Não há limitador global em `app.ts`.
- **Observação do supervisor:** o servidor não configura `trust proxy` (comentário em `userRateLimiter.ts:5-6`; nada em `app.ts`/`server.ts`). Atrás do proxy da Render, um limitador só por IP (`authRateLimiter(null)`, como o de `/company-lookup`) tende a virar um balde único para todos os usuários.
**Confiança:** suspected (pode haver limite no proxy da Render)
**Severidade:** média
**Recomendação:** antes de pôr um limitador por IP, decidir sobre `trust proxy`, ou limitar por e-mail/CNPJ do corpo.
**Origem:** 02

### [tenant] apps/finance/api/src/routes/notifications.ts:16
**O que:** o web manda `conta_id`, mas a lista de alertas usa `resolveVisibleUserIds(..., false)` (sempre `[userId]`) e não filtra pela conta: alertas de todas as contas da pessoa se misturam. O auditor citou a linha 170; o trecho certo é 13-36. Não há vazamento entre usuários.
**Evidência:** `notifications.ts:13-36`; `familyVisibility.ts:162-169`; `AppShell.tsx:119,264` guarda o cache por conta.
**Confiança:** suspected (produto: o comentário diz que notificação é pessoal)
**Severidade:** média
**Recomendação:** decidir se o alerta é por conta. Se for, acrescentar o filtro `expenses.accountId` validado no backend. Nunca remover filtro.
**Origem:** 04

### [resíduo de interface] apps/finance/web/src/components/financial-assistant/FinancialAssistant.tsx:133
**O que:** o código do botão flutuante arrastável para desktop está morto, porque o `AppShell` só monta o assistente abaixo de 768px. Efeito colateral: o `onClick` só abre com ponteiro grosso, então Enter ou Espaço com mouse não abrem o assistente.
**Evidência:** `AppShell.tsx:237,467`; `FinancialAssistant.tsx:1335-1341`.
**Confiança:** suspected (produto)
**Severidade:** média
**Recomendação:** tirar o arraste e o localStorage e abrir em qualquer ponteiro, ou ajustar se o desktop voltar a ter assistente.
**Origem:** 05

### [tema e provedores no site] apps/site/src/SiteApp.tsx:101
**O que:** o site monta `AppProvider`, que lê `localStorage.theme` (a mesma chave de Finanças) e põe a classe `.dark` no `<html>`. Isso pode deixar texto claro sobre fundo branco no site.
**Evidência:**
- `AppContext.tsx:20-22`.
- Diferente do que o auditor disse, `FirstAccessGuideProvider` pode ter consumidor indireto: o `Dialog` e o `Drawer` do `@ui` chamam `useFirstAccessGuideSurface` (`dialog.tsx:34`).
**Confiança:** suspected (conferir no navegador)
**Severidade:** média
**Recomendação:** conferir visualmente; não remover provedores sem testar os diálogos.
**Origem:** 06

---

## SEVERIDADE BAIXA (confirmed)

### [trava redundante] apps/tenders/api/src/services/access.ts:15
**O que:** `canManageCompany` sempre devolve `true`, porque os únicos papéis são TITULAR e DEPENDENTE. A trava `management()` (`commercial.ts:60-65`) nunca dispara.
**Evidência:** `domains.ts:164`. O teste `pricingRules.test.ts:25-26` afirma `true` para os dois papéis, então o comportamento é intencional e não é falha de permissão.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** remover a trava ou definir outra regra (decisão do dono).
**Origem:** 02

### [404 distinguível] apps/tenders/api/src/middleware/tenderAccess.ts:48
**O que:** o 404 que "esconde o módulo" traz `path`; o 404 real (`app.ts:66-68`) não traz.
**Evidência:** as duas linhas. O caso só atinge quem já está autenticado na API de Licitações.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** tirar o `path` e corrigir o comentário, que cita `server.ts` quando o certo é `app.ts`.
**Origem:** 02

### [ramo impossível] apps/tenders/api/src/collector/runs.ts:329
**O que:** a única chamada (linha 389) passa `skipClosed=false`, então o ramo `'closed'` e `skippedClosed` nunca acontecem; o comentário 324-328 está errado.
**Evidência:** `grep noticeSkipReason`; só `runs.test.ts` passa `true`.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** tirar o parâmetro e o ramo.
**Origem:** 01

### [logs montados à mão] apps/tenders/api/src/collector/queueCli.ts:77
**O que:** linhas JSON de log são montadas sem `createCollectorLogger`.
**Evidência:** `queueCli.ts:77,100,189,225`; `cli.ts:553,682`; `dailyRoutineCli.ts:28`; `sweepWorker.ts:29`, esta última sem `time`.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** usar o logger comum.
**Origem:** 01

### [coleção desatualizada] apps/tenders/api/src/tenders.http:15
**O que:** a coleção de requisições está desatualizada:
- `@host = http://localhost:3010` e login em `/api/auth/login` (24), que são de Finanças; Licitações usa 3011 e `/api/tenders/auth/login`;
- `GET`/`POST /activation` (450-460) e o passo 2 do cabeçalho descrevem rota removida (README:933);
- comentários com permissões antigas (274, 299, 307, 413, 435) (não reverificado);
- `unreadOnly`/`type` (345) (não reverificado);
- README:925 diz "coleção completa", e faltam cerca de 20 grupos de rotas.
**Evidência:** li as linhas 1-30 e 445-462; README:933.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** atualizar host, login e rotas, ou deixar de chamá-la de "completa".
**Origem:** 02 (cinco achados unidos)

### [README de Licitações × código] apps/tenders/api/README.md:667
**O que:** o README diverge do código em vários pontos:
- linha 667: diz manifesto a cada 10 minutos e até 2 buscas, mas o Web Service usa `pollIntervalMs: 60_000` e `maxConcurrentQueries: 1` (`contractStore/service.ts:41-42`);
- linha 228: diz que `cleanup` apaga encerrados há 12 meses, mas é um stub que devolve `skipped` (`runs.ts:658-661`); a linha 542 lista a limpeza como coberta por testes, e só o `cli.test.ts:19` cita o nome;
- linha 25 e árvore 41-90 incompletas; linha 610 com 4 conjuntos contra 25 em `archive.ts`; linha 539 sem `TENDERS_TEST_DATABASE_URL`; linha 11 com referências a planos inexistentes (estes não reverificados).
**Evidência:** conferi 667 contra `service.ts:41-42` e `reader.ts:32,36`, e 228/542 contra `runs.ts:659`.
**Confiança:** confirmed para 667, 228 e 542. Manter ou remover o stub `cleanup` é suspected (pode haver agendamento que ainda chama o comando).
**Severidade:** baixa
**Recomendação:** atualizar o README.
**Origem:** 01

### [documentação] apps/tenders/PREPARACAO.md:50
**O que:**
- cita `PreparationScreen`, que não existe;
- a tabela (15, 18) lista caminhos que hoje são redirecionamentos;
- a linha 38 descreve "documentos selecionados", que só existem no ramo morto de `ProposalDraftsTab`.
**Evidência:** `git grep -w PreparationScreen` só acha o próprio `.md`.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** atualizar.
**Origem:** 03

### [componente sem uso] apps/tenders/web/src/components/FavoriteButton.tsx:58
**O que:** `FavoriteButton` nunca é renderizado; só `ContractFavoriteButton` é usado, e sempre sem `variant` (a variante `labeled` está morta).
**Evidência:** `git grep -w FavoriteButton` só acha a definição.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** remover.
**Origem:** 03

### [padrões de interface paralelos em Licitações] apps/tenders/web/src/components/documents/RequirementsPanel.tsx:261
**O que:**
- 12 usos de `window.confirm` nativo (o auditor contou 13) contra `useConfirm()` em 10 arquivos;
- "Documentos do editor" com `<table>` e controles crus ao lado do "Acervo" com `CompactTable`/`@ui` (`DocumentsScreen.tsx:305-362`); `NewDocument.tsx` só com controles crus (não reverificado);
- selos com classes inline (`RequirementsPanel.tsx:242-248`; `DependentsSection.tsx:130-133`);
- `Kit.tsx` com mini design system próprio (não reverificado);
- quatro paginações diferentes (`ListPagination`, `Pager` do Kit, bloco em `DocumentsScreen.tsx:465-474` e o sino de notificações).
**Evidência:** `git grep window.confirm` (12); leitura dos trechos citados.
**Confiança:** confirmed. O caso do `Kit.tsx` é suspected.
**Severidade:** baixa
**Recomendação:** convergir para `useConfirm`, `Pill`/`CompactTable` e `ListPagination` aos poucos.
**Origem:** 03 (cinco achados unidos)

### [regras e constantes duplicadas entre API e web] apps/tenders/web/src/utils/vault.ts:46
**O que:**
- `DOCUMENT_WARNING_DAYS = 5` e `documentStandingOn` repetem `api/src/services/documentStatus.ts:8,32-42`; os valores batem e o comentário cita a origem;
- `MAX_*`, códigos de erro e limites do cofre estão redefinidos no web (`validators.ts:29` e outros).
**Evidência:** comparei as duas funções. Importar da API no web atravessaria pacotes que hoje são separados.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** manter com comentário, ou mover para um pacote compartilhado no futuro. Não importar direto da API.
**Origem:** 02 e 03 (unidos)

### [scripts e configuração órfãos na API de Finanças] apps/finance/api/scripts/setup-dev-db.js:44
**O que:**
- `setup-dev-db.js` lê `../config/dev-setup.sql`, que não existe; a pasta `config/` só tem `schema-dev.sql`;
- `backfill-empresa-categories.ts:17` consulta `FROM perfis`, tabela renomeada na 0024;
- `drizzle.config.ts` importa `drizzle-kit`, que não está no `package.json` nem em `node_modules`;
- `config/schema-dev.sql` é um dump de 3.234 linhas sem referência, com tabelas de outro projeto (37 ocorrências de `quest_users`/`questionnaires`).
**Evidência:** `ls config/`; `grep package.json`; `git grep` (só menções em `.plans`).
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** apagar os quatro arquivos, com o ok do dono.
**Origem:** 04 (quatro achados unidos)

### [authenticate duplicado] apps/finance/api/src/routes/accounts.ts:68
**O que:** `authenticate` é repetido por rota em routers já montados com ele em `server.ts`, o que gera duas consultas a `usuarios` por pedido. `partners.ts:14` repete `requireTitular`.
**Evidência:**
- O middleware consulta o banco a cada chamada (`middleware/auth.ts:67`).
- Contagem por arquivo: `expenses.ts` 17, `incomes.ts` 12, `categories.ts` 9.
- Atenção: os routers montados sem `authenticate` (`users`, `plans`, `paypal`, `ratings`, `push`, `analytics`, `financial`) precisam do `authenticate` por rota.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** tirar o `authenticate` por rota só onde o mount já tem.
**Origem:** 04

### [login antigo sobrando] apps/finance/web/src/services/authService.ts:17
**O que:**
- `login`, `register`, `registerCompany`, `googleLogin`, `forgotPassword`, `verifyRecoveryCode` e `resetPassword` estão sem uso, junto com os tipos e `RegisterModule = 'licitacoes'`;
- `setSession` e `getActiveAccountName` são reexportados à toa em `session.ts:8`, e `consumeAuthOrigin` não tem uso;
- o arquivo tem BOM.
**Evidência:** o único import em Finanças é `verifySession` (`useAuthSession.ts:3`); `git grep -w` dos outros nomes.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** reduzir o arquivo a `verifySession`.
**Origem:** 05

### [props mortas] apps/finance/web/src/components/FirstAccessGuideCard.tsx:15
**O que:** `eyebrow`, `title`, `steps` e `actions` nunca são passados, e o ramo não flutuante nunca roda.
**Evidência:** contei os 26 usos; todos têm `floating` e nenhum passa `title=`, `steps=`, `eyebrow=` ou `actions=`.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** tirar props, tipo de ações e ramo inline.
**Origem:** 05

### [destino de login duplicado] apps/finance/web/src/utils/authOrigin.ts:18
**O que:**
- `destinationForAuthOrigin` e `DESTINATION_BY_ORIGIN` só aparecem no teste;
- no site, `FINANCE_LOGIN_ADDRESS` e `TENDERS_LOGIN_ADDRESS` (`authNavigation.ts:4-5`) só aparecem em `publicPages.test.ts`;
- cada app tem a sua cópia, e `LOGIN_REQUEST_PARAM` está definido em 3 lugares.
**Evidência:** `git grep -w` desses nomes.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** manter só os endereços em uso e remover o destino por origem.
**Origem:** 05 e 06 (unidos)

### [Tailwind] tailwind.config.cjs:27
**O que:**
- a paleta `brand` não tem o tom 800, então `text-brand-800` não gera CSS;
- `brand-900`, `site.bg`, `site.bgAlt` e `boxShadow.panel` não têm uso.
**Evidência:** `text-brand-800` aparece em `CustomerPicker.tsx:127`, `FilterChips.tsx:27`, `LoadStates.tsx:52` e `MunicipalityPicker.tsx:142`; os outros tokens dão 0 no grep.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** acrescentar o tom 800, ou trocar por 700/900, e tirar os tokens órfãos.
**Origem:** 06 (dois achados unidos)

### [conteúdo de reserva oculto] index.html:26
**O que:** o CSS inline esconde sempre o `<main>` de reserva. Sem JavaScript a página fica em branco, e o comentário "até o React montar" está errado: o React substitui o `#root` de qualquer forma.
**Evidência:** `index.html:26-31`; `generate-public-route-html.mjs:55-85`.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** tirar o `display:none`.
**Origem:** 06

### [modelo de ambiente] .env.dev.example:37
**O que:**
- `REQUEST_LIMIT`, `MASTER_NOME/DOCUMENTO/EMAIL/SENHA` e `DEFAULT_ADMIN_USER/PASSWORD` não são lidos por código algum, e estimulam guardar senha de admin em arquivo local;
- faltam no modelo `BILLING_CRON_SECRET`, `GEN_KEY_ENCRYPTION_SECRET`, `MP_TOKENS_KEY`, `MP_CLIENT_ID` e `TENDERS_API_URL`;
- `SESSION_SECRET` (`secureKeyStore.ts`) não está no modelo.
**Evidência:** `git grep` dos nomes em `apps`, `packages` e `scripts` (0 para os órfãos) e de onde as faltantes são lidas. Só li o modelo; não abri `.env` nem `.env.dev`.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** ajustar só o modelo. O dono confere se os `.env` reais guardam essas senhas; qualquer mudança neles exige confirmação dele a cada alteração.
**Origem:** 04 e 06 (unidos)

### [demo.html órfã] demo.html:1
**O que:**
- é entrada de build publicada, sem link (removido no 3857ef37);
- os comentários dizem que a Home embute a demo num iframe, o que não é verdade (`apiClient.ts:20-23`, `demoDatabaseSingleton.ts:4-6`, `AppShell.tsx:41-43`);
- `downloadReportPdf` (`reportsService.ts:27-31`) faz `fetch` real com o token da sessão, sem o desvio da demo; o servidor valida a conta, então não vaza dado;
- `deactivateMembro` também contorna `apiRequest`.
**Evidência:** `git grep demo.html` só acha configs, testes e comentários; não há iframe no site; `demoMain.tsx:10,43` monta `ReportsScreen`.
**Confiança:** confirmed. Se a demo ainda serve para capturas é suspected.
**Severidade:** baixa
**Recomendação:** o dono decide se a demo fica. Se ficar, corrigir os comentários e pôr o desvio no PDF.
**Origem:** 05 e 06 (três achados unidos)

### [títulos e codificação dos HTML] assistant.html:6
**O que:**
- o título é "Nico · FINGERENCE", mas o assistente se chama Juca;
- `tenders.html:6` usa "Fin-Gerence";
- `app.html` e `authService.ts` têm BOM;
- há acentos escritos como `\u00e7` em `AppShell.tsx` e `firstAccessGuideMessages.ts` (não reverificado).
**Evidência:** li as linhas de título; bytes iniciais `ef bb bf` nos dois arquivos.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** trocar para "Juca · FINGERENCE", padronizar o nome e tirar o BOM.
**Origem:** 05 e 06 (unidos)

### [eslint-disable sem ESLint]
**Locais:**
- `apps/finance/api/src/server.ts:165`;
- `apps/finance/api/src/services/ocrService.ts:111,118`;
- `apps/finance/web/src/layout/AppShell.tsx:260,293`;
- `FinancialAssistant.tsx:781,789`;
- `AppointmentDialog.tsx:51`.

**O que:** comentários `eslint-disable` num repositório sem ESLint.
**Evidência:** não há `eslint` nos `package.json` nem configuração na raiz.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** tirar e rever as dependências dos efeitos.
**Origem:** 04 e 05 (unidos)

### [comentários citando planos apagados]
**Locais:**
- `apps/tenders/api/src/collector/config.ts:25` (cerca de 63 referências);
- `apps/finance/api/src/services/objectStorage.ts:15`;
- `apps/site/src/SiteApp.tsx:70`;
- README de Licitações, linha 11.

**O que:** comentários e documentos apontam para planos em `.plans/` que não existem mais.
**Evidência:** dos 52 nomes distintos de `.plans/*.md` citados em `apps` e `packages`, 41 não existem.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** trocar a referência pelo resumo da regra. Não recriar planos.
**Origem:** 01, 04 e 06 (unidos)

### [caminhos e módulos antigos em comentários e config]
**Locais:**
- `src/db/client.ts`, que é de Finanças, citado em `collector/database.ts:7` (mais "Render Cron Job") e `db/pool.ts:4,8`;
- `ipRateLimiter`, que só existe em Finanças, citado em `userRateLimiter.ts:3`;
- "server.ts monta as rotas" quando quem monta é o `app.ts` (`tenderAccess.ts:47`, `routes/index.ts:36`, `auth.ts:38`);
- `modules/tenders/...` em `mercadoPagoCharges.ts:2`, `migrationStatus.ts:3` e `apps/site/src/utils/sitePricing.ts:2`;
- `backend/src` em 18 comentários de `apps/finance/web/src`;
- "servida pelo backend" em `apiClient.ts:35`;
- `typescript.tsdk` e `watcherExclude` apontando para `backend/` em `.vscode/settings.json:6,16`.

**Evidência:** li `database.ts:5-9`, `userRateLimiter.ts:3-6`, `tenderAccess.ts:47` e `.vscode/settings.json`. Os demais não reverifiquei.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** corrigir os textos. `docs/tenders-3b-cutover.md:19-20` (`npm --prefix backend`) é histórico e só muda se o dono quiser.
**Origem:** 01, 02, 04, 05 e 06 (unidos; `database.ts`/`pool.ts` estavam duplicados entre 01 e 02)

### [numeração de migrations de Finanças em Licitações]
**Locais:**
- `apps/tenders/api/scripts/migrations.ts:4,79` ("0058", "0018b");
- `domains.ts:2`, `schema.ts:50,105`, `access.ts:10`, `billing.ts:64`, `subscription.ts:21` e `noticeSearch.ts:31,80,198`;
- `queueCli.ts:4` e `register-collection-tasks.ps1:14` citam só a 0032, e o README:466 exige também a 0033.

**O que:** comentários citam a numeração de Finanças como se fosse a de Licitações.
**Evidência:** confirmei `access.ts:8-10`; o resto não reverifiquei.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** atualizar os comentários. Não mexer em migrations.
**Origem:** 01 e 02 (unidos)

### [resíduo da task E em comentários] apps/tenders/api/src/services/vaultPeople.ts:15
**O que:**
- "sócios, representantes, procuradores e responsáveis técnicos" em `vaultPeople.ts:15`, `db/schema.ts:376` e README:776;
- JSDoc duplicado sobre `PERSON_ROLES` em `domains.ts:285`.
**Evidência:** li `vaultPeople.ts:15-17`, `domains.ts:284-288` e README:776.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** atualizar os textos. É o mesmo tema do texto legal, que está na seção média.
**Origem:** 02

### [sem uso ou só em testes: API de Licitações]
**O que:**
- `domScArchiveActCode` (`domScArchive.ts:118`): sem uso;
- `publishNoticeDiary`, `countActiveContracts`, `WINNER_PARTITION`, `validateDocument`, `requireActiveType`, `situationHasAccess` e `countActiveMatches`: só em testes;
- `EMPTY_CRITERIA` e `EMPTY_CONTRACT_CRITERIA`: só em testes, mas usados por 3 a 7 arquivos de teste, então convém manter;
- reexport de `MUNICIPAL_BATCH_MAX_WINDOWS` em `municipalBatch.ts:18`: ninguém importa a partir dali;
- tipos `TenderModalityId`, `TenderNotice` e `Simulation`: sem uso;
- import de `createProposalAdaptation` sem uso em `vaultDocuments.db.test.ts:18`.
**Evidência:** `git grep -n -w` de cada nome em `apps` e `packages`.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** remover o que não tem uso. Para o que só os testes usam, decidir caso a caso.
**Origem:** 01 e 02

### [sem uso ou só em testes: web de Licitações]
**O que:**
- `fetchDocumentTypes`: sem uso;
- `modalitySparkline`, `modalityLink` e `ModalityCard.daily`, `linkRowProps`: só em testes;
- props nunca passadas: `focusPassword` (o único chamador é `TendersUserMenu.tsx:110`), `parentId` do `CustomerPicker` (3 chamadores, nenhum passa), `scrollElement` do `VirtualCardList`, `toolbar` do `ListView`, `onSaved` do `ContractSearchFormDialog`, `disabled` do `FilterDateField` e `className` do `CnpjLink` (estas três não reverificadas);
- `VaultPerson.jobTitle`, `documentCount` e `DocumentFormData.companyCnpj`, `CompetitorNicknameValues`;
- cerca de 18 exports usados só no próprio arquivo (não reverificado);
- CSS `.tenders-settings-action[aria-current]` (não reverificado).
**Evidência:** `git grep -w` de cada nome.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** remover.
**Origem:** 03

### [sem uso ou só em testes: API de Finanças]
**O que:**
- `calculateFinalBalance`, `updateRecurringAmount` (Finanças), `findDefaultClassificationId` e `overrideAttachmentStorageForTests`: sem uso;
- tipos sem uso: `NewCatalogoConta`, `NewCatalogoProduto`, `CatalogoMovimentacaoEstoque`, `NewCatalogoMovimentacaoEstoque`, `CatalogoPedidoItem`, `ContractHourType` (o da API), `ContractCommitment`, `ReadjustmentAction` e `BillingType`;
- `isOverdueIncome`, `SEM_FILTROS_DESPESA` e `ticketMedio`: só em testes.
**Evidência:** `git grep -w`: só a definição ou os testes.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** remover.
**Origem:** 04

### [sem uso ou só em testes: web de Finanças]
**O que:**
- sem uso: `fetchBudgetOverviewRange`/`BudgetOverviewRangeQuery`, `deleteCartao` (mantido de propósito, segundo `configService.ts:53-57`) e `fetchMembroPendencias`;
- chaves `queryKeys.budgetOverviewRange` e `avaliacoes`, com o prefixo `budget-overview-range` invalidado sem consulta;
- só em testes: `isExpiringSoon` e `installmentDueDates`;
- tipos sem uso: `FirstAccessGuideMessageKey` e `CheckoutDeliveryType`;
- props nunca passadas: `faixas`/`progressPct` do `MovementMetricCard` (a barra sai sempre 0%), `toolbarStart` do `BudgetPanel`, `enabled` do `useAuthSession`, `sessionErrorFallback`, `disabled` do `RepeatEndField` e `action` do `Panel` (estas duas não reverificadas);
- `resolveDemoRequest` é apelido de `resolveFakeApiRequest`;
- cerca de 100 exports só usados no próprio arquivo em `draftRules.ts` (não reverificado).
**Evidência:** `git grep -w` de cada nome.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** remover. `deleteCartao` fica com o dono.
**Origem:** 05

### [código morto em packages/ui e no site]
**O que:**
- `CardSelector`, `CardOption`, `CardSelectorProps`, `SectionDivider` (`form.tsx:129,273`) e `Z_GUIDE` (`zIndex.ts:5`): sem uso;
- CSS sem consumidor em `globals.css`: `.scrollbar-none`, `.site-neon-button-subtle`, `-icon-button`, `-row-button` e `.public-light-panel`;
- a prop `tone` tem padrão `'dark'`, mas os 2 chamadores (`LoginModal.tsx:92`, `AuthenticatedAppGate.tsx:37`) passam `light`, então `.site-neon-button` e `.site-neon-text-button` ficam mortos;
- `isValidIso` só no teste;
- `public/icons/pwa-maskable.svg` sem referência (só o PNG é usado);
- `public/media/site/v5/marca.webp` é idêntico a `icons/fingerence-logo.webp` (mesmo md5 `151dffe4…`).
**Evidência:** `git grep -w`, contagem das classes fora do `globals.css` e `md5sum`.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** remover.
**Origem:** 06

### [utilitários duplicados entre apps e ui]
**O que:**
- dois `formatCnpj` (`tenders/web/utils/labels.ts:92` e `@ui/utils/brazilDocuments.ts:24`);
- `isValidIso` (ui) contra `isValidIsoDate` (`tenders/web/utils/dates.ts:27`) e mais dois `isValidIsoDate` na API (`validators.ts:55`, `requestInput.ts:44`);
- `formatDate` igual a `isoToBrDate`, e `daysAgoLocalIso` repetindo `addDays`;
- formatadores de moeda locais (`formatBrl`, `formatLimite`, `AppShell.tsx:203`) em vez de `formatCurrency`;
- URL da Render escrita em 3 lugares (`site/services/authService.ts:50`, `finance/web/services/apiClient.ts:34`, `tenders/web/services/apiUrl.ts:1`), e Finanças ignora `VITE_FINANCE_API_URL`.
**Evidência:** conferi os usos de `isValidIso`, `isoToBrDate` e `daysAgoLocalIso` e li `apiClient.ts:31-37`. Os demais não reverifiquei.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** consolidar no `@ui` aos poucos.
**Origem:** 03, 05 e 06 (unidos)

### [apelidos R2_* e TENDERS_ARCHIVE_*]
**O que:**
- a troca de apelidos está escrita três vezes (`arquivar-diarios-r2.cjs:298-306`, `config.ts:228-234`, `run-collector-on-pc.ps1:149-152`);
- `attachmentStorage.ts:29` cita só `TENDERS_ARCHIVE_*`, mas `objectStorageSettings.ts:40-46` lê `R2_*` primeiro;
- `scripts/attachments.ts:48,115` refaz o apelido à mão.
**Evidência:** li `config.ts:221-233`. Os demais não reverifiquei.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** um helper só.
**Origem:** 01 e 04 (unidos)

### [duplicações e higiene pequenas em Finanças]
**O que:**
- `ACTIVE_CLIENTS` copiado em 3 arquivos;
- a chave `['usuario-me']` escrita à mão em 6 lugares;
- `linkButtonStyle` definido 3 vezes com desenhos diferentes (`clientStyles.ts:35`, `fieldStyles.ts:58`, `StorefrontDialog.tsx:28`);
- 5 `(r as any).data ?? r` (`configService.ts:65,97,106`, `representantesService.ts:42,52`), sendo que `apiRequest` já desembrulha (`apiClient.ts:79`);
- condição impossível em `sw.ts:99`;
- único `console.error` do app (`draftFiles.ts:39`);
- `AppProviders` só usado por `assistantMain.tsx`;
- `AuthenticatedAppGate` com textos sem acento (não reverificado);
- `getJwtSecret` duplicado em `auth.ts:40`, `effectiveExpenseAmount` repetido, comentário `internal-jobs.ts:44` e `server.ts:115` (estes não reverificados).
**Evidência:** `git grep` de cada item.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** consolidar.
**Origem:** 04 e 05

### [duplicações pequenas na API de Licitações] (não reverificado)
**O que:**
- diferença de dias feita à mão e `DAY_MS` em 8 arquivos;
- `normalized` repetido em `tceRnSource.ts:30`;
- `'Tentativa pendente: '` literal em `diaryArchiveRuns.ts:228`;
- batimento duplicado em `jobCommands.ts:257` e `328`;
- helper de ator repetido em 8 rotas;
- `contractSearches.ts` quase igual a `savedSearches.ts`;
- `isValidCnpj` e `MAX_NUMBER_LENGTH` com valores diferentes (60 contra 20);
- violação de unicidade lida à mão em 3 lugares;
- imports duplicados;
- mensagens em inglês herdadas de Finanças (confirmei `tenderAccess.ts:56` e `auth.ts:85,106`);
- `billing.ts` lendo `process.env` direto;
- detecção de banco local de três jeitos (`database.ts:22` sem `::1`);
- `DOTENV_CONFIG_PATH` redundante;
- `cli.ts:40` com cabeçalho desatualizado;
- `cli.ts:669`: JSDoc diz que `PNCP_CONTRATOS` roda ao lado dos TCEs, o que `jobRunner.ts:128` impede (confirmei).
**Confiança:** confirmed segundo os auditores; não reverifiquei, salvo os itens indicados.
**Severidade:** baixa
**Recomendação:** tratar aos poucos.
**Origem:** 01 e 02

### [ramos impossíveis e textos no web de Licitações]
**O que:**
- `DocumentsScreen.tsx:295` (modo `'document'` impossível) e `CompanyWorkspace.tsx:35`;
- `navigation.ts:73`: `platformAdminOnly` nunca muda o resultado;
- textos "cofre" e "Titular" (`NewDocument.tsx:32,41`), "Pendente" contra "Assinatura pendente", "Proposta de preços" contra "preço";
- `types.ts:1002` diz "até 30 dias", mas a regra é 5 (confirmei);
- `gateState.ts:22`.
**Confiança:** confirmed segundo o auditor; não reverifiquei, salvo `types.ts:1002`.
**Severidade:** baixa
**Recomendação:** corrigir os textos e tirar os ramos.
**Origem:** 03

### [configuração e SEO da raiz]
**O que:**
- `package.json` sem `engines`, sem `.nvmrc` e sem `"private": true`;
- `.gitignore` ignora só `.env` e `.env.dev`; sugestão: `.env*` com exceção `!.env.dev.example`;
- `vite.shared.ts:12`: a entrada do site se chama `login`;
- `robots.txt` com caminhos inexistentes, incluindo `Disallow: /.env`, que anuncia um arquivo sensível, e sem `/servicos`;
- `index.html:7` com título e descrição diferentes de `publicPages.json` (o build sobrescreve) (não reverificado);
- `lastModified` desatualizado em `publicPages.json` (não reverificado);
- `GLOSSARIO.md:9` cita `linkedAccount`, que não existe no código;
- `CLAUDE.md:91` lista só 4 skills e omite `/limpar` e `/criar-task`, com `.claude/` no `.gitignore`. Mudar o `CLAUDE.md` é decisão do dono.
**Evidência:** li cada arquivo; `git grep -w linkedAccount` só acha o glossário.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** ajustes pontuais, com o ok do dono para `CLAUDE.md` e `.gitignore`.
**Origem:** 06 (oito achados unidos)

### [texto corrompido] apps/tenders/api/src/collector/repository.db.test.ts:68
**O que:** o título do teste tem `?` no lugar dos acentos ("hist?rico mant?m a vers?o").
**Evidência:** li a linha.
**Confiança:** confirmed
**Severidade:** baixa
**Recomendação:** corrigir os acentos.
**Origem:** 01

---

## SEVERIDADE BAIXA (suspected)

### [trava legada no servidor web] apps/tenders/api/src/collector/repository.ts:205
**O que:** `failExpiredSweeps` pega a trava `collection` (7_274_001) a cada minuto no servidor web (`server.ts:46-52`), por uma única instrução UPDATE. Nesse intervalo de milissegundos, uma coleta que tente a trava sai com "coleta já em execução".
**Evidência:** `repository.ts:205-235`.
**Confiança:** suspected (depende de ainda haver `VARREDURA EXECUTANDO` sem `heartbeatAt` no banco)
**Severidade:** baixa
**Recomendação:** se não houver mais linhas legadas, tirar o ramo e a trava.
**Origem:** 01

### [colunas e tabelas legadas] apps/finance/api/src/db/schema/users.ts:28
**O que:**
- as colunas JSON `categorias` e `cartoes` só são usadas pelas rotas sem uso;
- `dados_financeiros` foi reaproveitada para o código de recuperação de senha (`auth.ts:421`, `passwordRecoveryCode.ts`);
- `payment_id_anual` só serve ao PayPal;
- `ia_sessoes` (`aiSessions.ts`) está declarada e não tem uso.
**Evidência:** `git grep` de cada coluna e tabela.
**Confiança:** suspected (banco)
**Severidade:** baixa
**Recomendação:** nada automático. Só por migration nova, com o dono.
**Origem:** 04 (dois achados unidos)

### [legado de tenant] apps/finance/api/src/utils/accountFilter.ts:17
**O que:** o fallback `conta_id IS NULL` e `ensureUserHasAccount` parecem sobra da migração de Perfil para Conta.
**Confiança:** suspected (banco)
**Severidade:** baixa
**Recomendação:** não remover nenhum filtro de conta sem antes contar as linhas com `conta_id IS NULL` em produção.
**Origem:** 04

### [demais suspeitos baixos] (o mérito depende de produção, de produto ou de cliente externo; não reverificado salvo indicação)
- `scripts/limpar-documentos-teste.ts` (o script npm existe; conferi).
- `scripts/systemd/*` (documentado no README:373-381 como alternativa).
- Cópias em `winnerWriter.ts:262`.
- `createCollectorLogger('info')` em `dailyRoutine.ts:238,295` (conferi).
- `requireCustomerV2` em `customers.ts:23` (o web sempre manda `v=2`; conferi).
- Redirecionamentos legados em `TendersApp.tsx:54`.
- `CustomersScreen` sem lazy.
- Array com spread único em `NewDocument.tsx:96`.
- Proxy de webhook em `finance/api/server.ts:55` (manter até a auditoria do Mercado Pago).
- Fallback 42P01 em `analytics.ts:113`.
- `daily-jobs` igual a `finance:daily-jobs` (conferi; pode haver agendamento usando um dos dois).
- `queryUserId` em `ownerAndAccountWhere.ts`.
- Texto PIX em `firstAccessGuideMessages.ts:47`.
- `?source=` do manifest sem leitura.
- `react-hook-form`, `zod` e `@hookform/resolvers` atendendo um formulário só (conferi).
- `useIncomeSuggestions` quase igual a `useExpenseSuggestions`.
- `packages/ui` guardando estado de Finanças.
- `.env.dev.example` sem `VITE_*` (o Vite lê o `.env` da raiz; o único lido é `VITE_GOOGLE_CLIENT_ID`).
- `build`/`preview` com o alvo combinado.
- Manifest do assistente em todas as páginas do site.
- `docs/tenders-3b-cutover.md`, `.portal/plans/*` (20 arquivos versionados) e `.plans` com instruções antigas: são histórico; **não apagar sem decisão do dono**.

**Origem:** 01 a 06

---

## Rejeitados

- **apps/finance/api/src/server.ts:196** (04), "dado sensível em erro": rejeitado. A API usa Express 4.22.3, que não leva rejeições de handlers assíncronos ao tratador, e não há nenhum `next(err)` nas rotas (`git grep` vazio). Erros de pg ou Drizzle não chegam lá. O que chega são erros de middleware, como CORS, cuja mensagem é a própria origem de quem pediu, e JSON malformado. Sobra higiene opcional: devolver mensagem genérica em 500.
- **tenders.html:13**, parte do achado `index.html:23` (06), "Licitações não usa Figtree": rejeitado nessa parte. A Figtree é usada por `.config-scope` (`TendersShell.tsx:160`, `globals.css:352`) e a Cinzel na `TendersSidebar.tsx:68`. O resto do achado foi mantido.
- **apps/site/src/SiteApp.tsx:101** (06), parte "provedores sem consumidores": a afirmação sobre `FirstAccessGuideProvider` não se sustenta, porque `Dialog` e `Drawer` do `@ui` consomem esse contexto. O achado segue como suspected só pelo tema.
- **Números de linha corrigidos, achados mantidos:** `push.ts:180` é na verdade a linha 65; `notifications.ts:170` é a 16; a contagem de `window.confirm` é 12, não 13.

## Rebaixados ou elevados

- `apps/finance/api/src/routes/plans.ts:109`: de média para **alta**. É bug visível em produção no retorno do pagamento.
- `apps/tenders/web/src/components/ProposalDraftsTab.tsx:362` e `ProposalDocumentsPanel.tsx:31`: de alta para média. É código morto grande, sem efeito em dados.
- `apps/finance/api/src/routes/paypal.ts:79`: de alta para média. Sem consumidor, com preços que não barateiam o acesso e 503 sem credenciais; o risco depende do `.env` de produção.
- `apps/finance/api/src/routes/push.ts:65`: confiança de suspected para confirmed, com a severidade mantida em média.
- **De média para baixa** (higiene, documentação ou duplicação sem efeito para o usuário):
  - Licitações API e coleta: `runs.ts:329`, `repository.ts:205`, `queueCli.ts:76`, `README.md:667`, `README.md:228`, `access.ts:15` (intencional pelo teste), `tenders.http:15`, `tenders.http:450`, `tenderAccess.ts:48`;
  - Licitações web: `PREPARACAO.md:50`, `FavoriteButton.tsx:58`, `DocumentsScreen.tsx:465`, `vault.ts:46`, `RequirementsPanel.tsx:261`, `DocumentsScreen.tsx:363`, `RequirementsPanel.tsx:242`;
  - Finanças API: `setup-dev-db.js:44`, `backfill-empresa-categories.ts:17`, `drizzle.config.ts:2`, `accounts.ts:68`, `db/schema/users.ts:28`;
  - Finanças web: `reportsService.ts:27`, `authService.ts:17`, `FirstAccessGuideCard.tsx:15`, `authOrigin.ts:18`;
  - Site e raiz: `.env.dev.example:45` (no relatório 06), `index.html:26`, `tailwind.config.cjs:27` (`brand-800`).

## Resumo do supervisor

**Números:**
- 209 achados recebidos;
- 13 duplicatas unidas entre áreas, mais a menção do `controls.css` no relatório 02, que não entrava na contagem;
- 1 rejeitado por inteiro e 2 rejeitados em parte;
- restam 195 achados aceitos: cerca de 160 confirmed e cerca de 35 suspected;
- severidade final: 6 alta, 27 média (20 confirmed e 7 suspected) e cerca de 162 baixa;
- 18 severidades rebaixadas ou elevadas, mais 1 mudança de confiança;
- cerca de 50 baixos não reverificados, todos marcados no texto.

**Ordem recomendada de correção:**
1. Tirar o objeto de erro do log em `sendRequestError` de Licitações e no equivalente de Finanças. Hoje uma falha de banco pode gravar CPF, e-mail e hash de senha, e a correção é pequena.
2. Dar chave própria à trava dos avisos de concorrente (7274006). Ela trava avisos ou o acervo de diários sempre que os dois coincidem fora da fila.
3. Remover `DELETE /api/years/:year`, `DELETE /api/users/:id/clear-data` e `/me/cancel` depois que o dono confirmar que não há cliente externo. São destrutivas, sem filtro de conta e sem tela.
4. Corrigir o `backUrl` do checkout para `/app.html` e o rótulo "Validade da procuração" no celular. São dois bugs já visíveis em produção, de uma linha cada.
5. Decidir com o dono o PayPal, a regra de edição de fichas por dependentes (`PATCH /vault/people`), o escopo das notificações por conta e o texto legal do cofre. Todos dependem de produto ou do jurídico.
6. Depois, os médios de comportamento: erro silencioso no `CalendarView`, webp no assistente, `?config=` que não reabre, cache duplicado de propostas, filtro de dono no `DELETE /push/subscribe`, canonical da vitrine e prefixo fixo do R2.
7. Por fim, a limpeza em lote, em PRs pequenos por área: o modo morto de `ProposalDraftsTab` e os dois painéis, as cerca de 20 rotas e 9 aliases sem consumidor de Finanças, a demo fora do bundle do site e o código só de testes.
8. **Regras do projeto:** nada de banco ou schema sai sem migration nova aprovada, e migrations aplicadas não se editam. Os `.env` reais só mudam com confirmação do dono a cada alteração. `.portal/`, `docs/` e `.plans/` são histórico e ficam até o dono decidir.
