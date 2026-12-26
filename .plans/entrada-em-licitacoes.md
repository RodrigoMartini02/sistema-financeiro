# Plano de Implementação: Entrada em Licitações

## Origem

- Arquivo de especificação: análise do login e dos dependentes na conversa de 26/12/2026 e parecer do agente gestor (`.claude/agents/gestor.md`).
- Data do planejamento: 2026-12-26
- Classificação: `frontend + backend + database`

## Resumo

Três entregas para facilitar a entrada em Licitações:
- **A.** Os documentos obrigatórios pendentes deixam de bloquear o app: a consulta fica livre e só a preparação e o Comercial ficam presos.
- **B.** A troca entre contas sai.
- **C.** O login passa a ser só por e-mail, a conta pode ser criada pelo Google e a senha passa a ser opcional.

Não há contas reais: não há transição nem compatibilidade com usuários antigos. Finanças não é tocado.

## Escopo

### Dentro do escopo

- **A**
  - Trava de documentos invertida (lista do que fica preso).
  - Faixa fixa de pendência em todas as telas.
  - Bloqueio só dentro das áreas presas, com a lista para anexar.
  - Pendências no perfil de titular e dependente.
  - Telas do dependente ("sem acesso" e "assinatura vencida") com "Conferir de novo" e conferência ao voltar à aba.
- **B**
  - A trava do módulo deixa de ler `accountId`.
  - `availableAccounts` e o campo `accounts` de `GET /access` saem.
- **C**
  - Login só por e-mail.
  - Cadastro pelo Google com passe de cadastro e formulário da empresa.
  - Coluna `senha` aceitando vazio (migration).
  - "Criar senha" em Meus dados e em "Esqueci a senha".
- README de Licitações atualizado.

### Fora do escopo

- Finanças (API, app e o modo Finanças da tela de login compartilhada).
- Várias empresas no mesmo login.
- Reset do banco.
- Configuração do Google (URIs) e qualquer `.env`.
- Mudar a exigência de anexos na ficha nova do dependente (continua como hoje).

## Leitura de contexto

- `/CLAUDE.md`, `/AGENT.md` (não há `frontend/AGENT.md` nem `backend/AGENT.md` neste repositório).
- `apps/tenders/api/README.md` (login, documentos obrigatórios, /access, equipe).
- `.plans/documentos-F-cadastro-e-bloqueio.md` (decisão "bloqueio também na API", revisada aqui).
- `.plans/alterar-senha-em-meus-dados.md`.
- API:
  - `src/routes/auth.ts`, `src/routes/index.ts`, `src/routes/overview.ts`, `src/routes/profile.ts`, `src/routes/vault.ts`;
  - `src/services/login.ts`, `src/services/loginDocument.ts`, `src/services/authTokens.ts`, `src/services/googleAuth.ts`, `src/services/registration.ts`, `src/services/access.ts`, `src/services/passwordRecovery.ts`, `src/services/profile.ts`;
  - `src/middleware/authenticate.ts`, `src/middleware/tenderAccess.ts`, `src/db/identity.ts`.
- App:
  - `src/TendersApp.tsx`, `src/screens/GateScreens.tsx`, `src/hooks/useTenderAccess.ts`;
  - `src/services/tendersApi.ts`, `src/services/session.ts`, `src/main.tsx`.
- Site: `src/screens/public/LoginPage.tsx`, `src/screens/public/TendersRegistrationForm.tsx`, `src/services/authService.ts`.

## Impacto por área

### Frontend

**App de Licitações (`apps/tenders/web`)**
- `TendersApp.tsx`:
  - o estado `documentsPending` deixa de trocar o app inteiro;
  - o app abre normalmente e o shell mostra a faixa.
- Faixa fixa no topo de todas as telas:
  - texto "Há documentos obrigatórios pendentes" e link para a lista de pendências;
  - some quando `documentsPending` chega a 0.
- Áreas presas (preparação, rascunhos, estúdio, IA de proposta, clientes, Comercial):
  - o 403 `TENDERS_DOCUMENTS_PENDING` mostra, no lugar da área, a lista (`RequiredDocumentsList`) com o anexo ali mesmo;
  - ao concluir, o app invalida `tendersQueryKeys.access` e a área carrega.
- Perfil: lista de pendências para o titular (empresa, ele e fichas sem login) e para o dependente (dele).
- `NoAccessScreen` e a tela de assinatura vencida do dependente:
  - botão "Conferir de novo" (invalida o acesso);
  - `refetchOnWindowFocus` ligado só na consulta de acesso enquanto o estado for de bloqueio.
- Tipo `TenderAccess`: sai `accounts`.
- Meus dados: "Criar senha" quando a conta não tem senha (o perfil passa a informar `hasPassword`), "Alterar senha" quando tem.

**Site (`apps/site`), só no modo Licitações (`context="tenders"`)**
- Campo de login "E-mail" (`type="email"`).
- Sai o tratamento das mensagens de CPF/CNPJ.
- Retorno do Google com passe de cadastro: abre `TendersRegistrationForm` em modo Google (sem e-mail e senha, com o e-mail exibido e o nome vindo do Google) e envia a `POST /auth/google/register`.
- O modo Finanças fica igual.

### Backend

**Entrega A**
- `createRequireRequiredDocuments` passa a prender só quem tem pendência e só os prefixos `/preparations`, `/proposal-drafts`, `/document-studio`, `/proposal-ai`, `/customers` e `/commercial`. O resto passa sem conferir.
- Uma função pura `requiresCompleteDocuments(method, path)` substitui `isAllowedWithPendingDocuments`.
- Mantém o cache de 1 min de quem está em dia.

**Entrega B**
- `resolveTenderAccess` sem `requestedAccountId`:
  - dependente: a conta do vínculo;
  - titular: a conta dele (a padrão, depois a mais antiga).
- `createRequireTenderAccess` deixa de ler `accountId`.
- `TenderAccess` sem `availableAccounts`, e `GET /access` sem `accounts`.
- A cobrança (`routes/billing.ts`) mantém `accountId`, conferido contra o dono.

**Entrega C**
- **Login por senha (`services/login.ts`):**
  - `signInWithPassword` busca só por e-mail;
  - conta sem senha recebe 401 com "Esta conta entra pelo Google. Use 'Continuar com Google' ou crie uma senha em 'Esqueci a senha'.";
  - sai `pickLoginByDocument`.
- **Rota de login (`routes/auth.ts`):** `/login` valida `email` (formato) e `senha`, com o rate limiter por `email`.
- **Google (`services/googleAuth.ts`, `services/login.ts`, `routes/auth.ts`):**
  - `readGoogleProfile` também devolve o nome (`name`, `given_name`/`family_name`);
  - `/google` com e-mail cadastrado faz o login de hoje;
  - sem cadastro, responde `200 { success: true, data: { signupRequired: true, signupToken, email, name } }`.
- **Passe de cadastro (`services/authTokens.ts`):**
  - JWT HS256 com `TENDERS_JWT_SECRET`, público `licitacoes-cadastro-google`, validade de 15 min e conteúdo `{ email, googleId, name }`;
  - `verifyTendersToken` (público `licitacoes`) recusa esse passe, e o verificador do passe recusa o token de sessão.
- **Cadastro pelo Google (`POST /auth/google/register { signupToken, razao_social, nome_fantasia?, documento, data_abertura?, nome_responsavel?, aceite dos termos }`):**
  - confere o passe;
  - recusa se o e-mail já tiver cadastro (409);
  - cria o titular com `senha = null`, `google_id`, nome do Google e o teste de 15 dias, pelo mesmo `createCompanyOwner` da `registration.ts`, que passa a aceitar a senha opcional;
  - o rate limiter vale para este cadastro também.
- **Senha:**
  - `profile.ts`, `passwordRecovery.ts` e `team.ts` funcionam com a senha vazia;
  - a primeira senha incrementa `versao_senha`, como a troca;
  - o perfil expõe `hasPassword`.

### Banco de dados

- Migration nova em `apps/tenders/api/migrations`: `ALTER TABLE usuarios ALTER COLUMN senha DROP NOT NULL`.
  - Conferir o schema real da tabela e a numeração. Hoje a última é `0039`, então a nova deve ser `0040`.
  - Só no banco de Licitações.
- Drizzle (`db/identity.ts`): `password` sem `.notNull()`.
- Sem tabelas novas.
- Não se aplica a usuários já existentes: todos têm senha.

Atenção: migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

- Sem env vars novas: o passe usa `TENDERS_JWT_SECRET`.
- O endereço de retorno do Google não muda.
- **Ordem na produção da entrega C:** aplicar a migration antes de publicar a API que cria usuário sem senha. A API antiga convive com a coluna que aceita vazio.
- O site e o app de Licitações publicam pela Render ao subir, então cada push precisa de confirmação.

## Arquivos provavelmente afetados

- `apps/tenders/api/src/middleware/tenderAccess.ts`, `src/routes/index.ts`
- `apps/tenders/api/src/services/access.ts`, `src/routes/overview.ts`
- `apps/tenders/api/src/services/login.ts`, `src/services/loginDocument.ts` (sai), `src/services/loginDocument.test.ts` (sai)
- `apps/tenders/api/src/routes/auth.ts`, `src/services/authTokens.ts`, `src/services/googleAuth.ts`, `src/services/registration.ts`
- `apps/tenders/api/src/services/profile.ts`, `src/services/passwordRecovery.ts`, `src/routes/profile.ts`, `src/db/identity.ts`
- `apps/tenders/api/migrations/0040_optional_password.sql` (nome a confirmar)
- `apps/tenders/api/README.md`
- Testes `.db.test.ts` e `.test.ts` correspondentes (auth, access, accessAuth, routes, requiredDocuments, profile, googleAuth, authTokens)
- `apps/tenders/web/src/TendersApp.tsx`, `src/screens/GateScreens.tsx`, `src/hooks/useTenderAccess.ts`, `src/services/tendersApi.ts`
- `apps/tenders/web/src/layout/` (shell e faixa), as telas das áreas presas e o perfil (Meus dados e `OwnerProfileDialog`)
- `apps/site/src/screens/public/LoginPage.tsx`, `TendersRegistrationForm.tsx`, `apps/site/src/services/authService.ts`
- `.plans/documentos-F-cadastro-e-bloqueio.md` (nota da revisão)

## Estratégia de implementação

### Entrega A

1. Na API, escrever `requiresCompleteDocuments` com testes unitários (prefixos presos, livres e métodos).
2. Trocar o uso no middleware, mantendo o cache de quem está em dia.
3. Ajustar os testes de rotas.
4. No app, tirar a troca do app inteiro em `TendersApp.tsx`. Criar a faixa no shell e o bloqueio dentro das áreas presas pelo evento `documents-pending`, que já existe.
5. Levar a lista de pendências ao perfil do titular e do dependente.
6. Nas telas do dependente: "Conferir de novo" e a conferência ao voltar à aba.
7. Atualizar o README e anotar a revisão em `documentos-F`.
8. Rodar as validações e depois /finalizar.

### Entrega B

1. Tirar `requestedAccountId` de `resolveTenderAccess` e da trava, e `availableAccounts` do tipo.
2. Tirar `accounts` de `GET /access` e do tipo no app.
3. Atualizar os testes (`access.db.test.ts`, `accessAuth.db.test.ts`, rotas) e o README.
4. Rodar as validações e depois /finalizar.

### Entrega C

1. Escrever a migration e ajustar o Drizzle. Não aplicar: pedir confirmação.
2. Login por e-mail em `login.ts` e `auth.ts`. Remover `loginDocument.ts` e o teste dele.
3. Criar o passe de cadastro em `authTokens.ts`, com testes de público, validade e adulteração.
4. Ajustar o Google: nome no perfil, `signupRequired` e `POST /auth/google/register` reaproveitando `createCompanyOwner`.
5. Senha opcional em perfil, recuperação e equipe, mais `hasPassword` no perfil.
6. No site, modo Licitações: campo "E-mail" e formulário da empresa em modo Google.
7. No app: "Criar senha" em Meus dados.
8. Atualizar o README.
9. Rodar as validações e depois /finalizar. Na produção: migration (com confirmação) → push.

## Regras de negócio identificadas

- Com documento obrigatório pendente, a pessoa consulta tudo (editais, contratos, concorrentes, CNPJ, buscas, favoritos, notificações, painel, cofre, perfil, empresa, equipe). Não usa preparação, rascunhos, estúdio, IA de proposta, clientes nem Comercial.
- Pendência é por pessoa:
  - o titular responde pela empresa, por ele e pelas fichas sem login;
  - o dependente responde pelas dele.
- A ficha nova do dependente só salva com os documentos obrigatórios anexados.
- Cada login tem uma empresa só. O dependente usa a empresa do vínculo.
- **Login:**
  - só por e-mail e senha, ou pelo Google;
  - a conta criada pelo Google não tem senha até a pessoa criar uma;
  - o cadastro pelo Google sempre cria um titular de empresa com CNPJ conferido na Receita e teste de 15 dias;
  - o dependente entra pelo Google quando o e-mail dele bate.

## Regras multi-tenant e segurança

- A conta continua resolvida só no servidor. Depois da entrega B, o cliente não escolhe mais a conta em nenhuma rota do módulo, e a cobrança confere o `accountId` contra o dono.
- O passe de cadastro tem público próprio e validade de 15 min, e nunca é aceito como sessão.
- O cadastro confere de novo que o e-mail do passe não tem conta, para evitar corrida.
- O e-mail do Google precisa estar confirmado (já conferido em `googleAuth.ts`).
- Conta sem senha nunca passa no login por senha. A comparação com bcrypt não roda sem hash.
- A primeira senha e a troca incrementam `versao_senha`, o que derruba as outras sessões.
- Mensagens sem dado interno. Os logs registram só o tipo da falha.
- As pendências de uma pessoa só aparecem para ela e para o titular da mesma conta.

## Validações necessárias

- `POST /auth/login`: `email` em formato de e-mail e `senha` não vazia.
- `POST /auth/google/register`:
  - `signupToken` válido (assinatura, público e validade);
  - CNPJ com 14 dígitos válido e consultado na Receita;
  - razão social obrigatória;
  - aceite dos termos.
- `PATCH /profile` com `newPassword`: mínimo de 8 caracteres e login recente, como hoje, também para criar a primeira senha.
- `GET /access`: sem `accountId` na query (ignorado). A cobrança mantém a validação de `accountId`.

## Testes necessários

### Frontend

- Faixa aparece com pendência e some sem ela.
- Área presa mostra a lista de pendências e libera ao concluir.
- Área livre funciona com pendência.
- "Conferir de novo" e a conferência ao voltar à aba nas telas do dependente.
- Modo Licitações da tela de login com o campo "E-mail".
- Formulário da empresa em modo Google, sem e-mail e senha.
- Modo Finanças inalterado.
- "Criar senha" e "Alterar senha" conforme `hasPassword`.

### Backend

- `requiresCompleteDocuments`: cada prefixo preso e livre, e os métodos.
- Middleware: com e sem pendência, para titular e dependente, e o cache de quem está em dia.
- `/access` sem `accounts`. O titular com `accountId` alheio fica na própria conta. A cobrança segue funcionando.
- Login:
  - por e-mail funciona;
  - por CPF ou CNPJ dá 400;
  - conta sem senha dá 401 com a mensagem de Google.
- Passe:
  - vencido, adulterado, com outro público ou usado como sessão: recusado;
  - um token de sessão usado como passe: recusado.
- Cadastro pelo Google:
  - cria titular sem senha, com `google_id` e teste;
  - e-mail já cadastrado dá 409;
  - CNPJ inválido ou não encontrado;
  - Receita indisponível dá 503.
- Criar senha em Meus dados e por "Esqueci a senha" incrementa `versao_senha`.

### E2E

- Sem suíte E2E no repositório: validar à mão no ambiente local (cadastro pelo Google, login por e-mail, consulta com pendência e preparação presa).

## Comandos de validação sugeridos

```bash
cd apps/tenders/api && node ./node_modules/typescript/bin/tsc --noEmit -p .
cd apps/tenders/api && node ./node_modules/tsx/dist/cli.mjs --test 'src/*.test.ts' 'src/**/*.test.ts'
npm --prefix apps/finance/api run typecheck   # confirmar que Finanças não mudou, se o script existir
npm run typecheck
npm test
npm run build:main
npm run build:tenders
```

## Riscos e pontos de atenção

- A falta de documento só aparece na hora de preparar, às vezes perto do prazo do edital. A faixa fixa e o aviso de vencimento em 5 dias mitigam.
- A migration precisa ir ao banco antes da API que cria usuário sem senha. Aplicar só com confirmação.
- A tela de login é compartilhada: cada mudança fica atrás de `context="tenders"`, com teste do modo Finanças.
- O passe de cadastro mal separado da sessão abriria acesso. Por isso o público próprio e os testes cruzados.
- Os usuários de teste que entram por CPF ou CNPJ passam a entrar pelo e-mail.
- `.plans/documentos-F` registrava o bloqueio geral: a revisão precisa ficar anotada para não ser desfeita depois.
- Push pode acionar autodeploy na Render: cada entrega publica só com confirmação.

## Perguntas em aberto

- Conferir na implementação o schema real de `usuarios.senha` no banco de Licitações e o próximo número livre de migration (0040 se nada novo entrar no main).

## Critérios de aceite do plano

- Com documento pendente, o titular e o dependente consultam editais e contratos normalmente e veem a faixa. Preparação, rascunhos, estúdio, IA de proposta, clientes e Comercial mostram as pendências e liberam ao anexar, sem sair.
- O dependente sem acesso ou com assinatura vencida volta a entrar com "Conferir de novo" ou ao voltar à aba, sem sair e entrar.
- `GET /access` não tem mais `accounts`, e nenhuma rota do módulo aceita outra conta.
- O login de Licitações aceita só e-mail. O de Finanças fica igual.
- "Continuar com Google" com e-mail novo leva ao formulário da empresa e termina no app com teste de 15 dias, sem senha.
- A conta sem senha entra pelo Google e pode criar senha em Meus dados ou em "Esqueci a senha".
- Suítes, typecheck e builds passando.
- README atualizado.

## Observações para a skill implementar

- Usar este plano como fonte principal. Implementar uma entrega por vez (A → B → C), cada uma com /implementar e /finalizar.
- Não executar a migration sem confirmação explícita. O banco aponta para produção.
- Não mexer em Finanças, `.env`, Render nem na configuração do Google.
- Reaproveitar `RequiredDocumentsList`, o evento `documents-pending`, `createCompanyOwner` e o fluxo de troca de senha existente. Não criar padrões paralelos.
- No Music, a proteção de pastas pode bloquear a criação de arquivos: usar o node do sistema quando o Write falhar.
