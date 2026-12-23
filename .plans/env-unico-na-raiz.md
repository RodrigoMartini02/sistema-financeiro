# Plano: `.env` e `.env.dev` únicos na raiz

## Origem

- Task/arquivo de origem: pedido do Rodrigo em conversa (23/12/2026): "um `.env` para produção e um `.env.dev`, mas na raiz, não um para cada módulo".
- Classificação: `infra/deploy` (configuração local) + `documentação`.
- Aprovado com as três recomendações em 23/12/2026. Task separada da B, com commit próprio.

## Resumo

Manter o `.env` da raiz como o arquivo de produção (como hoje) e juntar `apps/finance/api/.env.dev` e `apps/tenders/api/.env.dev` num único `.env.dev` na raiz. Scripts, runners de migrations, modelo e documentação passam a apontar para a raiz; os dois arquivos das APIs são apagados depois da validação.

## Escopo

### Dentro do escopo

- Criar `.env.dev` na raiz com as chaves locais das duas APIs.
- Trazer para o `.env` da raiz, como comentário identificado, as URLs de produção de Finanças hoje comentadas em `apps/tenders/api/.env.dev`.
- Apontar `DOTENV_CONFIG_PATH` dos scripts das duas APIs para `../../../.env.dev`.
- Runners de migrations das duas APIs: banco local lido do `.env.dev` da raiz.
- Mover `apps/tenders/api/.env.dev.example` para `.env.dev.example` na raiz, com as chaves das duas APIs, sem valores.
- Atualizar documentação e comentários que citam o `.env.dev` por API.
- Apagar `apps/finance/api/.env.dev` e `apps/tenders/api/.env.dev`.

### Fora do escopo

- Variáveis da Render (painel) e o `collector.env` do coletor do PC (`C:\tmp\coletor\collector.env`): não mudam.
- Ativar `DATABASE_URL` de produção de Finanças no `.env` da raiz.
- Corrigir os nomes das chaves do Pluggy (fica como comentário para o Rodrigo acertar).
- Renomear chaves ou mudar como o código lê cada variável.
- Task B (segue pendente: posse das tabelas locais, migrations locais, testes de banco e teste visual).
- `docs/tenders-3b-cutover.md`: roteiro histórico, não muda.

## Leitura de Contexto

- Carregamento: as duas APIs só leem arquivo quando `DOTENV_CONFIG_PATH` está definido (`apps/tenders/api/src/config/environment.ts`, `apps/finance/api/src/config/environment.ts`), e o dotenv **não sobrescreve** variáveis já definidas no processo. Uma variável definida no script (`set X=...&&`) vale mais que o arquivo.
- Servidor de Licitações só carrega arquivo fora de produção (`src/server.ts:19`); porta padrão 3011 (`src/server.ts:22`). Finanças: porta padrão 3010 (`src/server.ts:10`).
- Runners: `readEnvironment` em `apps/{tenders,finance}/api/scripts/migrations.ts` usa `path.join(database === 'local' ? API_DIR : ROOT_DIR, envFile)`; `envFile` vem de `src/utils/migrationProjects.ts` (`.env.dev` local, `.env` produção). As travas de URL (`localhost:5433/...` local, `.render.com` produção) ficam como estão.
- Vite (`vite.config.ts` na raiz) lê o `.env` da raiz (`VITE_GOOGLE_CLIENT_ID`); não lê `.env.dev`.
- `.gitignore` já ignora `.env` e `.env.dev` em qualquer pasta; `.env.dev.example` continua versionado.
- Comparação de valores (feita sem exibi-los):
  - iguais nos dois arquivos: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (a última ocorrência do arquivo de Finanças, que é a efetiva);
  - diferentes: `PORT` (3010/3011), `BACKEND_URL` (localhost:3010/3011), `FRONTEND_URL` (vazia em Finanças, `http://localhost:5173` em Licitações);
  - só em Finanças, lidas também por Licitações: `NODE_ENV`, `JWT_EXPIRES_IN`, `DATABASE_URL` (só para a trava de bancos diferentes), `ALLOWED_ORIGINS`, `EMAILJS_*`, `MP_ACCESS_TOKEN` (de produção), `TENDERS_ARCHIVE_*` e `TENDERS_STORAGE_PREFIX=local` (aliases do R2 em `src/collector/config.ts:229-233`);
  - sem uso: `VITE_GOOGLE_CLIENT_ID` no arquivo de Finanças (valor diferente do da raiz); `pluggy=` (o código lê `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_OWNER_USER_ID`, `PLUGGY_WEBHOOK_SECRET`); a primeira ocorrência repetida de `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` em Finanças.

## Impacto por Área

### Frontend

Nenhum. O Vite segue lendo o `.env` da raiz.

### Backend

- Licitações local passa a receber as chaves de Finanças listadas acima. Efeitos aceitos (decisão 1): e-mails reais pelo EmailJS, Mercado Pago com token de produção (pagamento feito no app local cobra de verdade, como já acontece em Finanças local) e R2 real na pasta `local`.
- `FRONTEND_URL` de Finanças local passa de vazia para `http://localhost:5173`.
- `ALLOWED_ORIGINS=http://localhost:5173` passa a valer também para Licitações local (o app usa o proxy do Vite).

### Banco de Dados

Nenhuma migration. Os runners mudam só o lugar do arquivo local; as travas de URL continuam.

### Infra/Deploy

Render e coletor do PC não são afetados. Push só com confirmação.

## Arquivos Provavelmente Afetados

- `.env.dev` (novo, fora do git), `.env` (comentários de referência), `.env.dev.example` (novo, versionado).
- Apagados: `apps/finance/api/.env.dev`, `apps/tenders/api/.env.dev`, `apps/tenders/api/.env.dev.example`.
- `apps/tenders/api/package.json`: `dev` (com `BACKEND_URL=http://localhost:3011`), `test:tenders-db`, `tenders:dev`, `tenders:create-admin:dev`.
- `apps/finance/api/package.json`: `dev`, `test:finance-db`.
- `apps/tenders/api/scripts/migrations.ts`, `apps/finance/api/scripts/migrations.ts` (`readEnvironment`).
- Comentários/mensagens: `apps/finance/api/scripts/attachments.ts`, `apps/finance/api/scripts/setup-dev-db.js`, `apps/finance/api/src/utils/migrationProjects.ts` (comentário), `apps/tenders/api/src/collector/dbTestSupport.ts` (comentário), `apps/tenders/api/src/cli/createAdmin.ts` (comentário, já cita `../../../.env.dev`).
- Docs: `CLAUDE.md` (linha "Cada API lê seu próprio arquivo..."), `AGENT.md` (se houver a mesma regra), `apps/tenders/api/README.md` (linhas 109, 200, 246, 515, 536, 1038). `.claude/skills/run/SKILL.md` já cita `../../../.env.dev`; conferir.

## Estratégia de Implementação

1. Gerar o `.env.dev` da raiz por script, sem imprimir valores:
   - blocos comentados: comum (`NODE_ENV`, `FRONTEND_URL=http://localhost:5173`, `BACKEND_URL` de Finanças, `ALLOWED_ORIGINS`, `REQUEST_LIMIT`, `GOOGLE_*`, `EMAILJS_*`, `MP_*`, R2 `TENDERS_ARCHIVE_*`/`TENDERS_STORAGE_PREFIX`), Finanças (`DATABASE_URL`, `DB_SCHEMA`, `JWT_*`, `VAPID_*`, `MASTER_*`, `DEFAULT_ADMIN_*`, `EXPENSE_ALERTS_CRON_SECRET`), Licitações (`TENDERS_DATABASE_URL`, `TENDERS_JWT_SECRET`, admin local em comentário);
   - sem `PORT` (padrões 3010 e 3011 no código), com nota no arquivo;
   - sem `VITE_GOOGLE_CLIENT_ID` e sem a primeira ocorrência de `GOOGLE_*`;
   - `pluggy` como comentário com a nota dos nomes que o código lê.
2. Acrescentar ao `.env` da raiz, como comentário identificado, as URLs de produção de Finanças (interna e externa). Nada ativado.
3. Ajustar scripts, runners, comentários e docs.
4. Criar `.env.dev.example` na raiz e apagar o de `apps/tenders/api`.
5. Validar (abaixo) e só então apagar os dois `.env.dev` das APIs.

## Segurança, Dados e Multi-Tenant

- Nunca imprimir valores; conferências só por nome de chave, host mascarado ou booleano.
- Cada alteração de `.env`/`.env.dev` já foi revisada neste plano (o que entra, o que sai); qualquer desvio volta para confirmação.
- As travas que impedem local cair em produção continuam: URL local exigida pelos runners e pelos testes de banco; prefixo `producao` do R2 recusado com o banco local.
- Sem mudança de isolamento por conta.

## Validações Necessárias

- `migrations:status -- --banco local` nas duas APIs, lendo o arquivo da raiz.
- `migrations:status -- --banco producao` nas duas APIs só lê o `.env` da raiz; rodar apenas se o Rodrigo quiser (não grava).
- Subir as duas APIs (3010 e 3011) e o app pelo `npm run dev`; login local em Licitações.
- `npm --prefix apps/tenders/api run test:tenders-db` lendo o arquivo da raiz (depois da posse das tabelas, que é da B).
- `npm run typecheck`, `npm test`, testes das duas APIs, `build:main` e `build:tenders`.
- Conferir `git status`: nenhum `.env`/`.env.dev` versionado; `.env.dev.example` sem valores.

## Testes Recomendados

Sem teste novo: a mudança é de caminho. Os testes existentes dos runners (`migrationProjects.test.ts`) e do carregamento (`environment.test.ts`) devem seguir passando.

## Riscos e Pontos de Atenção

- Licitações local com EmailJS, Mercado Pago de produção e R2 reais (aceito).
- Quem rodar comando de outra pasta com `DOTENV_CONFIG_PATH=.env.dev` relativo passa a ter erro de arquivo ausente (é o comportamento esperado: arquivo explícito ausente é erro).
- Apagar os arquivos antigos só depois de validar o novo; até lá eles ficam como cópia.

## Perguntas em Aberto

Nenhuma. Decisões tomadas:
1. Licitações local herda EmailJS, Mercado Pago de produção e R2 (pasta `local`).
2. URLs de produção de Finanças vão para o `.env` da raiz só como comentário; `DATABASE_URL` não é ativada.
3. Saem `VITE_GOOGLE_CLIENT_ID` do arquivo de Finanças e a primeira ocorrência de `GOOGLE_*`; `pluggy` fica como comentário.

## Critérios de Aceite

- Só existem `.env` e `.env.dev` na raiz (mais o `.env.dev.example` versionado); nenhum `.env.dev` nas APIs.
- As duas APIs sobem localmente nas portas 3010 e 3011 e os runners locais acham o banco.
- Documentação sem referência ao `.env.dev` por API.
- Nenhum valor secreto impresso ou versionado.

## Instruções Para /implementar

- Seguir a ordem da estratégia; gerar arquivos de ambiente por script, sem exibir valores.
- Não apagar os `.env.dev` das APIs antes das validações passarem.
- Não tocar em Render, `collector.env` nem ativar chaves de produção.
- Commit separado da task B (no `/finalizar`).
