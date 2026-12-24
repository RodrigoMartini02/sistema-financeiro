# Plano: Documentos E — pessoas e papéis (só "Representante"; colaborador vira dependente; sem modelos prontos)

## Origem

- Task/arquivo de origem: `.plans/tasks/documentos-E-pessoas-e-papeis.md` (índice em `.plans/tasks/documentos-00-indice.md`)
- Classificação: `fullstack` + `database` (uma migration) + `documentação`
- Aprovado em 23/12/2026 com as decisões: papel gravado `REPRESENTANTE` (Procurador e Representante legal convertidos para ele); "Número de colaboradores" do cliente vira "Número de funcionários"; **os 7 modelos prontos do sistema saem** (decisão do Rodrigo).

## Resumo

A ficha da pessoa passa a ter uma única marcação, **Representante**; quem assina é o Sócio-administrador ou o Representante, com a mesma regra em todo lugar. Saem as variáveis `extra.agent`, `extra.attorney` e `extra.technical` e os 7 modelos prontos do sistema. "Colaborador" vira "dependente" em Licitações (papel `COLABORADOR` → `DEPENDENTE`), inclusive no literal da view `usuario_com_acesso`, por migration.

## Escopo

### Dentro do escopo

- **Papéis de pessoa** (`PERSON_ROLES` em `api/src/domains.ts`): ficam `SOCIO` e `SOCIO_ADMINISTRADOR` (da Receita), `REPRESENTANTE` e `EQUIPE` (valor interno de quem não tem papel, sem aparecer na tela). Saem `REPRESENTANTE_LEGAL`, `PROCURADOR`, `RESPONSAVEL_TECNICO` e `PREPOSTO`.
- **Ficha da pessoa** (`web/src/components/PersonFormDialog.tsx`): o grupo "Papéis na empresa" vira uma única caixa **Representante**; sem ela e sem papel de sócio, a pessoa vai como `EQUIPE`.
- **Quem assina:** constante única `SIGNER_ROLES = ['SOCIO_ADMINISTRADOR', 'REPRESENTANTE']` em `domains.ts`, usada por `documentFields.ts` (`canSign` e o rótulo do cargo: Sócio-administrador, Representante, Sócio), `documentStudio.ts`, `proposalDrafts.ts` e `web/src/components/ProposalDraftsTab.tsx`.
- **Variáveis:** sair `extra.agent`, `extra.attorney` e `extra.technical` (catálogo e resolução em `documentFields.ts`). `signer.*`, `partner.*` e as demais `extra.*` (declaração, poderes, vigência, registro) continuam.
- **Modelos prontos:** sair a lista dos 7 modelos (`models`, `modelPages`, `modelBody` em `web/src/components/documents/models.ts`), o `baseModelType` e as opções `base-*` do `NewDocument.tsx`, e o botão/janela "Modelos iniciais" e a criação a partir deles no `DocumentsScreen.tsx` ("Novo modelo" começa em branco). A função `token` (usada pelo editor e pelo orçamento) fica. Modelos já salvos pelas contas não mudam.
- **"Colaborador" → "dependente"** em Licitações: papel `TENDER_ROLES` (`COLABORADOR` → `DEPENDENTE`), código, telas, mensagens, testes, comentários e documentação (`apps/tenders/api/README.md`, `apps/tenders/PREPARACAO.md`, `AGENT.md`).
- **"Número de colaboradores"** do cliente (`CustomerForm.tsx`, `ProductSelector.tsx`, mensagem em `customerInput.ts`, teste em `pricingRules.test.ts`) vira "Número de funcionários".
- **Migration `0037`:**
  - recria a view `licitacoes.usuario_com_acesso` com o literal `'DEPENDENTE'` (mesmas colunas e tipos);
  - converte `licitacoes.pessoa.papeis`: `REPRESENTANTE_LEGAL` e `PROCURADOR` → `REPRESENTANTE`; remove `RESPONSAVEL_TECNICO` e `PREPOSTO`; sem repetição; vazio → `{EQUIPE}`; `EQUIPE` sai quando há outro papel.

### Fora do escopo

- Documentos na ficha e obrigatórios (task F).
- Migrations já aplicadas (0001, 0002, 0006): os comentários delas citam "colaborador", mas não podem ser editadas (o runner confere a assinatura).
- O tipo interno de usuário `membro` e as rotas `/team` (não usam "colaborador").
- "Contador" como profissão em `partnerImport.ts`.
- Coletor do PC: não precisa ser republicado (só compara o papel com `TITULAR`).

## Leitura de Contexto

- `COLABORADOR` gravado só existe no literal da view (`0006_vault.sql`); o papel de acesso é calculado no código (`api/src/services/access.ts`). O coletor (`collector/documentNotifications.ts`) e o envio (`services/notificationDelivery.ts`) só comparam com `TITULAR`, então o literal da view pode mudar em qualquer ordem.
- `pessoa.papeis` (`0006`) só tem `CHECK (cardinality(papeis) >= 1)`; não há lista de valores no banco.
- Assinante hoje: `canSign` aceita `REPRESENTANTE_LEGAL`, `SOCIO_ADMINISTRADOR` e `PROCURADOR`; `proposalDrafts.ts` e `ProposalDraftsTab.tsx` listam só `REPRESENTANTE_LEGAL` e `PROCURADOR` (regras diferentes).
- `extra.agent/attorney/technical` saem de `unique(...)` dos papéis Preposto, Procurador e Responsável técnico; os modelos prontos que os usavam (Credenciamento, Procuração, Indicação de responsável técnico) saem com os 7.
- "Colaborador": 128 ocorrências em 41 arquivos de `apps/tenders/{api,web}/src`; 4 delas (número de funcionários do cliente) têm outro sentido.

## Impacto por Área

### Frontend

Ficha da pessoa, Dependentes, telas de bloqueio e acesso, editor de documentos (sem modelos prontos), "Novo documento", cadastro de clientes e produtos (rótulo).

### Backend

Acesso, login, equipe, cofre, notificações, variáveis dos modelos, rascunhos de proposta.

### Banco de Dados

Migration `0037` (view e conversão de `papeis`). Aplicar local e em produção só com confirmação.

### Infra/Deploy

Ordem em produção:
1. prévia só de leitura (pessoas por papel; modelos salvos que usam `extra.agent`, `extra.attorney` ou `extra.technical`);
2. push (deploy da API e do app);
3. `0037` logo em seguida (nos minutos entre o deploy e a migration, quem está como Representante legal ou Procurador não aparece como assinante).

## Arquivos Provavelmente Afetados

- API: `src/domains.ts`, `src/db/schema.ts`, `src/db/identity.ts`, `src/services/access.ts`, `src/middleware/tenderAccess.ts`, `src/services/team.ts`, `src/routes/team.ts`, `src/services/accountMemberCreation.ts`, `src/services/memberInput.ts`, `src/services/login.ts`, `src/services/loginDocument.ts`, `src/services/registration.ts`, `src/services/documentConflicts.ts`, `src/services/domainLists.ts`, `src/services/customerInput.ts`, `src/services/documentFields.ts`, `src/services/documentStudio.ts`, `src/services/proposalDrafts.ts`, `src/services/vaultPeople.ts`, `src/services/vaultDocuments.ts`, `src/collector/documentNotifications.ts`, testes (`*.test.ts`, `*.db.test.ts`), `migrations/0037_dependent_and_representative.sql`, `README.md`
- Web: `src/components/PersonFormDialog.tsx`, `src/components/ProposalDraftsTab.tsx`, `src/components/CustomerForm.tsx`, `src/components/commercial/ProductSelector.tsx`, `src/components/documents/models.ts`, `src/components/documents/NewDocument.tsx`, `src/screens/DocumentsScreen.tsx`, `src/screens/GateScreens.tsx`, `src/utils/gateState.ts`, `src/hooks/useTeamAccess.ts`, `src/hooks/useTenderAccess.ts`, `src/services/tendersApiError.ts`, `src/types.ts`, `src/utils/vault.ts`, testes (`studio.test.ts`, `tendersUtils.test.ts` e outros)
- Docs: `apps/tenders/PREPARACAO.md`, `AGENT.md`

## Estratégia de Implementação

1. `domains.ts`: `TENDER_ROLES` com `DEPENDENTE`, `PERSON_ROLES` novo e `SIGNER_ROLES`; corrigir o que o typecheck apontar na API e no app.
2. Assinante e variáveis em `documentFields.ts`, `documentStudio.ts`, `proposalDrafts.ts` e `ProposalDraftsTab.tsx`.
3. Ficha da pessoa com a caixa Representante.
4. Remover os modelos prontos (`models.ts`, `NewDocument.tsx`, `DocumentsScreen.tsx`), mantendo `token`.
5. Trocar "colaborador" por "dependente" (e "colaboradores" do cliente por "funcionários") em código, mensagens, testes, comentários e docs; busca final sem ocorrências fora das migrations antigas.
6. Migration `0037` e aplicação no banco local (com confirmação); testes de banco.

## Segurança, Dados e Multi-Tenant

A autorização titular × dependente não muda: só o nome do papel. Os testes de acesso, equipe, cofre, login e assinatura (`access.db.test.ts`, `accessAuth.db.test.ts`, `team.db.test.ts`, `routes.db.test.ts`, `subscription.db.test.ts`, `vaultDocuments.db.test.ts`) precisam seguir passando com `DEPENDENTE`. Conta continua isolada por `conta_id`.

## Validações Necessárias

- `npm --prefix apps/tenders/api run build` e testes; `test:tenders-db` depois da `0037` no banco local; `npm test --workspace apps/tenders/web`; `npm run typecheck`; `npm run build:tenders`.
- Busca: nenhuma ocorrência de "colaborador" em `apps/tenders` fora de `migrations/0001`, `0002` e `0006`; nenhuma de `REPRESENTANTE_LEGAL`, `PROCURADOR` (papel), `RESPONSAVEL_TECNICO`, `PREPOSTO`, `extra.agent`, `extra.attorney`, `extra.technical`, `modelBody`, `modelPages` e "Modelos iniciais".
- Teste visual (banco local, conta de teste): ficha da pessoa com só Representante; documento gerado com o assinante certo; "Novo documento" e "Modelos de documentos" sem modelos prontos; telas de acesso do dependente; cadastro de cliente com "Número de funcionários".

## Testes Recomendados

- Conversão de papéis (função pura no app ou na API, se houver; senão, conferência da `0037` no banco local).
- Assinante: Sócio-administrador e Representante assinam; Sócio e Equipe não.
- Leitura e edição de pessoa só com os papéis novos (papel antigo recusado).
- Acesso do dependente igual ao do antigo colaborador.

## Riscos e Pontos de Atenção

- Janela curta entre o deploy e a `0037` (assinantes antigos não reconhecidos).
- Modelos salvos com as variáveis removidas ficam com o espaço vazio; a prévia diz se existem.
- Contas novas começam sem nenhum modelo pronto.

## Perguntas em Aberto

Nenhuma.

## Critérios de Aceite

- Ficha da pessoa com só a marcação Representante.
- Documentos gerados com assinante correto (Sócio-administrador ou Representante).
- Sem modelos prontos do sistema; modelos da conta continuam.
- Nenhuma ocorrência de "colaborador" em Licitações (código, telas, testes, docs), fora das migrations já aplicadas; papel gravado como `DEPENDENTE`.
- Testes e builds passam.

## Instruções Para /implementar

- Seguir a estratégia na ordem; aplicar a `0037` no banco local só com confirmação.
- Teste visual obrigatório com a conta de teste local.
- Sem commit, push ou deploy.
