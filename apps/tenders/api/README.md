# Licitações — API e coletor independentes

Finanças e Licitações estão publicados com APIs, bancos, identidades e sessões próprios. Esta árvore instala e executa a API e os comandos do coletor de Licitações; Finanças fica em `apps/finance/api`. O tenant é a conta (`conta_id`), validada no backend pelo vínculo do usuário autenticado. O isolamento atual é aplicado na aplicação, sem RLS implementada.

O coletor traz do **PNCP** (Portal Nacional de Contratações Públicas) as licitações com recebimento de propostas em aberto e grava tudo no schema `licitacoes` do banco próprio de Licitações. Ele também gera as notificações do produto (novo edital, edital alterado e prazos).

O coletor roda fora do serviço web, no PC de 24 h. A atualização desse checkout e de seu agendamento foi adiada pelo usuário enquanto a carga continua; os aliases R2 permanecem aceitos. O Cron existente continua suspenso. Se a coleta falhar ou o PNCP ficar fora do ar, a API continua funcionando.

A API (`/api/tenders`, seção [API](#api-apitenders)) roda no serviço web e serve o app do módulo.

Referências locais vigentes: `.plans/separar-financas-e-licitacoes.md`, `.plans/separar-etapa-4-servico-proprio.md`, `.plans/separar-etapa-4c-auditoria-mercado-pago.md`, `.plans/licitacoes-ia/ESCOPO.md` e `.plans/coleta-licitacoes-no-pc.md`.

As seções técnicas preservam o histórico da construção do módulo. As migrations `0072` a `0088` citadas abaixo pertencem a `apps/finance/api/drizzle/`; explicam essa origem e não devem ser aplicadas no banco atual de Licitações. Planos antigos não disponíveis neste checkout não são instruções operacionais vigentes.

## Operação do Rastreador

- A API verifica as varreduras uma vez por minuto. O coletor registra um sinal a cada 30 segundos durante a varredura. A API marca como falha uma execução que ficou cinco minutos sem sinal ou passou do prazo com um minuto de tolerância. Na transição de versões, a trava da coleta protege varreduras antigas sem heartbeat. O superadmin consulta o aviso de falha e o histórico em **Configurações → Admin → Coleta**.
- A varredura tem até uma hora, respeitando o prazo menor quando chamado pela rotina diária. O timeout das consultas e as travas existentes continuam valendo. O `Server-Timing` informa as durações das rotas de dashboard, CNPJ e Concorrentes para as origens autorizadas. Os logs medem a inicialização da API, a preparação do acervo e o tempo de espera e execução nas consultas mais lentas ao DuckDB.
- A coleta continua diária no PC dedicado. `PNCP_INCREMENTAL_CONCURRENCY=2` habilita o piloto de duas páginas simultâneas no incremental de editais. O padrão é sequencial. Nenhum marco de cobertura avança sem paginação verificada e arquivo bruto publicado. Compare duração, janelas completas e avisos de HTTP 429 entre rodadas equivalentes. O cliente espaça o início dos pedidos e respeita `Retry-After` quando a fonte limita o acesso.
- As migrations `0009_tracker_pipeline.sql` e `0010_tracker_notifications.sql` precedem a publicação de código que usa as novas etapas, preferências e métricas. A API web lê preferências e envia e-mail. O coletor grava as notificações e seus dados de contexto nas tabelas que ele já usa.
- Para ativar e-mail e resumo diário, a API web usa `EMAILJS_SERVICE_ID`, `EMAILJS_USER_ID` e o modelo de avisos definido em `TENDERS_NOTIFICATION_EMAIL_TEMPLATE_ID`. O modelo recebe `to_email`, `to_name`, `assunto` e `mensagem`. O envio por e-mail considera avisos desde o dia anterior posteriores à atualização da preferência. O resumo reúne os avisos do dia anterior a partir de 08:00 de Brasília, quando a API estiver em execução. A rotina registra a tentativa antes de enviar para evitar duplicação. Rejeições HTTP 429 voltam à fila e resultados ambíguos ficam registrados para investigação. Use uma conta e um destino de teste ao validar a entrega.

## Estrutura

A raiz `apps/tenders/api` contém `package.json`, lockfile, `tsconfig.json`, este README, `migrations/` (sequência numerada a partir de `0001_baseline.sql`) e `scripts/{migrations.ts,run-collector-on-pc.ps1,publish-collector-release.ps1,register-collection-tasks.ps1,diaries/,collector-panel/}`. A baseline já aplicada é preservada; a sequência de migrations é própria desta API. O código fica em:

```
apps/tenders/api/src/
├── server.ts               bootstrap HTTP: banco próprio e leitor R2, sem iniciar coleta
├── app.ts                  CORS, health, autenticação e montagem das rotas
├── config/                 ambiente explícito e URLs de cobrança
├── db/schema.ts            tabelas do schema licitacoes (Drizzle)
├── db/identity.ts          usuários, contas PJ, membros e recuperação de senha no public do banco próprio
├── db/pool.ts              pool próprio obrigatório (`TENDERS_DATABASE_URL`, diferente de Finanças)
├── cli/createAdmin.ts      cria o admin com conta PJ em cortesia e senha digitada sem eco
├── db/matcher.db.test.ts   testes da regra de busca (banco local)
├── domains.ts              modalidades, situações, UFs e listas fechadas
├── cnpj.ts                 CNPJ: formato (14 dígitos), dígitos verificadores e o erro das consultas do armazém
├── objectStorage.ts        cliente do Cloudflare R2, na pasta do ambiente (arquivo bruto, armazém e fotos de perfil)
├── tenders.http            coleção de requisições da API (REST Client)
├── contractStore/          armazém de contratos em Parquet no R2 (DuckDB)
│   ├── layout.ts                    conjuntos, colunas, ordens, faixas e nomes dos arquivos
│   ├── manifest.ts                  manifesto: os arquivos em uso e os totais
│   ├── localCopy.ts                 cópia local dos arquivos do manifesto
│   ├── duckdb.ts                    DuckDB sem extensões baixadas, com limite de memória
│   ├── textSearch.ts                radicais e grupos de dígitos calculados pelo Postgres
│   ├── criteria.ts                  a regra única dos critérios de contratos, em SQL do DuckDB, e a escolha do conjunto da lista
│   ├── queries.ts                   consultas da API e dos avisos: lista, detalhe, contagem e janelas de vencimento
│   ├── cnpjQueries.ts               página do CNPJ: contratos como fornecedor e como órgão, parceiros e cobertura
│   ├── competitorQueries.ts         concorrentes monitorados: o resumo de cada CNPJ, em lote, e os contratos publicados desde um dia
│   ├── writer.ts                    gravação (coletor): mudanças, partes regravadas e publicação
│   ├── reader.ts                    leitura (Web Service): cópia local, troca de versão, fila e limite de tempo
│   ├── service.ts                   o armazém do Web Service: começa com o servidor, sem atrasar o /health
│   ├── winnerRows.ts                vencedores, núcleo puro: chave, mapa de itens, totais e agregação idempotente
│   ├── winnerWriter.ts              vencedores: gravador irmão do dos contratos (ano inteiro, lápides, manifesto por último)
│   └── winnerQueries.ts             vencedores: resumo, órgãos, contagem e lista por CNPJ (página do CNPJ e `winners-lookup`)
├── collector/
│   ├── docs/pncp-openapi.json       OpenAPI da API de Consultas do PNCP (05/10/2026)
│   ├── docs/pncp-api-openapi.json   OpenAPI da API principal do PNCP (itens e arquivos, 05/10/2026)
│   ├── fixtures/                    respostas reais do PNCP
│   ├── config.ts                    variáveis de ambiente (zod)
│   ├── database.ts                  conexão própria (pool de 3, fuso de Brasília)
│   ├── pncpClient.ts                fetch, retry com backoff, paginação, itens e arquivos
│   ├── mapping.ts                   registro do PNCP → linha de licitacoes.edital
│   ├── repository.ts                upsert por página, lock, execuções, limpeza
│   ├── notifications.ts             NOVO_EDITAL, EDITAL_ALTERADO, PRAZO_3D, PRAZO_1D
│   ├── runs.ts                      revisão de abertos, incremental, carga histórica e lembretes
│   ├── contractMapping.ts           contrato do PNCP → contrato do armazém; vencimento pelos termos
│   ├── contractProgress.ts          andamento no Postgres: último dia lido da coleta diária e dias da carga
│   ├── contractRuns.ts              contratos: coleta diária, carga inicial e avisos, publicando o armazém
│   ├── contractNotifications.ts     CONTRATO_VENCE_90D, CONTRATO_VENCE_30D, CONTRATO_ALTERADO e CONTRATO_NOVO_CONCORRENTE; total das buscas salvas
│   ├── documentNotifications.ts     DOCUMENTO_VENCE_5D: o aviso único de vencimento dos documentos do cofre, 5 dias antes (etapa de lembretes de prazo)
│   ├── archive.ts                   arquivo bruto das coletas no Cloudflare R2 (JSON Lines compactado)
│   ├── noticePayloadExport.ts       exportação do JSON dos editais do banco para o R2 (antes da 0088)
│   ├── comprasGovClient.ts          cliente dos resultados das licitações (Compras.gov.br): paginação, repetição e erro tipado
│   ├── resultProbe.ts               sondagem da fonte de resultados (`winners-probe`, sem banco e sem R2)
│   ├── supplierCheck.ts             `winners-probe --fornecedor`: confere um CNPJ contra a fonte (oráculo independente da agregação; relê com outro tamanho de página se faltar registro e diz em `complete` se vieram todos)
│   ├── resultMapping.ts             resultado de um item → ResultRecord; identidade do fornecedor e CPF sempre mascarado
│   ├── resultProgress.ts            andamento no Postgres: último dia lido da coleta diária e dias da carga de vencedores
│   ├── resultRuns.ts                vencedores: coleta diária e carga histórica, publicando o armazém
│   ├── winnersLookup.ts             `winners-lookup`: as vitórias de um CNPJ, com o edital ligado quando existe (links em `services/winnerLinks.ts`)
│   ├── federalMapping.ts            contrato federal do Compras.gov.br → contrato do armazém: chave, CNPJ do órgão, tipo, categoria, fornecedor e carência
│   ├── federalSource.ts             leitura de uma janela com a conferência de completude, a releitura em outro tamanho de página e a divisão ao meio
│   ├── federalProbe.ts              `federal-probe`: sondagem dos contratos federais (sem banco e sem R2)
│   ├── federalProgress.ts           andamento no Postgres: um registro por órgão federal (carga, ciclo e medição)
│   ├── federalRuns.ts               contratos federais: carga por órgão e ano e ciclo de 7 dias, publicando o armazém
│   ├── runContractStore.ts          o armazém de contratos de uma execução (contratos do PNCP e federais) e a exigência do R2
│   ├── blockTime.ts                 o tempo dos blocos das cargas dentro do prazo da rotina e o envio do bruto antes de publicar
│   ├── runtime.ts                   config, log, banco, PNCP, Compras.gov.br e R2 de uma execução (CLI e rotina diária)
│   └── cli.ts                       comandos
├── middleware/             trava do módulo (conta e acesso), limite por usuário e `validation.ts` (cópia enxuta da de Finanças)
├── services/               regras da API (busca, buscas salvas, acompanhamento, painel, equipe, perfil e foto, cofre de documentos: `vaultPeople`, `vaultDocuments`, `vaultFiles`, `vaultInput`, `documentStatus`, `documentUpload`, `documentRecency`...) e as cópias enxutas de `memberInput`, `documentConflicts`, `accountMemberCreation` e `mercadoPagoCharges`
├── utils/                  `requestInput.ts`: erro de pedido e leitura do corpo (cópia enxuta da de Finanças)
└── routes/                 rotas Express e validações (express-validator)
```

Nada do módulo importa código de Finanças, nem nos testes: `apps/tenders/api/src/utils/moduleBoundaries.test.ts` falha se algum import aparecer. O que o módulo precisa de Finanças vive aqui como cópia, e os dois backends evoluem separados.

## Instalação e ambiente

Runtime de referência: Node `22.17.0` e npm `10.9.2`. Os comandos partem da raiz do repositório; executar as validações uma por vez.

| Projeto | Instalação | Desenvolvimento | Tipos e testes |
|---|---|---|---|
| Site, Finanças web e Licitações web | `npm ci` | `npm run dev` | `npm run typecheck`; `npm test` |
| API de Finanças | `npm --prefix apps/finance/api ci` | `npm --prefix apps/finance/api run dev` | `npm --prefix apps/finance/api run build`; `npm --prefix apps/finance/api test` |
| API de Licitações | `npm --prefix apps/tenders/api ci` | `npm --prefix apps/tenders/api run dev` | `npm --prefix apps/tenders/api run build`; `npm --prefix apps/tenders/api test` |

As APIs têm lockfiles próprios e não fazem parte dos workspaces frontend. Os scripts que usam `set ...&&` são para o shell npm do Windows. `dev`, `tenders:dev`, `tenders:create-admin:dev` e os testes de banco selecionam explicitamente o `.env.dev` da raiz (`../../../.env.dev`, relativo à API), o mesmo das duas APIs; o modelo das chaves está em `.env.dev.example`. O arquivo não tem `PORT`: cada API usa a sua porta padrão (3010 e 3011), e o `dev` de Licitações define `BACKEND_URL=http://localhost:3011`. `dev:prod-db` de Finanças seleciona o `.env` da raiz e não é o modo local padrão. Em outros CLIs, um `DOTENV_CONFIG_PATH` informado é relativo à pasta atual do processo; arquivo explícito ausente é erro. Sem essa variável, os CLIs usam somente o ambiente do processo. Os servidores HTTP de produção usam as variáveis dos serviços e não procuram `.env`. Os runners de migrations têm seleção própria, descrita em [Assinatura](#assinatura).

A API escuta em `3011` no desenvolvimento; Finanças usa `3010`. O Vite usa `5173`, encaminhando `/api/tenders` para `3011` antes de `/api` para `3010`. O servidor HTTP não executa coletas: o coletor e a rotina diária são processos separados, com `TENDERS_COLLECTOR_DATABASE_URL` e a trava de escrita existentes.

A API de Licitações usa `BACKEND_URL` com sua própria origem HTTP(S), sem `/api`, para os webhooks; `FRONTEND_URL` permanece `https://fin-gerence.com.br`, e `ALLOWED_ORIGINS` contém as origens públicas autorizadas. A compatibilidade em Finanças usa `TENDERS_API_URL`, também somente a origem da API de Licitações. Os builds recebem as bases públicas `VITE_FINANCE_API_URL` e `VITE_TENDERS_API_URL`, incluindo `/api`; não são segredos. Banco, JWT e R2 nunca entram em variáveis `VITE_*`.

A publicação de 06/11/2026 limitou a ponte em Finanças ao `POST /api/tenders/billing/webhook`, sem barra final ou sufixos. As demais rotas legadas de Licitações retornam 404. Site e app usam a API própria de Licitações, inclusive no fallback sem `VITE_TENDERS_API_URL`; as abas conhecidas foram recarregadas antes dessa restrição. Um GET 404 no webhook não verifica a entrega do POST.

O webhook legado e `TENDERS_API_URL` permanecem até concluir a auditoria dos objetos e das notificações do Mercado Pago. Preferências retornaram `PA_UNAUTHORIZED_RESULT_FROM_POLICIES` (HTTP 403), inclusive pelo SDK; pagamentos tiveram totais e paginação inconsistentes. A cobertura incompleta não comprova ausência de objetos antigos. Os webhooks próprios de Finanças (`/api/plans` e `/api/planos`) foram preservados; o do PayPal saiu em 24/12/2026 (sem clientes).

## Publicação registrada na Render

Fotografia local da publicação de 06/11/2026: `.plans/separar-etapa-4c-mp-release-final.json`; filtros e preparação em `.plans/separar-etapa-4c-render-actions.json`. Não é uma consulta atual ao provedor. Build comum: `npm ci --include=dev && npm run <alvo>`.

| Serviço | Raiz | Alvo de build | Publicação ou início | Estado registrado |
|---|---|---|---|---|
| `sistema-financeiro` (site + Finanças web) | repositório | `build:main` | `dist/main` | Static Site |
| `licitacoes` (Licitações web) | repositório | `build:tenders` | `dist/tenders` | Static Site |
| `sistema-financeiro-backend` | `apps/finance/api` | `build` | `npm start`; health `/health` | Free, Frankfurt |
| `fingerence-licitacoes-api` | `apps/tenders/api` | `build` | `npm start`; health `/health` | Free, Oregon |
| `rotinas-diarias-planos-licitações` | `apps/tenders/api` | `build` | `npm run daily-jobs` | Oregon, **suspenso**, autodeploy desligado |

Origens públicas: site `https://fin-gerence.com.br` (`https://sistema-financeiro-kxed.onrender.com`); app `https://licitacoes-rfxl.onrender.com`; API de Finanças `https://sistema-financeiro-backend-o199.onrender.com`; API de Licitações `https://fingerence-licitacoes-api.onrender.com`.

Os dois Static Sites e Finanças estão registrados no commit `fa6d9b45`; a API de Licitações continua no runtime `302822a0`, compatível, pois a última mudança nessa árvore era documental. O Cron suspenso mantém seu deploy antigo; isso não autoriza ligá-lo. Os quatro serviços ativos têm autodeploy por commit registrado. Qualquer envio/deploy depende de autorização em `/finalizar`.

Filtros dos Static Sites registrados na preparação da 4C em 06/11/2026 (`separar-etapa-4c-render-actions.json`):

- Comuns: `packages/ui/**`, `package.json`, `package-lock.json`, `tsconfig.json`, `env.d.ts`, `tailwind.config.cjs`, `postcss.config.cjs` e `vite.shared.ts`.
- Principal: também `apps/site/**`, `apps/finance/web/**`, `apps/tenders/web/package.json`, `public/**`, `index.html`, `app.html`, `assistant.html`, `demo.html`, `vite.main.config.ts` e `scripts/generate-public-route-html.mjs`.
- Licitações: também `apps/tenders/web/**`, `apps/site/package.json`, `apps/finance/web/package.json`, `public/icons/favicon.svg`, `public/icons/apple-touch-icon.png`, `public/icons/fingerence-logo.webp`, `tenders.html` e `vite.tenders.config.ts`.

Para as APIs, a preparação da 4C prevê filtros por `apps/finance/api/**` e `apps/tenders/api/**`. O snapshot final não expõe `buildFilter` desses dois serviços; conferir no painel antes de publicar, sem interpretar a ausência do campo como filtro desligado. O Cron tem filtro explícito `apps/tenders/api/**` e autodeploy desligado. Um filtro por árvore da API também abrange este README.

Rewrites publicados, preservando `/licitacoes/app/configuracoes` como retorno de cobrança:

| Serviço | Origem | Destino |
|---|---|---|
| Site principal | `/licitacoes/app` | `https://licitacoes-rfxl.onrender.com/licitacoes/app/tenders.html` |
| Site principal | `/licitacoes/app/*` | `https://licitacoes-rfxl.onrender.com/licitacoes/app/*` |
| Static Site de Licitações | `/licitacoes/app` e `/licitacoes/app/*` | `/licitacoes/app/tenders.html` |

No principal, `/licitacoes` redireciona para `/licitacoes/`; os rewrites existentes de `/loja/*` e `/catalogo/*` continuam em `/index.html`. O build isolado de Licitações mantém `licitacoes/app` fisicamente dentro de `dist/tenders`; o build principal gera a página pública de Licitações em `dist/main/licitacoes/index.html`. `npm run build` ainda produz o combinado em `dist`, mas não é o alvo dos dois Static Sites publicados.

Nomes de ambiente por processo, sem copiar valores entre produtos:

- Site principal: `NODE_VERSION`, `VITE_FINANCE_API_URL`, `VITE_TENDERS_API_URL`, `VITE_GOOGLE_CLIENT_ID`. Static Site de Licitações: `NODE_VERSION`, `VITE_TENDERS_API_URL`.
- APIs: `NODE_VERSION`, `NODE_ENV`, `ALLOWED_ORIGINS`, `JWT_EXPIRES_IN`; R2 pelas cinco `R2_*` abaixo. A Render fornece a porta do serviço.
- Finanças: `DATABASE_URL`, `JWT_SECRET`, `TENDERS_API_URL`; provedores `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`, `EMAILJS_TEMPLATE_COBRANCA_ID`, `EMAILJS_USER_ID`, `MP_ACCESS_TOKEN`, `MP_PUBLIC_KEY`, `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_TOKENS_KEY`; rotinas `BILLING_CRON_SECRET`, `EXPENSE_ALERTS_CRON_SECRET`; push `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
- Licitações HTTP: `TENDERS_DATABASE_URL`, `TENDERS_JWT_SECRET`, `BACKEND_URL`, `FRONTEND_URL`; provedores `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`, `EMAILJS_USER_ID`, `MP_ACCESS_TOKEN`, `MP_PUBLIC_KEY`. Não exige `DATABASE_URL`, `JWT_SECRET` ou conexão do coletor.
- Coletor separado: `TENDERS_COLLECTOR_DATABASE_URL`, R2 e opções `PNCP_*`/`TENDERS_*` da tabela abaixo. Os aliases existentes continuam aceitos; não alterar o ambiente real do PC nesta etapa.

## Variáveis de ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `TENDERS_COLLECTOR_DATABASE_URL` | — (obrigatória) | Conexão do coletor. Em produção, o usuário restrito `licitacoes_coletor` (abaixo). |
| `TENDERS_DATABASE_URL` | — (obrigatória) | Banco próprio da API de Licitações (pool de até 10 conexões), diferente do banco de Finanças. Sem ela, o servidor recusa iniciar. |
| `TENDERS_JWT_SECRET` | — (obrigatória) | Segredo próprio, com pelo menos 32 caracteres. Os tokens usam o público `licitacoes`; tokens de outro produto são recusados. Nunca reutilizar `JWT_SECRET`. |
| `TENDERS_PROPOSAL_AI_ENCRYPTION_KEY` | — (análise de editais desativada) | Segredo exclusivo de 32 bytes aleatórios em Base64, mantido fora do banco. Cifra as chaves de OpenAI e Anthropic cadastradas por conta. A integração usa a migration 0020. |
| `TENDERS_PROPOSAL_AI_PREVIOUS_ENCRYPTION_KEY` | — | Chave de cifragem anterior, opcional durante a rotação. Regrave as credenciais nos provedores configurados antes de retirar o segredo anterior. |
| `JWT_EXPIRES_IN` | `7d` | Validade do token; o segredo e a sessão continuam separados por produto. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | — | Credenciais do Google já utilizadas no servidor. Google entra em usuário existente ou, em Licitações, leva o e-mail novo ao cadastro da empresa; o retorno identifica o produto no `state`. |
| `EMAILJS_SERVICE_ID`, `EMAILJS_TEMPLATE_ID`, `EMAILJS_USER_ID` | — | Serviço, template e chave pública já usados por Finanças para recuperação, com a marca do produto nos parâmetros do template. |
| `PNCP_BASE_URL` | `https://www.pncp.gov.br/api/consulta` | API de Consultas. Desde 19/12/2026 o certificado do PNCP cobre só `www.pncp.gov.br`. Aceita apenas `https://pncp.gov.br` ou `https://www.pncp.gov.br` (`src/pncpEndpoints.ts`). Os links gravados no banco continuam com `https://pncp.gov.br`; os devolvidos ao usuário saem com o endereço configurado. |
| `PNCP_API_BASE_URL` | `https://www.pncp.gov.br/api/pncp` | API principal (itens, arquivos, termos). Mesma regra de endereço. |
| `DIARY_WORK_DIR` | — | Pasta de trabalho dos coletores de diários (`scripts/diaries`): diários baixados, progresso e catálogos. Sem ela, a fila não coleta diários. |
| `PNCP_MODALITIES` | `6,8,4,7` | Modalidades coletadas (1 a 13). |
| `PNCP_STATES` | vazio (todas) | Restringe as UFs (ex.: `MA,PI`), se o volume for alto. |
| `PNCP_HORIZON_DAYS` | `60` | Varredura: `dataFinal` = hoje (Brasília) + N dias. |
| `PNCP_PAGE_SIZE` | `50` | 10 a 50 (limites da API). |
| `PNCP_REQUEST_INTERVAL_MS` | `4000` | Pausa entre requisições. Medido na Fase 1: a 400 ms e a 1 s o PNCP responde 429 depois de poucas páginas; a 4 s, nenhum 429 numa varredura inteira. |
| `PNCP_TIMEOUT_S` | `30` | Tempo máximo de cada requisição. |
| `PNCP_MAX_ATTEMPTS` | `5` | Tentativas em timeout, erro de rede, 429 e 5xx. |
| `PNCP_CONTRACTS_PAGE_SIZE` | `500` | Contratos por página (10 a 500). |
| `PNCP_TERMS_INTERVAL_MS` | `500` | Pausa entre as consultas de termos (API principal), separada da consulta. Medido no piloto: mais de 10 mil consultas a 0,5 s, sem 429. |
| `TENDERS_CONTRACTS_BACKFILL_FROM` | `2021-01-01` | Dia de publicação mais antigo da carga inicial. |
| `TENDERS_CONTRACTS_BACKFILL_MINUTES` | `480` | Tempo de cada bloco da carga (1 a 600). |
| `COMPRASGOV_REQUEST_INTERVAL_MS` | `1500` | Pausa entre os pedidos aos resultados das licitações (0 a 60000). Medido na sondagem de 25/10/2026: 78 pedidos a 1,5 s, sem nenhum 429. |
| `TENDERS_WINNERS_ENABLED` | `0` | `1` liga as duas etapas dos vencedores na rotina diária. Só `0` ou `1`. Os comandos `winners-*` da CLI funcionam sempre. |
| `TENDERS_WINNERS_BACKFILL_FROM` | `2021-08-01` | Dia de resultado mais antigo da carga dos vencedores (a fonte só tem dados desde agosto de 2021). |
| `TENDERS_WINNERS_BACKFILL_MINUTES` | `120` | Tempo de cada bloco da carga dos vencedores (1 a 600). A rotina ainda o limita ao tempo que sobra do prazo dela. |
| `TENDERS_FEDERAL_ENABLED` | `0` | `1` liga as duas etapas dos contratos federais na rotina diária (ciclo e carga). Só `0` ou `1`. Os comandos `federal-*` da CLI funcionam sempre. |
| `TENDERS_FEDERAL_FROM` | `2021-01-01` | Primeiro ano de início de vigência que a carga dos contratos federais lê (só o ano conta); os vigentes de qualquer ano entram pelo ciclo. |
| `TENDERS_FEDERAL_MINUTES` | `60` | Tempo de cada bloco da carga e do ciclo dos federais (1 a 600). A rotina ainda o limita ao tempo que sobra do prazo dela. |
| `TENDERS_DUCKDB_MEMORY_MB` | — (vale o padrão do gravador: 1024) | Memória do DuckDB do gravador de contratos, de 128 a 16384 MB. O padrão antigo, de 160 MB, estourou na carga de produção (31/10 e 02/11/2026). Numa máquina própria, suba (ver [Rodar numa máquina própria](#rodar-numa-máquina-própria)). |
| `TENDERS_DISK_LIMIT_MB` | — (vale o padrão do orçamento: 1600) | Limite de ocupação da pasta temporária, de 512 a 1000000 MB decimais. O padrão de 1,6 GB protege os 2 GB do disco temporário do Render; numa máquina própria, libere. O orçamento mede a pasta temporária **inteira**, então ela precisa ser só da coleta. |
| `R2_ENDPOINT` | — (sem as 5 do R2, o R2 fica desligado) | Endpoint S3 da conta no Cloudflare R2, `https://<conta>.r2.cloudflarestorage.com`. Só `https`. |
| `R2_BUCKET` | — | Bucket privado do R2 (minúsculas, números e hífen). |
| `R2_ACCESS_KEY_ID` | — | Chave do token do R2 ("Object Read & Write", restrito ao bucket). Só no ambiente, nunca no repositório. |
| `R2_SECRET_ACCESS_KEY` | — | Segredo do mesmo token. |
| `R2_STORAGE_PREFIX` | — | Pasta do ambiente no bucket: `producao` no Render, `local` no `.env.dev` da raiz. Minúsculas, números e hífen. Com o banco local, `producao` é recusada. As 5 do R2 vão juntas: parte delas é erro de configuração, e a mensagem só cita os nomes. |
| `TENDERS_COLLECTOR_LOG_LEVEL` | `info` | `debug`, `info`, `warn` ou `error`. |

Os aliases antigos `TENDERS_ARCHIVE_ENDPOINT`, `TENDERS_ARCHIVE_BUCKET`, `TENDERS_ARCHIVE_ACCESS_KEY_ID`, `TENDERS_ARCHIVE_SECRET_ACCESS_KEY` e `TENDERS_STORAGE_PREFIX` continuam aceitos, respectivamente, pelas cinco `R2_*`. Um valor canônico não vazio prevalece por campo. Sua retirada depende da atualização futura do PC e da conferência dos demais CLIs. Preservar bucket, prefixo e credenciais existentes; não mover objetos. Alterar o arquivo real de ambiente do PC ou variáveis da Render exige autorização específica.

A API também usa as cinco `R2_*` para as **fotos de perfil** dos usuários (item 1A): o objeto fica em `<pasta do ambiente>/usuarios/<id do usuário>/<uuid>.<jpg|png|webp>`, a coluna `usuarios.foto_chave` guarda só essa chave, e o app abre a foto por um link assinado de 1 hora, direto do R2 (a chave nunca sai na API). O token precisa de escrita ("Object Read & Write"). Sem as cinco variáveis, ou com configuração recusada, a API sobe mesmo assim: o envio de foto responde 503 ("não está disponível agora"), a lista de usuários vem sem fotos e o resto do módulo não muda.

### Cadastro automático da empresa

A API consulta o CNPJ de 14 dígitos na BrasilAPI em `GET https://brasilapi.com.br/api/cnpj/v1/<14 dígitos>`. O cliente usa `accept` e `user-agent: company-lookup/1.0`, com limite de 10 segundos por tentativa e uma repetição para erro de rede, 429, 5xx ou JSON inválido. O cadastro espera no máximo 4,5 segundos pelos dados adicionais. Uma falha permite continuar com o preenchimento manual.

O formulário público só recebe razão social, fantasia e abertura. Ao criar a empresa, o servidor preenche porte, natureza jurídica, situação, atividades, endereço e contatos disponíveis. Os valores informados no formulário têm prioridade. Para evitar buscas repetidas, cada instância da API reutiliza por até três minutos os dados normalizados de até 128 CNPJs. O corpo bruto da consulta não é armazenado.

O perfil autenticado solicita `POST /company/partners/preview` para o CNPJ da conta. Capital social, opção pelo Simples e MEI são dados de consulta. O quadro de sócios inclui apenas pessoas físicas com qualificação compatível, nome e até seis dígitos centrais do CPF. O navegador pode ler o contrato atual do cofre ou um arquivo local para preencher a ficha. A confirmação em `POST /company/partners/import` valida a conta, os CPFs e os papéis, reutiliza fichas sem alterar o acesso e grava as novas em uma transação. As consultas de teste usam fontes simuladas.

O CLI **só** lê arquivo de ambiente quando `DOTENV_CONFIG_PATH` está definido, como no script `tenders:dev`. Ele nunca cai no `.env` de produção por padrão.

**Esperas entre tentativas:**
- 429 sem `Retry-After`: 30 s, 60 s e depois 2 min (o PNCP não informa o limite e continua recusando por mais de 18 s);
- 5xx, tempo esgotado e erro de rede: 1, 2, 4 e 8 s, com até 25% de variação;
- `Retry-After` informado: o valor dele, até 2 min.

## Comandos

```bash
npm --prefix apps/tenders/api run tenders -- sweep                     # varredura completa (endpoint proposta)
npm --prefix apps/tenders/api run tenders -- incremental               # publicações e atualizações, com retomada por janela
npm --prefix apps/tenders/api run tenders -- deadline-reminders        # lembretes de prazo (PRAZO_3D e PRAZO_1D) e de vencimento dos documentos do cofre
npm --prefix apps/tenders/api run tenders -- cleanup                   # encerrados há 12 meses e editais sem prazo
npm --prefix apps/tenders/api run tenders -- status                    # última execução de cada tipo e totais
npm --prefix apps/tenders/api run tenders -- reprocess-notifications --since 2026-10-01
npm --prefix apps/tenders/api run tenders -- collect --modality 6 --state MA --max-pages 2   # depuração
npm --prefix apps/tenders/api run tenders -- contracts-daily           # contratos publicados e atualizados de ontem a hoje
npm --prefix apps/tenders/api run tenders -- contract-reminders        # avisos de 90 e 30 dias antes do vencimento
npm --prefix apps/tenders/api run tenders -- contracts-backfill [--from 2026-09-01] [--to 2026-09-30] [--max-minutes 90]
npm --prefix apps/tenders/api run tenders -- notices-payload-export    # JSON dos editais do banco para o R2, antes da 0088
npm --prefix apps/tenders/api run tenders -- winners-probe [--day 2026-09-14] [--max-pages 5]   # sondagem da fonte de resultados (sem banco e sem R2)
npm --prefix apps/tenders/api run tenders -- winners-probe --fornecedor 11222333000181 --from 2026-09-01 --to 2026-09-30   # confere um fornecedor contra a fonte (ou --day)
npm --prefix apps/tenders/api run tenders -- winners-daily             # vencedores: relê os últimos dias e publica
npm --prefix apps/tenders/api run tenders -- winners-backfill [--from 2026-09-01] [--to 2026-09-30] [--max-minutes 120]
npm --prefix apps/tenders/api run tenders -- winners-lookup --cnpj 11222333000181 [--limit 20]   # as vitórias de um fornecedor
npm --prefix apps/tenders/api run tenders -- federal-probe [--orgao 26238,52121] [--amostra 8] [--from 2025-01-01 --to 2025-12-31]   # sondagem dos contratos federais (sem banco e sem R2; sem opções, a UFMG no ano passado)
npm --prefix apps/tenders/api run tenders -- federal-load [--orgao 26238] [--from 2021-01-01] [--max-minutes 60]   # carga dos contratos federais; com --orgao ou --from relê a faixa inteira (reparo)
npm --prefix apps/tenders/api run tenders -- federal-cycle [--orgao 26238] [--max-minutes 60]   # ciclo de 7 dias: os vigentes e os iniciados nos últimos 120 dias dos órgãos com contrato
```

No banco local, o mesmo comando vai com `tenders:dev`, que lê o `.env.dev` da raiz:

```bash
npm --prefix apps/tenders/api run tenders:dev -- sweep
```

- **Saída:** cada execução fica em `licitacoes.coleta_execucao` com tipo, status (`SUCESSO`, `PARCIAL` ou `FALHA`), requisições, registros lidos, novos, atualizados, notificações, erros e detalhes. O código de saída é 1 em `FALHA`.
- **Trava:** com uma coleta em andamento, uma segunda sai sem coletar ("coleta já em execução"), por causa do `pg_try_advisory_lock`. Lembretes, limpeza e reprocessamento usam outra trava, os contratos e os vencedores uma terceira (a carga manual e a rotina não rodam juntas, e os dois gravadores nunca rodam ao mesmo tempo, porque publicam no mesmo manifesto) e a exportação do JSON dos editais uma quarta.

## Agendamento (Render Cron Job, horário em UTC)

O Cron existente permanece **suspenso**. A rotina de Licitações tem comando próprio: `npm --prefix apps/tenders/api run daily-jobs` (`src/collector/dailyRoutineCli.ts`, lógica em `dailyRoutine.ts` e etapas em `dailyRoutineSteps.ts`). A rotina de planos é independente: `npm --prefix apps/finance/api run daily-jobs`; seu agendamento ainda depende de decisão antes da ativação. A coleta atual continua no PC, sem novo escritor.

| Cron (UTC) | Command | Horário de Brasília |
|---|---|---|
| `0 9 * * *` | `npm run daily-jobs` | todo dia, 06:00 |

**Configuração registrada do Cron existente** (`rotinas-diarias-planos-licitações`): Root Directory `apps/tenders/api`, Build `npm ci --include=dev && npm run build`, comando `npm run daily-jobs`. O serviço continua suspenso e com autodeploy desligado. A tabela acima documenta seu horário cadastrado, sem autorizar uma ativação.

1. Coleta incremental de editais publicados ou atualizados, seguida dos lembretes de prazo e dos documentos do cofre.
2. Coleta diária de contratos, ciclo federal quando habilitado, avisos de contratos e coleta diária de vencedores quando habilitada. No recorte municipal ficam pausadas as etapas federais e de vencedores.
3. Revisão de oportunidades abertas aos domingos pelo calendário de Brasília, seguida do reparo de lacunas confirmadas na coleta de contratos.
4. Um lote das fontes municipais configuradas, carga histórica de editais do PNCP quando configurada e cargas de contratos da cobertura que estiver habilitada, dentro do prazo disponível.

Editais e contratos encerrados permanecem no acervo. O comando legado `cleanup` retorna uma execução pulada e os tipos antigos de limpeza ficam no histórico.

Uma etapa que falha não impede as seguintes, e a execução sai com código 1 se alguma falhou (o Render avisa a falha). Coleta pulada por trava ocupada só gera aviso no log. Cada etapa registra no log uma linha JSON de início e de fim, com a duração e a memória residente do processo (`rssMb`): as etapas rodam no mesmo processo, e é assim que se vê em produção se a memória volta ao nível de antes entre elas.

- **Variáveis:** `TENDERS_COLLECTOR_DATABASE_URL`, as do R2 e, se fugirem do padrão, as `PNCP_*`.
- **Retomada:** cada janela de editais registra a fonte, modalidade e UF consultadas e a confirmação após gravar dados e brutos. Contratos confirmam o progresso após publicar o manifesto. A rotina revisita os dias mais recentes para absorver alterações tardias.
- **Teste isolado:** execute `daily-jobs` com PostgreSQL, prefixo R2 e diretório de trabalho de teste. Confira as janelas confirmadas, a última revisão publicada e o pico de disco no log. O armazenamento em Parquet e os documentos públicos são reaproveitados pelos fluxos de busca e detalhe.
- **Troca para o Render:** na ativação autorizada, pause o outro agendamento enquanto o Render estiver coletando. Acompanhe dois ciclos, incluindo uma retomada de dias pendentes e uma execução com cache vazio. O temporário deve ficar dentro de 1,6 GB. Registre duração, memória, bytes enviados e baixados e operações do R2 antes de estimar a fatura mensal em reais e desligar definitivamente o agendamento no PC.

## Histórico municipal

### Recuperação local e transferência para o Render

Use o comando `local-recovery` com as credenciais do coletor e o `R2_STORAGE_PREFIX` do ambiente desejado. A faixa `--from` / `--to` se aplica ao reparo do PNCP. As importações de fontes complementares são organizadas à parte, por fonte, município e ano. Na máquina própria, use uma pasta temporária dedicada ao coletor e ajuste `TENDERS_DISK_LIMIT_MB` ao espaço local reservado para o trabalho.

```powershell
npm --prefix apps/tenders/api run tenders -- local-recovery --from 2026-12-04 --to 2026-12-05
npm --prefix apps/tenders/api run tenders -- local-recovery --from 2026-12-04 --to 2026-12-05 --history-source "petropolis,tce-rj,tce-pe" --max-minutes 1440 --mode apply
```

- **Planejamento.** O modo padrão é `plan`. Ele lê o progresso das fontes municipais configuradas e lista os lotes confirmados, vazios e pendentes. Use `--history-source` para expandir os municípios atendidos por uma fonte de 2021 até o ano corrente. Para um piloto com poucos municípios, use as janelas específicas de `TENDERS_MUNICIPAL_HISTORY` no ambiente do processo.
- **Execução.** Com `--mode apply`, o comando executa primeiro o reparo por janela e pula as consultas já confirmadas. Depois percorre os lotes históricos pendentes. Retorna código diferente de zero se ainda houver pendências. O mesmo comando retoma pelos registros do PostgreSQL e só confirma um lote após as gravações e a publicação aplicáveis. A rodada faz até três passagens de reparo do PNCP, respeitando o prazo e o intervalo registrado pela fonte. Os erros das fontes complementares ficam no log para nova tentativa.
- **Fontes complementares.** TCE-RJ, TCE-PE, TCE-PR, TCE-CE e TCE-MA atendem recortes por município e ano. O TCE-RS exige o código do órgão. O portal de Petrópolis complementa o respectivo município. Use `--history-source tce-pr,tce-ce,tce-ma,tce-ma-sacop` para expandir a carga local desde 2021 nessas fontes, ou selecione municípios em `TENDERS_MUNICIPAL_HISTORY` para um piloto. O detalhe mantém o link oficial disponível. Respostas truncadas, fora do recorte ou com contagem inválida ficam pendentes.
- **Passagem.** Confira o destino e aguarde a conclusão de uma execução ativa antes de iniciar no PC. Versões que incluem esta rotina compartilham uma trava de orquestração; para versões anteriores, mantenha o agendamento do Render pausado durante a recuperação local. Ao concluir, verifique os lotes pendentes, a revisão publicada no R2 e a versão ativa do cron. O Render retoma pelo progresso persistido e pela sobreposição curta já usada para atualizações tardias. Valide dois ciclos municipais antes dos pilotos de expansão.
- **Pilotos por esfera.** Execute um recorte recente de no máximo oito dias com `--sphere E` ou `--sphere F` e orçamento explícito. Use `--mode plan` para revisar e `--mode apply` para executar no ambiente autorizado. Os marcos dos pilotos ficam separados dos marcos municipal e nacional. Os logs de duração e de operações do R2 permitem comparar o impacto de cada piloto.

Na interface de Licitações, cada sessão começa em Municipal. As consultas de Editais, Contratos, Concorrentes e Painel enviam `catalogSphere=M|E|F`, com um único valor por requisição. O filtro incide sobre o acervo disponível antes da paginação e dos totais. Favoritos e buscas salvas conservam os critérios próprios. A frequência e o recorte da coleta seguem a configuração operacional do cron.

Em produção, a API e o coletor com prefixo R2 `producao` usam cobertura municipal. `TENDERS_COVERAGE=national` restaura o modo nacional no processo que a recebe. O coletor filtra pela esfera do órgão antes de consultar termos e gravar os contratos. As páginas das consultas nacionais continuam sendo lidas. O acervo publicado permanece disponível por links e vínculos existentes. A busca histórica usa o catálogo [Localidades do IBGE](https://servicodados.ibge.gov.br/api/docs/localidades), com uma cópia versionada em `src/data/ibge-municipalities.json`.

No modo municipal, as rotinas automáticas do Compras.gov.br, dos vencedores e da carga histórica nacional ficam pausadas. Os marcos diários municipais aproveitam os períodos completos nacionais. Ao voltar para o modo nacional, a rotina retoma o último marco nacional confirmado por consulta. O comando manual `contracts-backfill` exige `TENDERS_COVERAGE=national` em produção. O modo explícito `backfill` do script Windows configura essa cobertura para o processo.

### Carga e cobertura por fonte

- `TENDERS_NOTICES_BACKFILL_FROM=AAAA-MM-DD` agenda blocos de histórico do PNCP de até sete dias por consulta e até 30 minutos por ciclo. No modo municipal, a incremental e a carga histórica consultam todas as modalidades cadastradas no módulo. `PNCP_MODALITIES` continua aplicável à varredura e à coleta nacional.
- `TENDERS_MUNICIPAL_HISTORY` recebe uma lista de janelas `fonte:IBGE:ano`. Exemplo de piloto de dois municípios `petropolis:3303906:2022,tce-rj:3303302:2022`. Cada ciclo seleciona um tipo de documento de uma janela pendente. Uma falha permanece pendente e as outras janelas podem progredir. O portal de Petrópolis atende seu próprio município. O [TCE-RJ](https://dados.tcerj.tc.br/api/v1/docs) atende os municípios jurisdicionados do Rio de Janeiro. A capital exige fonte própria.
- Antes de importar editais de fontes municipais externas, a migração `0008_municipal_notice_sources.sql` precisa ser aplicada com a autorização prevista no projeto. Ela preserva os IDs de editais existentes e registra os identificadores nativos em uma relação separada. Contratos de fontes municipais recebem chave própria no Parquet. O leitor aceita os arquivos anteriores e os novos.
- `npm run tenders -- notices-repair --from 2022-10-25 --to 2022-10-31` consulta as lacunas da janela do PNCP sem alertas históricos. O reparo aproveita confirmações da rotina diária e do histórico quando a fonte e os filtros são equivalentes. `npm run tenders -- municipal-history --window petropolis:3303906:2022 --dataset notices` consulta o portal municipal nesse ano. `--dataset contracts` usa o fluxo de contratos. Esses comandos gravam no destino configurado. Verifique o ambiente e aguarde a coleta em curso terminar antes de executá-los.
- `npm run tenders -- municipal-records-import --input caminho/lote.json --max-minutes 15` incorpora termos e arquivos municipais no destino configurado. O importador usa a trava do coletor de contratos. Confira o ambiente antes de rodar.

O [lote revisado do DOM/SC](scripts/fixtures/dom-sc-sao-pedro-de-alcantara.json) reúne 12 PDFs de São Pedro de Alcântara, com a íntegra e o extrato do edital, do contrato, de dois aditivos e de dois apostilamentos. A seção `domSc` leva os códigos dos atos originais, o órgão, o número do pregão e a referência ao processo licitatório documentada no primeiro apostilamento. Os PDFs usam SHA-256 conferido. Um controle PNCP informado só é adotado se estiver no acervo e corresponder ao contrato. Correspondências ambíguas ficam pendentes.

Para executar o piloto com um armazém em memória, rode `npx tsx --test src/collector/domScRecord.test.ts` a partir da pasta da API. No PowerShell, defina `$env:TENDERS_DOM_SC_LIVE_TEST = '1'` antes do comando para conferir também os PDFs reais do Diário. O teste usa uma instância local da API e dispensa credenciais de produção.

O lote JSON contém um array `records`. Cada entrada informa `contractKey`, `supplierCnpj`, `agencyCnpj` quando disponível, `year`, `contractNumber` e `sources` com as referências oficiais. Use `terms` para os atos de cada contrato, `files` para documentos do contrato original e `originFiles` para documentos do edital vinculado. Cada termo tem `id` estável, `kind`, `label` e `sources`. Quando conhecidos, envie o número e as datas oficiais, `pncpSequence` e os campos decimais `increase`, `reduction`, `periodValue` e `updatedTotal`. O campo `valueBasis` indica `global`, `mensal` ou `periodo`. Marque `verified` apenas para valores conferidos no documento e `complete` apenas após conferir todos os termos do contrato.

Cada arquivo informa `title` e `url` ou `localFile` relativo à pasta do lote. Arquivos locais e anexos de portais municipais precisam do SHA-256 da cópia conferida em `expectedDigest`. Identifique o contrato, o CNPJ do fornecedor e o termo no original antes de aprovar o hash. O coletor pode descobrir esses documentos automaticamente e registrar quantos ainda aguardam conferência. Arquivos com vínculos diretos do PNCP passam pela conferência da chave e do sequencial da origem. Para um contrato ainda ausente do catálogo, o lote pode incluir `municipalSource` com `window` e a linha oficial em `row`, usando o mesmo mapeamento de `municipal-history`. O importador registra registros sem correspondência, arquivos pendentes e falhas para retomada.
- A confirmação do lote fica no histórico da coleta. Resposta vazia válida, falha de paginação e aceitação com rejeições têm registros distintos. PDFs disponíveis no portal permanecem vinculados à página oficial.

### Atualização das fontes municipais no Render

O estágio `tenders-municipal-refresh` usa o cron existente, depois do PNCP. A carga inicial e as confirmações recorrentes ficam em operações distintas em `licitacoes.coleta_execucao`. Os dois fluxos alimentam o mesmo acervo. Depois do reparo local, mantenha `TENDERS_MUNICIPAL_HISTORY` fora do cron para que ele trabalhe nas janelas recorrentes configuradas.

- `TENDERS_MUNICIPAL_REFRESH` recebe `fonte:IBGE:ano[:órgão]@minutos`. `current` usa o ano de Brasília. O seletor `*` expande os municípios da fonte, como em `tce-pr:*:current@10080`. Uma janela explícita do mesmo recorte sobrescreve o intervalo. Se a fonte exige órgão, informe o código individualmente. A cadência marca quando o recorte volta à fila. A execução intercala as fontes e depende do tempo disponível no cron. Anos anteriores podem receber um intervalo maior para verificar publicações tardias.
- `TENDERS_MUNICIPAL_REFRESH_MINUTES` define o teto de tempo do estágio, com padrão de 20 minutos e máximo de 60, dentro do prazo da rotina. O ciclo verifica o tempo e a folga em disco entre lotes. O intervalo de retentativa cresce após falhas consecutivas até a cadência configurada ou 24 horas, o que vier primeiro. O adiamento vale por município, ano e tipo de documento e preserva a última confirmação.
- A primeira atualização aproveita o marco da importação local. Fontes com versão HTTP verificam a versão já lida. Nas demais, o próximo acesso respeita a cadência a partir da última importação confirmada.
- O TCE-PR verifica `ETag` ou `Last-Modified`. Quando o servidor suporta intervalos de bytes, o coletor lê o XML principal e valida tamanho, CRC, município e exercício. O coletor agrupa fornecedores do mesmo contrato no registro de origem. O catálogo fornece os dados estruturados e o link para a consulta oficial. Os PDFs individuais e o vínculo com o edital exigem outra referência oficial.
- O TCE-CE consulta o cadastro de municípios pelo IBGE, pagina os recortes de processos e contratos e usa a referência oficial do processo para associar publicações. A documentação do SIM limita o acesso a IPs do Brasil. Valide o acesso do ambiente do cron antes de incluí-lo na fila recorrente. As amostras do SIM forneceram os registros estruturados e a referência ao catálogo.
- O TCE-MA usa os murais públicos SINC-Contrata e SACOP, com paginação e total por município e ano. O SACOP cobre os exercícios até 2021 e registra separadamente o ano do contrato quando difere do exercício. Os vínculos usam as referências de procedimento de cada mural. Os PDFs oficiais são vinculados quando o mural disponibiliza os arquivos. A consulta dos anexos do SACOP ocorre ao abrir o detalhe.
- O SINC-Contrata (plano `.plans/tce-ma-mural-fora-do-padrao.md`) é lido em páginas de 2.000 e o município inteiro antes de gravar: o mural ignora a ordenação e, em páginas pequenas, repete registros e deixa outros de fora. Um registro enviado por outro município vale quando o ente do procedimento (`nomeEnteProcedimento`) ou o contratante (`nomeEnteContratante`) é o município pedido, comparados sem acentos, maiúsculas ou espaços extras; senão, a leitura falha como antes. O mesmo edital enviado duas vezes (mesmos `entidadeId`, ano e `idProcedimento` sem espaços nas pontas) fica só com o envio de `dataEnvio` mais recente (sem data conta como o mais antigo; no empate, o maior UUID) e não marca a leitura como incompleta. A execução registra `otherSenderAccepted` e `resentDiscarded` nos detalhes.
- Antes de gravar contratos municipais, o coletor consulta em lote o acervo do PNCP já publicado. Um controle oficial coincide diretamente. Quando a fonte não informa o controle, a associação exige um único contrato no mesmo município, com órgão, número, exercício, fornecedor, assinatura e valor coincidentes. Os registros associados ficam fora de uma nova publicação no Parquet, e a carga histórica registra o controle correspondente no arquivo bruto. O progresso informa quantas correspondências foram encontradas.
- O TCE-RS lê os ZIPs do LicitaCon por órgão. Para a carga histórica, use `TENDERS_MUNICIPAL_HISTORY` com janelas explícitas como `tce-rs:4305702:2025:45601`. O código do órgão precisa constar como municipal e corresponder ao IBGE no [cadastro oficial do TCE-RS](https://dados.tce.rs.gov.br/dados/auxiliar/orgaos_auditados_rs.csv). O piloto aceita até 4 MiB compactados e 16 MiB para a tabela descompactada. Se um arquivo superar esse limite, confira o recorte e mantenha o portal oficial disponível enquanto se avalia um formato menor.
- O LicitaCon recebe uma consulta condicional com a última versão confirmada. No primeiro ciclo, reaproveita a versão registrada pela carga local, quando disponível. HTTP 304 preserva a quantidade registrada sem baixar o arquivo. Quando o conteúdo muda, a rotina compara editais e contratos por identificador e hash, arquiva as mudanças e reaproveita o gravador do acervo. RJ e PE releem o recorte anual configurado porque os conectores atuais não usam um cursor de alterações desses catálogos.
- Antes de ampliar o piloto, compare dois ciclos. Para cada fonte e tipo, verifique `sourceVersion`, `sourceRecords`, `completed`, inserções, atualizações e solicitações no histórico. `sourceContentLengthBytes` soma o tamanho anunciado pela origem. As estatísticas de `archive`, `publications` e `resources` permitem acompanhar o R2, o tempo e o disco. Use a cobrança observada nos dois serviços para estimar o gasto em reais no volume pretendido.
- Nas buscas vazias, a API autenticada fornece o último marco confirmado para município e ano quando existe. O link abre o catálogo oficial da fonte. A confirmação de um órgão do TCE-RS representa cobertura parcial do município. O PNCP é referência nacional e a confirmação anual por município requer evidência própria.

### Inventário de fontes complementares

O [PNCP](https://pncp.gov.br/) é a referência de editais e contratos para todas as UFs. A coluna de documentos informa o que foi identificado na fonte complementar. A disponibilidade por órgão e ano precisa ser confirmada durante a carga.

| UF | Fonte complementar | Editais, contratos e documentos |
| --- | --- | --- |
| RJ | [TCE-RJ](https://dados.tcerj.tc.br/api/v1/docs) | Conector de editais e contratos. Usar os portais oficiais para documentos ausentes. A capital requer fonte própria. |
| PE | [TCE-PE](https://sistemas.tce.pe.gov.br/DadosAbertos/Exemplo!listar) | Conector de editais e contratos com PDFs quando informados pela fonte. |
| RS | [LicitaCon](https://dados.tce.rs.gov.br/dataset) | Piloto de editais e contratos por órgão, com referências oficiais de detalhe. Os contratos apontam para o edital de origem quando o órgão, ano, modalidade e número coincidem no catálogo. Anexos dependem da publicação. |
| PR | [TCE-PR Dados Consulta](https://pit.tce.pr.gov.br/Dados/DadosConsulta/Consulta) | Conector de editais e contratos do SIM-AM por município e ano. Foram validadas amostras de 2021, 2022, 2024 e 2026. O resultado abre o catálogo oficial. |
| CE | [TCE-CE SIM](https://api-dados-abertos.tce.ce.gov.br/sim/) | Conector de processos, publicações e contratos por município e ano. Foram validadas amostras de 2021, 2022 e 2026. Acesso do Render e PDFs individuais pendentes de validação. |
| MG | [TCE-MG SICOM](https://dadosabertos.tce.mg.gov.br/) | Candidato para licitações e contratos municipais. Verificar formato, anos e acesso a anexos. |
| SP | [TCESP AUDESP](https://transparencia.tce.sp.gov.br/conjunto-de-dados) | Os ZIPs oficiais contêm CSVs consolidados com licitação por item e ajuste por contratação. A importação precisa ler cada arquivo uma vez, distribuir por município e agrupar as linhas de cada processo. |
| SC | [TCE-SC e-Sfinge](https://www.tcesc.tc.br/farol-tcesc-disponibiliza-informacoes-sobre-licitacoes-em-andamento-cotacao-de-precos-e-situacao-de) | Candidato para certames recentes e contratos em vigor. Verificar exportação e histórico. |
| AC | [TCE-AC LICON](https://wiki.tceac.tc.br/home/dti/base_conhecimento/manuais/licon) | Sistema de licitações e contratos. Validar consulta pública central, extração e anexos. |
| AL | [TCE-AL Pesquisa de Editais](https://licitacao.tceal.tc.br/consulta.php) | Consulta pública de editais. Identificar fonte de contratos e confirmar anexos por ano. |
| AM | [TCE-AM e-Contas](https://econtas.tce.am.gov.br/eContas/pages/informacoes_fiscalizados.jsf) | Consulta de licitações e contratos por ente. A busca de licitações oferece exportação e seção de anexos. Validar acesso automatizado e histórico. |
| AP | [Dados abertos do município de Amapá](https://amapa.ap.gov.br/portal-da-transparencia/dados-abertos/conjuntos/licitacoes-e-contratos) | Amostra oficial de licitações e contratos municipais. Verificar anexos e buscar fonte com cobertura estadual. |
| BA | [TCM-BA](https://www.tcm.ba.gov.br/) | Identificar consulta ou extração oficial de editais, contratos e anexos por município. |
| DF | [Transparência do DF](https://www.transparencia.df.gov.br/) | Fonte distrital. Verificar editais, contratos e anexos antes do piloto por esfera. |
| ES | [TCE-ES Painel de Contratações](https://www.tcees.tc.br/noticias/tce-es-lanca-painel-de-contratacoes-com-a-presenca-de-secretarios-gestores-e-entidades/) | Painel de compras públicas. Validar exportação dos entes, anos e anexos. |
| GO | [TCM-GO Portal do Cidadão](https://portalcidadao.tcmgo.tc.br/) | Licitações e contratos municipais do Colare. Verificar exportação, datas e documentos de cada órgão. |
| MA | [TCE-MA Murais](https://www.tcema.tc.br/servicos/servicos-murais/) | Conectores SINC-Contrata e SACOP de procedimentos, contratos e documentos oficiais. Amostras por exercício de 2021, 2022 e 2026. |
| MS | [TCE-MS](https://www.tce.ms.gov.br/) | Localizar consulta pública dos entes para editais, contratos e anexos. |
| MT | [Radar de Controle Público](https://qatc.atricon.org.br/boas-praticas/tce-mt-radar-de-controle-publico/) | Referência de consulta municipal. Validar exportação, cobertura de licitações e contratos e anexos. |
| PA | [TCM-PA Mural de Licitações](https://www.tcm.pa.gov.br/mural-de-licitacoes/licitacoes/listagem?sort=ID_MUNICIPIO) | Consulta municipal com documentos. Validar cobertura dos contratos e extração por ano. |
| PB | [TCE-PB Observatório de Dados](https://tce.pb.gov.br/observatorio-de-dados/) | Localizar exportação de licitações e contratos dos fiscalizados e confirmar disponibilidade dos anexos. |
| PI | [TCE-PI Licitações Web e Contratos Web](https://www.tcepi.tc.br/fiscalizado/sistemas/licitacoes-e-contratos/) | Sistemas de licitações e contratos municipais e estaduais. Validar o canal público, histórico e documentos. |
| RN | [TCE-RN Dados Abertos](https://apidadosabertos.tce.rn.gov.br/) | Cadastro de jurisdicionados acessível. Os endpoints testados de licitações e contratos retornaram mensagem de erro com HTTP 200 para os órgãos selecionados. |
| RO | [TCE-RO Editais SIGAP](https://www.tce.ro.gov.br/sigap/Edital/Index) | Consulta de editais. Verificar históricos, anexos e fonte complementar de contratos. |
| RR | Portais oficiais do estado e dos municípios | Identificar fonte municipal estruturada e testar editais, contratos e documentos. |
| SE | [TCE-SE Portal dos Jurisdicionados](https://www.tce.se.gov.br/portaldojurisdicionado/Prefeituras.aspx) | Referência dos municípios. Identificar extração pública de editais, contratos e anexos. |
| TO | [TCE-TO SICAP-LCO](https://app.tce.to.gov.br/lo_publico/) | Candidato para licitações e contratos. Validar janela histórica, exportação e anexos. |

Na leitura pública de 05/12/2026, o órgão piloto do RS retornou 3 editais e 2 contratos de 2021, 3 editais e 3 contratos de 2025, e 2 editais e 0 contratos de 2026. Os três contratos de 2025 tinham referência exata a um edital da amostra. Cada arquivo por órgão foi confirmado com HTTP 304 na consulta condicional. A leitura inicial desse órgão transferiu aproximadamente 275 KiB para editais e 238 KiB para contratos, incluindo o cadastro de órgãos. Todas as contagens são de registros analisados na fonte. O ganho sobre o acervo publicado e o custo dependem do piloto no ambiente autorizado.

Em quatro recortes reais de PR, CE e MA, a validação isolada persistiu 340 editais e 648 contratos, recuperou documentos oficiais do Maranhão e confirmou dois ciclos do TCE-PR com HTTP 304 e a mesma revisão do armazém. No recorte de editais de Maringá de 2021, a leitura do XML principal transferiu cerca de 212 KB de um pacote de 53,7 MB. Esses números descrevem os recortes testados.

### Referência da alternativa anterior em VPS Linux

1. Em uma VPS Linux com 4 GB de memória, prepare o Node.js e o npm nas versões do projeto e um usuário de serviço `tenders-collector`. Coloque a revisão publicada em `/opt/fingerence/current`, legível pelo usuário de serviço. Execute `npm ci --include=dev` e `npm run build` em `apps/tenders/api`. Autorize o IP da VPS no acesso externo do Postgres de Licitações, mantendo os demais IPs autorizados.
2. Crie `/etc/fingerence/tenders-collector.conf` com acesso apenas de root (`0600`). Use a URL externa do usuário do coletor em `TENDERS_COLLECTOR_DATABASE_URL` e as quatro credenciais `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`. Mantenha essas chaves fora do repositório.
3. Instale as duas unidades de `scripts/systemd/` em `/etc/systemd/system/`, rode `systemd-analyze verify` nas unidades e recarregue com `systemctl daemon-reload`. O diretório de trabalho temporário é dedicado ao coletor, com orçamento inicial de 6 GB. O Postgres e o R2 conservam o progresso e o acervo.
4. Antes de iniciar a rotina na VPS, pause o agendamento local e aguarde uma eventual coleta em curso terminar. Inicie `systemctl start --no-block fingerence-tenders-collector.service` e acompanhe `journalctl -fu fingerence-tenders-collector.service`. Confirme as duas consultas de contratos concluídas, a data no Postgres, a publicação no R2 e o pico de disco. Em caso de falha na troca, interrompa o agendamento na VPS e retome o agendamento local.
5. Habilite `systemctl enable --now fingerence-tenders-collector.timer` e confira o segundo ciclo. A unidade fica com estado de falha se qualquer uma das duas consultas de contratos continuar incompleta. Na cobertura municipal, as consultas interrompidas voltam na próxima execução. Na cobertura nacional, a rotina pode tentar novamente em 15 minutos quando houver tempo. O estado do serviço e os logs podem ser usados pelo monitoramento.

Para recuperar uma lacuna específica, execute `npm run tenders -- contracts-repair --from 2026-11-06 --to 2026-11-13` no mesmo ambiente da unidade, em uma janela sem outra coleta. O comando consulta só as lacunas de publicação e atualização, publica o que foi aceito pelo recorte e reporta janela incompleta com código diferente de zero. A rotina diária usa as confirmações dos reparos que estendem a sua cobertura contínua. Os reparos de janelas isoladas ficam registrados e as lacunas anteriores continuam identificáveis.

Editais e contratos dividem uma janela do PNCP quando a paginação fica inconsistente. Nos editais, uma janela de um dia só que continua inconsistente é lida de novo até 2 vezes, uma página por vez, antes de ficar pendente (`paginationRetries` nos detalhes da execução). O dia corrente da coleta diária é a exceção: durante o expediente os editais atualizados do dia mudam enquanto são lidos, então a janela fica provisória (`provisional`, contada em `provisionalWindows`). As páginas lidas ficam gravadas, a janela não conta como cobertura e não impede a conclusão da coleta, e a rodada seguinte relê o dia, como sempre faz com o dia corrente e o anterior. O dia anterior e os mais antigos, e a carga histórica, continuam exigindo a leitura consistente. Na coleta municipal, janelas que esgotam o prazo ou as tentativas por timeout voltam separadas por dia. As demais consultas podem avançar no mesmo ciclo. As consultas de editais que estão há mais tempo sem tentativa ganham prioridade no ciclo seguinte.

O limite de rede por consulta municipal é de 5 minutos para editais de vários dias e 15 minutos para um dia. Para contratos, são 12 e 20 minutos, respectivamente. Na rotina agendada, cada etapa de contratos diários ou reparo reserva 15 minutos para publicação em uma janela de até 75 minutos. Em HTTP 503 repetido ou limite de requisições do PNCP que impeça continuar, a etapa adia as consultas restantes por 15 minutos. O progresso é confirmado depois da persistência e da publicação aplicáveis.

## Rodar numa máquina própria

A coleta de editais e contratos roda fora do Render, numa máquina ligada 24 h (plano `.plans/coleta-licitacoes-no-pc.md`). Ela grava no banco próprio de Licitações e no R2 `producao/`, enquanto o Cron permanece suspenso. O caminho do script no código atual é `apps/tenders/api/scripts/run-collector-on-pc.ps1`, para Windows PowerShell 5.1 ou PowerShell 7 (`pwsh`); o checkout/agendamento em execução no outro PC ainda não foi atualizado. As instruções abaixo são referência para uma janela futura autorizada ou instalação nova, sem interromper a carga existente.

**Preparação, uma vez**
1. Node 22.17.0 e npm 10.9.2, git, o checkout autorizado e `npm --prefix apps/tenders/api ci`. Atualizar o checkout e as dependências somente entre blocos, na janela combinada.
2. Um arquivo de ambiente fora do repositório (padrão `C:\tmp\coletor\collector.env`; `~/coletor/collector.env` fora do Windows) com `TENDERS_COLLECTOR_DATABASE_URL` (URL externa do Postgres de produção), `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` e `R2_SECRET_ACCESS_KEY`, uma por linha (`CHAVE=valor`). A pasta `producao` do R2 é definida pelo script.
   O script aceita os quatro aliases `TENDERS_ARCHIVE_*` existentes sem editar o arquivo. `-EnvFile` continua selecionando o arquivo efetivamente usado pelo PC; `<WorkDir>/collector.env` só é o padrão quando `-EnvFile` não foi passado. O `.env` do repositório não o substitui.
3. O Postgres do Render (Access Control) precisa aceitar conexões da rede da máquina.
4. Sem suspensão do sistema, com as atualizações automáticas pausadas durante a carga e ao menos 5 GB livres.

**Modos** (`-Mode`)
- `backfill`: a carga do histórico. Repete blocos de `contracts-backfill --from 2021-01-01 --max-minutes 600` (`-From`, `-MaxMinutes`) e termina sozinho ao ver "Carga de contratos sem dia pendente". Espera 10 min depois de um bloco curto (menos de 5 min sem concluir: trava presa ou PNCP fora) ou com erro, e para depois de 6 blocos curtos ou 3 com erro seguidos.
- `daily`: a rotina diária (`npm run daily-jobs`). Para incluir o histórico de editais a partir de 2021, adicione `TENDERS_NOTICES_BACKFILL_FROM=2021-01-01` ao `collector.env` usado pelo PC. Um valor definido no ambiente do processo tem precedência. `-Mode daily -DryRun` mostra a data efetiva ou informa que o histórico está desativado.

No log, procure `tenders-notices-backfill` e `Progresso do bloco histórico de editais` para ver as janelas confirmadas e pendentes daquele bloco. Cada rodada retoma a primeira lacuna registrada por consulta. Quando a cobertura alcançar agosto de 2024, confira o controle PNCP `82892373000189-1-000015/2024` em Editais com o termo `gestão tributária`, o município Governador Celso Ramos/SC e o ano 2024.

**Como o script se protege**
- Recusa banco local e define `R2_STORAGE_PREFIX=producao` sempre (o código só recusa `producao` com banco local, não o contrário). Sem `-Yes`, pede para digitar `SIM`, mostrando o host do banco. Nunca imprime segredos: só host, porta e nome do banco.
- Usa uma pasta temporária **própria** (`<WorkDir>\tmp`, por `TEMP`, `TMP` e `TMPDIR`): o orçamento de disco mede a pasta temporária inteira, e a do sistema já tem outros arquivos.
- Define para o processo `TENDERS_DUCKDB_MEMORY_MB` (`-DuckDbMemoryMb`, padrão 3072; use até ~40% da RAM), `TENDERS_DISK_LIMIT_MB` (`-DiskLimitMb`, padrão 20000), `TENDERS_FEDERAL_ENABLED=1` e `TENDERS_FEDERAL_MINUTES=30`. Os logs ficam em `<WorkDir>\logs`, com `info` como padrão. Use `-LogLevel debug` para registrar também os detalhes de cada página durante o diagnóstico. As opções valem para o processo do coletor.

**Passo a passo**

Na atualização futura do PC, preservar os parâmetros e o modo já usados, incluindo `-EnvFile`, `-WorkDir`, `-From`, `-MaxMinutes`, memória e disco. Não reiniciar a carga do zero nem apagar progresso, temporários úteis ou logs. A separação muda o caminho do script e seu pacote npm, sem autorizar essa atualização agora.
```powershell
# 1. Conferência: confere tudo e mostra o que rodaria, sem gravar nada.
powershell -NoProfile -ExecutionPolicy Bypass -File apps\tenders\api\scripts\run-collector-on-pc.ps1 -Mode backfill -DryRun

# 2. Teste de 30 minutos: tem de publicar uma revisão ("Armazém de contratos publicado" no log) e marcar dias
#    carregados (Configurações › Coleta).
powershell -NoProfile -ExecutionPolicy Bypass -File apps\tenders\api\scripts\run-collector-on-pc.ps1 -Mode backfill -MaxMinutes 30

# 3. A carga inteira (uns 3,5 a 4 dias seguidos, estimativa).
powershell -NoProfile -ExecutionPolicy Bypass -File apps\tenders\api\scripts\run-collector-on-pc.ps1 -Mode backfill
```
Depois da carga, o Agendador de Tarefas do Windows chama o modo `daily` (por exemplo, às 19:00; a rotina leva ~11,5 h): programa `powershell.exe`, argumentos `-NoProfile -ExecutionPolicy Bypass -File "<repositório>\apps\tenders\api\scripts\run-collector-on-pc.ps1" -Mode daily -Yes`. Não crie a tarefa antes de a carga acabar: a trava dos contratos impede os dois ao mesmo tempo, e o segundo só espera ou sai.

**Cuidados**
- Queda de energia ou de internet com a conexão do Postgres aberta pode deixar a trava presa até o banco notar. O próximo bloco sai sem coletar até lá, e o script espera e tenta de novo. Interromper com Ctrl+C é seguro: perde só o que ainda não foi publicado.
- Se uma mudança de agendador for autorizada depois, parar o escritor anterior entre blocos e conferir banco, prefixo, memória e disco antes de ligar o seguinte. Manter as datas e o progresso já usados; o novo caminho não justifica começar novamente. A trava dos contratos continua impedindo duas publicações simultâneas.

### Fila única da coleta (plano `.plans/coleta-estruturada-licitacoes.md`)

Uma fila no banco (`licitacoes.coleta_tarefa`, migration `0032_collection_queue.sql`) com um tipo de tarefa por caminho de dados, sempre coletar → R2 → publicar:

| Tipo | Fonte | O que roda |
| --- | --- | --- |
| `PNCP_DIARIA` | `pncp` | `daily-jobs --parte editais`: incremental, avisos de prazo, varredura de domingo, atualização e histórico municipal, backfill de editais |
| `PNCP_CONTRATOS` | `pncp` | `daily-jobs --parte contratos`: contratos do dia, federais, vencedores, avisos de contratos, reparo e backfill (migration `0033_contract_job_kind.sql`) |
| `DIARIO_COLETA` | `diario-sigpub`, `diario-dom-sc`, regionais, `diario-arquivo-r2` | coletores de `scripts/diaries` por UF e ano, e o arquivador que manda os PDFs ao R2 |
| `DIARIO_PUBLICACAO` | `diarios-r2` | `diaries --apply` por UF e por dia (20 diários): lê o R2 e publica editais e contratos |
| `DIARIO_PUBLICACAO` | `diarios-r2-acervo` | `diaries --apply --drain --max-files 60` por UF, uma tarefa por mês: o acervo antigo; volta à fila a cada 15 min, sem gastar tentativa, enquanto restar trabalho |
| `FONTE_MUNICIPAL` | `tce-*` | `municipal-history` (editais e contratos) por município e ano |

- **Prioridade:** PNCP do dia (editais e, logo depois, contratos; a mesma fonte roda uma por vez), depois diários recentes, o acervo dos diários, fontes municipais e o histórico.
- **Virada do dia:** uma rodada que atravessa a meia-noite (Brasília) enfileira o plano do novo dia sem parar; se o plano falhar, tenta de novo a cada 5 min.
- **Paralelismo:** uma tarefa por núcleo, enquanto sobrar 1 GB de memória livre (300 MB reservados por tarefa). O limite por portal é de uma no SIGPub e no PNCP e de duas nos demais. Tipos que usam a mesma trava do banco não rodam juntos: editais do PNCP com o histórico dos TCEs (trava de editais) e contratos do PNCP com a publicação de diários (trava de contratos). Desde 23/12/2026 os contratos do PNCP também não rodam junto dos TCEs, que gravam contratos sob a mesma trava (um TCE por vez, como antes). Cada parte de um TCE (`municipal-history --lock-wait-minutes 10`) que pega a trava ocupada, em geral por uma publicação de diários, confere de novo a cada 15 s por até 10 min. Só então sai com o código 75 e volta em 15 min, sem gastar tentativa. Antes, 85% das tarefas de TCE de uma rodada eram adiadas assim e coletavam de novo os editais na volta. Na revisão de contratos municipais, uma consulta de termos que esgota as tentativas porque a API principal do PNCP está fora (conexão, tempo, 5xx ou 429) faz o resto da revisão pular as consultas ao PNCP (`municipalTermsSkipped` nos detalhes): elas cairiam do mesmo jeito, com a trava de contratos ocupada.
- **Lote dos TCEs** (plano `.plans/trava-de-contratos-e-lote-dos-tces.md`): a fila reserva a tarefa de TCE da vez junto com até 24 outras vencidas da mesma fonte e roda um único `cli.ts municipal-batch --windows w1,w2,... --lock-wait-minutes 10`. O comando coleta os editais de cada município, com a espera curta pela trava de editais, e depois os contratos de todos sob uma só posse da trava de contratos. Os contratos de todos os municípios saem numa única publicação no armazém, porque cada publicação custava de 1 a 5 min, mesmo para um contrato só. Cada município continua com a própria execução em `coleta_execucao` e com o próprio fechamento na fila: o comando escreve uma linha JSON `municipio do lote` por município (`completed`, `deferred`, `source-unavailable` ou `failed`), e o executor a converte como faria com o código de saída do comando simples. O lote tem um log só, com os ids das tarefas nos detalhes. Município sem linha recebe o erro do comando. `municipal-history` segue disponível para um município avulso.
- **Rodadas semanais da mesma janela** (plano `.plans/lote-municipal-tarefas-duplicadas.md`): a tarefa do ano corrente leva a segunda-feira da semana na chave, então uma rodada ainda aberta (retentando) podia encontrar a da semana seguinte no mesmo lote; só uma recebia o resultado e a outra gastava tentativa com "O lote terminou sem resultado para esta tarefa." (São Luís, 27/12/2026). Agora as tarefas da mesma janela (fonte, município, ano e órgão) no lote leem a janela uma vez e fecham com o mesmo resultado. E o plano não enfileira a rodada nova enquanto houver outra aberta da mesma janela (pendente, aguardando ou rodando); o log `fila planejada` conta as puladas em `skippedOpenRounds`. Se a rodada antiga concluir no meio da semana, o plano do dia seguinte enfileira a da semana e a janela é lida de novo, como já acontecia desde a segunda-feira.
- **Publicação de contratos sem revarrer o armazém** (plano `.plans/publicacao-de-contratos-sem-revarrer.md`): o primeiro lote de 25 municípios do TCE-PR (26/12/2026) levou 39 min para publicar 3.544 contratos e leu mais de 43 GB do disco. A causa era a reescrita dos vigentes, que tem uma parte por semana de vencimento no primeiro ano e uma por mês no segundo: cada parte atingida relia o armazém inteiro duas vezes, uma para contar e outra para gravar. Agora os vigentes de todas as partes atingidas são lidos numa passada só, para um Parquet local em ordem de parte (`vigentes-atingidos.parquet` na pasta de trabalho, apagado no fim), e cada parte é gravada dele. Os arquivos publicados são os mesmos. No ensaio de volume (`TENDERS_VOLUME_TESTS=1`, cerca de 2 milhões de contratos, 2.480 alterações em 63 partes), a publicação caiu de 329 s para 60 s, com os mesmos 186 arquivos. O resumo "Armazém de contratos publicado" e o campo `publications` da execução trazem `phases`, com o tempo em ms e os arquivos de cada etapa: `chaves-antigas`, `contratos`, `fornecedor`, `vigentes`, `primeira-pagina` e `manifesto-e-copia`. A etapa de fornecedor (6 s no ensaio) ficou como estava.
- **Envio dos diários ao R2 no ritmo dos downloads** (plano `.plans/envio-ao-r2-no-ritmo-dos-downloads.md`): a publicação dos diários ficou parada de 23 a 26/12/2026 porque só começa com 6,7 GB livres. A pasta de trabalho dos diários juntou 25 GB esperando o R2, e o arquivador rodava uma vez por dia, com teto de 500 arquivos (cerca de 0,25 GB). Agora a tarefa diária `diario-arquivo-r2` roda `arquivar-diarios-r2.cjs --max-minutes 50`.
  - Ao fim do prazo, ou depois de 3 falhas seguidas com algum envio já confirmado, se ainda restarem arquivos prontos, o arquivador sai com o código 75, e a fila o chama de novo em 15 min sem gastar tentativa. Arquivos em espera depois de falha não contam como restantes.
  - Com a pilha vazia, sai com 0. A linha final `{"event":"fim"}` traz os confirmados, os restantes e o motivo (`prazo`, `falhas`, `limite-de-arquivos` ou `vazio`).
  - O arquivador roda uma vez por vez (limite por fonte `diario-arquivo-r2`: 1).
  - **Freio de disco:** com menos de 10 GiB livres no disco da pasta dos diários (`DIARY_WORK_DIR`), a fila não inicia coletas de diários (SIGPub, regionais e DOM/SC). O arquivador, o PNCP, os TCEs e a publicação seguem. O log registra `disco abaixo do mínimo` e depois `disco acima do mínimo`. Se a medição falhar, a fila segue sem o freio.
- **Falhas:** uma falha passageira volta à fila com espera de 5 min a 6 h. Esgotadas as tentativas, ou se a falha for definitiva (recorte inválido), a tarefa fica `FALHOU`.
- **Trava ocupada na rotina do PNCP** (plano `.plans/rotina-pncp-espera-trava.md`): a publicação de diários roda junto com o PNCP e segura, por lotes curtos, a trava dos contratos (contratos vindos de diários) ou a das coletas (edital municipal novo). Uma etapa da rotina diária pulada por `coleta já em execução` tenta de novo a cada 1 min, por até 30 min e dentro do prazo da rotina. Só depois disso vale a regra antiga: no agendamento, a etapa fica adiada; nos contratos diários, conta como falha.
- **Queda do banco na rotina do PNCP** (plano `.plans/rotina-pncp-sobrevive-queda-do-banco.md`): gravar o início e o fim de cada execução em `coleta_execucao` tenta de novo nas quedas de conexão (2 s, 5 s, 15 s, 30 s e 60 s). Uma etapa da rotina diária que cai por queda do banco, com a execução marcada `databaseDropped` ou com o erro escapando dela, roda de novo depois de 2 min e depois de 5 min, dentro do prazo da rotina. As gravações substituem os registros e o progresso das consultas só é confirmado depois de gravado, então refazer a etapa é seguro. Erro sem mensagem é registrado com o nome e o código (por exemplo `TimeoutError [ETIMEDOUT]`).
- **Fonte fora do ar** (plano `.plans/fonte-indisponivel-adia-tarefas.md`): HTTP 408, 429, 500, 502, 503 ou 504, tempo esgotado ou queda de rede numa fonte municipal (TCE-PE, TCE-RN, TCE-RJ, TCE-CE, TCE-MA, TCE-PR, TCE-RS, Petrópolis) fazem o `municipal-history` sair com o código 69. A execução fica como falha em `coleta_execucao`, mas a tarefa não gasta tentativa: ela e as demais tarefas ainda não iniciadas da fonte só voltam depois da espera, que dobra a cada queda seguida (15 min, 30 min, 1 h, 2 h, 4 h, até 6 h) e recomeça em 15 min quando uma tarefa da fonte termina. A espera fica gravada em `proxima_tentativa_em` e vale entre rodadas; as outras fontes seguem. HTTP 404, resposta em formato inesperado e erro de validação continuam falha comum. Uma fonte que responde 503 para sempre não vira `FALHOU`: aparece no log da fila como `fonte ... fora do ar`.
- **Supervisor:** a cada passada, devolve à fila a tarefa sem batimento há 30 min e pausa a fonte com 5 falhas e nenhuma conclusão em 24 h. Também avisa quando os editais ou os contratos do PNCP passam 36 h sem concluir, cada parte no seu aviso. Os avisos aparecem em Configurações › Coleta (`GET /collection/alert`, campo `queue`) e como notificação do Windows (modo `supervise`).
- **Supervisor com autocorreção** (plano `.plans/supervisor-com-autocorrecao.md`, migration `0042`): a pausa de uma fonte agora tem dono e volta sozinha.
  - **Origem da pausa:** a tabela `licitacoes.coleta_fonte_estado` guarda, por fonte, quem pausou (`supervisor` ou `manual`), quando, a tarefa de teste em curso e as falhas do teste. `queue pause --source` grava `manual`; `queue resume --source` grava a retomada. Uma pausa feita antes da 0042 (como a do TCE-PE em 27/12/2026) é adotada na primeira passada: é do supervisor se a fonte ainda cumpre a regra de falhas, senão é manual. Pausa manual o supervisor não toca.
  - **Canário:** 1 h depois da pausa, o supervisor libera uma tarefa `PAUSADA` da fonte (a de menor prioridade e menor id) como teste. Se ela concluir, a fonte volta inteira, e as tarefas que falharam desde 24 h antes da pausa voltam à fila, dentro do saldo do dia. Se falhar, ela volta a `PAUSADA` e o próximo teste espera o dobro (1 h, 2 h, 4 h... até 24 h). Enquanto a fonte está pausada, tarefa nova dela também é pausada, exceto o canário. As falhas que contam para a regra de 5 são só as posteriores à última retomada.
  - **Falha passageira volta sozinha:** a tarefa `FALHOU` por queda nativa do processo (código acima de `0xC0000000`, como `3221226505`) ou por "O lote terminou sem resultado para esta tarefa." volta à fila com as tentativas zeradas, uma vez por tarefa e até 500 por dia (`detalhes.autoRequeues`). A causa fica em `detalhes.failureCause` (`native-crash` ou `batch-result-missing`); as falhas antigas são reconhecidas pelo texto do erro. Tarefa de fonte pausada não volta, e a janela municipal que já tem tarefa aberta também não. HTTP 404, recusa de dados (contratos `PARCIAL`) e erro de validação continuam parados.
  - **Avisos novos:** fonte pausada (com a hora do próximo teste), fonte retomada, teste da fonte falhou, tarefas devolvidas à fila, e "sem a migration 0042", quando a tabela não existe: nesse caso o supervisor só pausa, como antes. O painel (`GET /collection/alert`) só lê, no modo de observação, e mostra a pausa como mantida.
  - **Ordem de publicação:** aplicar a 0042 antes de publicar a release: `npm --prefix apps/tenders/api run migrations:aplicar -- 0042 --banco producao --projeto tenders --confirmo`.
- **Contratos do PNCP à parte** (plano `.plans/separar-contratos-pncp-e-log-das-tarefas.md`): uma queda nos contratos não derruba mais a coleta de editais nem segura os TCEs. A parte de contratos usa uma trava de orquestração própria (`7_274_010`) e retoma da última janela confirmada, até 7 dias por execução. Sem `--parte`, o `daily-jobs` roda a rotina inteira, como no Render e no uso manual; `--scheduled-at` sempre roda a rotina inteira.
- **Log de cada tarefa:** com `TENDERS_COLLECTOR_JOB_LOG_DIR` (o `run-collector-on-pc.ps1` usa `<WorkDir>\logs\tarefas`), toda a saída do processo filho vai para `AAAAMMDD-HHmmss-<id>-<tipo>-t<tentativa>.log`, com o comando no início e o código de saída no fim. Passando de 32 MB, o arquivo vira `.1.log` e um novo começa. O caminho fica em `detalhes.log` da tarefa e no início da mensagem de erro. O `queue run` apaga os logs com mais de 14 dias. Sem a variável, nada é gravado; sem conseguir abrir o arquivo, a tarefa roda sem log.
- **Mapa de cobertura** (`licitacoes.coleta_cobertura`): cruza cada município do IBGE com as fontes que o cobrem e registra até que dia a coleta chegou. Fontes bloqueadas (TCE-SC, TCM-SP) entram como `BLOQUEADA`. `queue gaps` mostra por UF os municípios que dependem só do PNCP.
- **TCE-RN:** a API do TCE-RN consulta por unidade jurisdicionada, sem código IBGE. O `queue plan` lê o cadastro de jurisdicionados e associa cada unidade municipal ao município pelo nome, inclusive com as grafias próprias do cadastro.

```bash
npm --prefix apps/tenders/api run queue -- plan [--seed-coverage]       # enfileira o dia (chaves repetidas são ignoradas)
npm --prefix apps/tenders/api run queue -- run [--max-parallel N] [--exit-when-idle]
npm --prefix apps/tenders/api run queue -- supervise                    # uma linha JSON por problema; código 3 quando há problema
npm --prefix apps/tenders/api run queue -- status | gaps
npm --prefix apps/tenders/api run queue -- pause --source diario-sigpub | resume --source diario-sigpub | retry --id 42
```

**Ativação no PC** (com o usuário presente; nada disso roda sozinho):

1. Aplicar as migrations `0032_collection_queue.sql` e `0033_contract_job_kind.sql` (`migrations:aplicar`), com confirmação explícita. A 0033 vem antes de qualquer versão que planeje `PNCP_CONTRATOS`: sem ela, o `queue plan` falha ao inserir a tarefa nova.
2. Publicar uma versão do main: `powershell -NoProfile -ExecutionPolicy Bypass -File apps\tenders\api\scripts\publish-collector-release.ps1`. O script extrai `apps/tenders/api` para `C:\tmp\coletor\releases\<commit>`, roda `npm ci` e grava `atual.txt`. A coleta deixa de rodar da pasta de trabalho.
3. Conferir: `run-collector-on-pc.ps1 -Mode queue -DiaryWorkDir <pasta dos diários> -DryRun`.
4. Parar o orquestrador antigo dos diários (`coletar-brasil-uf-ano.cjs`) e o arquivador com `--follow`: a fila assume esse trabalho na mesma pasta de trabalho.
5. Ver e criar as tarefas: `register-collection-tasks.ps1` mostra o que faria; com `-Apply -DisableLegacyTasks` (e os limites da rotina antiga, por exemplo `-DuckDbMemoryMb 2560 -DiskLimitMb 6000`) cria "Licitacoes - fila de coleta" (19:00 e ao entrar no Windows) e "Licitacoes - supervisor da fila" (a cada 10 min) e desativa as duas tarefas antigas.

A tarefa da fila não tem limite de duração: a rodada vai até esvaziar a fila (o histórico dos TCEs leva dias) e sai sozinha quando fica ociosa. Até 23/12/2026 o limite era de 20 h, e o Windows encerrava a fila no meio do trabalho; o disparo das 19h não a religava porque a instância antiga ainda estava de pé. Agora o supervisor, depois da passada de cada 10 min, religa a tarefa da fila quando ela está parada e `queue demand` aponta trabalho (código 0): uma tarefa reservável vencida, ou o dia de Brasília ainda sem a tarefa `PNCP_DIARIA` (só o plano da fila cria as tarefas do dia). Ele não religa tarefa desativada. A hora da última religada fica em `C:\tmp\coletor\supervisor-religou.json`: se a fila cair menos de 30 min depois de religada, o supervisor não tenta de novo nesse prazo e avisa pelo Windows, com o caminho do último `queue-*.log`. Uma fila travada com o processo vivo segue com a tarefa em execução e não é religada; as tarefas sem batimento voltam à fila e o aviso aparece normalmente.

### Painel local da coleta (Windows)

A tarefa diária criada pelo painel repassa `-ScheduledAt HH:mm` e inclui um disparo no logon. O coletor guarda o horário da rodada e as etapas concluídas no histórico existente. Quando a trava estiver ocupada, espera e tenta novamente dentro do orçamento da rodada. Ao retomar, aproveita os checkpoints e executa as etapas pendentes. Uma rodada concluída do mesmo horário é ignorada. Após o primeiro registro de uma rodada agendada, o superadmin pode consultar o aviso de atraso em **Configurações → Admin → Coleta**.

Para atualizar uma tarefa já existente, numa janela autorizada entre rodadas, salve o horário pelo painel atualizado ou acrescente `-ScheduledAt 19:00` (com o horário real de Brasília) e o disparo no logon à tarefa. Preserve os demais argumentos e a exclusão de instâncias simultâneas. A ação manual continua independente da rodada agendada.

A Varredura, inclusive pelo comando manual `sweep`, roda em subprocesso supervisionado. O limite atual é de uma hora, ou o tempo restante da rotina. O processo envia heartbeat a cada 30 segundos quando consegue atualizar o banco. Após cinco minutos sem sinal ou ao atingir o prazo, o supervisor encerra somente esse subprocesso e registra a falha para a execução correspondente.

Para iniciar e acompanhar a rotina diária sem digitar comandos, o PC da coleta tem dois atalhos em `apps/tenders/api/scripts/collector-panel/` (plano `.plans/painel-local-coleta-licitacoes.md`):

- `run-collection.cmd`: clique duplo roda `run-collector-on-pc.ps1 -Mode daily`, com a confirmação `SIM` digitada e a janela aberta no fim. Repassa parâmetros extras ao script (por exemplo, `-EnvFile` e `-WorkDir`).
- `open-panel.cmd`: sobe o painel em `http://localhost:3099` **em segundo plano, sem janela**, e abre o navegador (se já estiver aberto, só abre o navegador). As mensagens dele ficam em `<WorkDir>\panel.log`. `close-panel.cmd` encerra o painel; uma coleta em andamento não é afetada. Para ver as mensagens numa janela (depuração), use `npm --prefix apps/tenders/api run collector-panel`.

O painel mostra se a rotina está rodando (pelo processo `dailyRoutineCli`, então vale também para rodadas do Agendador ou de outra janela), a última rodada (etapas, durações, avisos, erros e a primeira mensagem de erro), o log ao vivo e a tarefa diária. Botões:

- **Rodar agora**: abre uma janela própria do PowerShell com `-Mode daily -Yes`, que continua se o painel fechar. Fica bloqueado enquanto houver rodada em andamento (duas ao mesmo tempo não funcionam). A confirmação no navegador substitui o `SIM` digitado.
- **Conferir (sem gravar)**: roda `-DryRun` e mostra a saída.
- **Rodar sozinho todo dia**: cria ou altera a tarefa "Licitacoes - rotina diaria" do Agendador de Tarefas (um horário por dia, com os mesmos parâmetros do agendamento acima) e permite ativá-la e desativá-la. O horário vale com o painel fechado.

Limites e cuidados:

- Só escuta em `127.0.0.1`, valida `Host` e `Origin` e exige um token novo a cada abertura. Não lê o `collector.env`, não conecta no banco e só executa comandos fixos; o log exibido tem senhas de URL mascaradas.
- Variáveis opcionais: `PANEL_PORT` (padrão 3099); `PANEL_ENV_FILE`, `PANEL_WORK_DIR`, `PANEL_DUCKDB_MEMORY_MB` e `PANEL_DISK_LIMIT_MB`, repassados ao script como `-EnvFile`, `-WorkDir`, `-DuckDbMemoryMb` e `-DiskLimitMb` (`PANEL_WORK_DIR` também define a pasta de logs lida); e `PANEL_TASK_NAME`.
- **Preserve os parâmetros da carga já feita no PC.** Variável vazia vale o padrão do script (3072 MB de DuckDB e 20000 MB de disco), que pode ser alto demais para a máquina. Defina os valores uma vez (por exemplo, `setx PANEL_DUCKDB_MEMORY_MB <MB>` e `setx PANEL_DISK_LIMIT_MB <MB>`) e reabra o painel. Eles valem para **Rodar agora**, **Conferir** (que mostra os valores que seriam usados) e para a tarefa criada pelo painel; o `run-collection.cmd` usa os de memória e disco.
- O painel só existe no Windows (usa o PowerShell e o Agendador de Tarefas). Testes: `npm --prefix apps/tenders/api run test:collector-panel`.

## Usuário de banco restrito

O papel `licitacoes_coletor` e suas permissões já existem no banco próprio de Licitações. Preservá-los, sem executar o exemplo histórico abaixo nem criar outro usuário.

O coletor só lê e grava o schema `licitacoes`, sem acesso à identidade em `public`. O exemplo registra a criação original via SQL pelo dono do banco; não é uma instrução de execução na produção atual.

```sql
CREATE ROLE licitacoes_coletor LOGIN PASSWORD '<senha forte, guardada só no Render>';
GRANT USAGE ON SCHEMA licitacoes TO licitacoes_coletor;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA licitacoes TO licitacoes_coletor;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA licitacoes TO licitacoes_coletor;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA licitacoes TO licitacoes_coletor;
```

- Historicamente, esses grants acompanhavam as migrations 0072 a 0077; as 0080 e 0085 ampliaram as permissões. Hoje Licitações usa `migrations/0001_baseline.sql`, já aplicada. Não executar migrations históricas de Finanças nesse banco. `GRANT ... ON ALL` vale para os objetos existentes; mudanças futuras de privilégios exigem revisão e autorização próprias.
- **Tabelas criadas depois do GRANT não herdam permissão.** Toda migration que cria uma tabela que a rotina diária lê precisa conceder `SELECT` (e o que mais precisar) ao papel, num bloco `DO $$ ... IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_coletor') ... $$` (no banco local o coletor usa o usuário do app). A `0005` não o fez (`concorrente_monitorado`); a `0006` corrige isso e concede o das tabelas do cofre e o da view `usuario_com_acesso`. Conferência de leitura, sem gravar nada (com autorização para consultar o banco): `SELECT has_table_privilege('licitacoes_coletor', 'licitacoes.concorrente_monitorado', 'SELECT')`.
- A identidade em `public` (`usuarios`, `contas`, `conta_membros`) continua **fechada** para o coletor. O que ele precisa saber de lá (quem é o titular e quem são os dependentes com acesso) vem da view `licitacoes.usuario_com_acesso`, que expõe só `(conta_id, usuario_id, papel)`.
- O usuário do backend é o dono das tabelas e já tem todas as permissões.
- No banco local, o coletor pode usar o mesmo usuário do `.env.dev` da raiz.

## Testes

```bash
npm --prefix apps/tenders/api test               # testes sem banco (inclui os do módulo); os *.db.test.ts ficam pulados
npm --prefix apps/tenders/api run test:tenders-db
```

Sem banco, os testes do armazém de contratos (`contractStore/*.test.ts` e `objectStorage.test.ts`) usam o R2 simulado e um S3 local: formato, chave do contrato e ida e volta da linha, critérios, consultas da API e dos avisos (`queries.test.ts`: paginação e total, ordens, filtros (a esfera, uma ou várias, sem diferenciar maiúsculas nem espaços), número, chaves, detalhe, contagem e janelas de vencimento), gravação (estado anterior, partes regravadas só onde mudou, divisão, mudança de UF, limpeza das versões, falha no envio, várias publicações na mesma execução e os termos pendentes e a reconsulta) e leitura (sem cópia, armazém vazio, troca de versão, arquivos da versão anterior, limite de tempo, fila e R2 fora do ar), e o armazém do Web Service sem o R2 (`service.test.ts`).

Os testes dos vencedores, também sem banco: a agregação (`winnerRows.test.ts`, com a propriedade de mil permutações do lote), o mapeamento da fonte com a página real da sondagem (`resultMapping.test.ts`), o gravador com o DuckDB de verdade (`winnerWriter.test.ts`: ano inteiro regravado só onde mudou, lápide, falha no envio, convivência com o escritor de contratos e o leitor), as consultas (`winnerQueries.test.ts`), o cliente da fonte (`comprasGovClient.test.ts`), a sondagem e a conferência por fornecedor (`resultProbe.test.ts` e `supplierCheck.test.ts`), a janela e os dias pendentes (`resultRuns.test.ts`), o `winners-lookup` (`winnersLookup.test.ts`) e a rotina (`collector/dailyRoutineSteps.test.ts` e `collector/dailyRoutine.test.ts`: nomes e ordem das etapas e vencedores desligados).

O perfil da empresa, também sem banco: a leitura da resposta da fonte e o cliente HTTP com `fetch` simulado (`services/companyLookup.test.ts`: porte e tipo jurídico pelos códigos da Receita, situação cadastral, CNAEs, endereço e contato, o que é descartado, 404, repetição em 429 e 5xx, tempo esgotado, JSON quebrado e a trava dos 14 dígitos) e a leitura da edição (`services/companyInput.test.ts`).

Os concorrentes monitorados, também sem banco (`contractStore/competitorQueries.test.ts`, sobre um armazém de exemplo): o resumo em lote (total, vigentes, recentes, última publicação e o nome do contrato mais recente), CNPJ sem contrato que não volta, a janela dos recentes, os contratos publicados desde um dia (por CNPJ e pela publicação, com a chave federal) e a recusa de CNPJ fora do formato (CPF mascarado, texto e tentativa de injeção) antes de qualquer consulta; e a máscara do CNPJ (`cnpj.test.ts`).

O cofre de documentos, também sem banco: a situação por data, com o dia da validade, o 30º e o 31º dia e a data de referência como parâmetro, e a faixa do aviso (`services/documentStatus.test.ts`); a leitura do arquivo, com o tipo pelo conteúdo, o teto de 10 MB, o nome limpo e o cabeçalho de abertura (`services/documentUpload.test.ts`); os pedidos de pessoa e de documento (`services/vaultInput.test.ts`); os arquivos no R2 simulado (`services/vaultFiles.test.ts`); o CPF fora do log numa falha do banco (`services/vaultPeople.test.ts`); as invariantes do catálogo (`documentCatalog.test.ts`) e o texto do aviso (`collector/documentNotifications.test.ts`).

`test:tenders-db` roda os testes de banco do módulo:
- **Um arquivo por vez** (`--test-concurrency=1`): vários arquivos disputam a mesma trava dos contratos e dos vencedores (a mesma, de propósito: os dois gravadores publicam no mesmo manifesto). Em paralelo, uma execução de um arquivo sai "coleta já em execução" por causa da de outro.
- **Onde:** só no banco local, pelo `TENDERS_DATABASE_URL` do `.env.dev` da raiz; recusa URL diferente de `localhost:5433/fingerence_licitacoes_dev`.
- **Isolamento:** cada teste roda numa transação desfeita no fim, então nada fica gravado.
- **O que cobre:**
  - upsert, trava e limpeza (encerrados há 12 meses e editais sem prazo; o favoritado fica);
  - `fn_edital_bate`: acento, singular e plural (pares medidos), E/OU, exclusão, valores, "incluir sem valor", encerrado, situação, UF, modalidade, órgão, município e SRP;
  - notificações: sem duplicidade, sem retroativa, só conta com acesso (a vencida não recebe), destinatários de "alterado", janelas de prazo, reprocessamento e isolamento entre contas;
  - contratos (`collector/contractRuns.db.test.ts`, com o R2 simulado): todos os tipos e os vencidos entram com o tipo, sem data de fim entra sem vencimento (e ganha o do aditivo), termos não reconsultados com a mesma data global, a publicação (versão nova com os totais, e sem mudança nada se publica), janela da coleta diária (a execução que não publica deixa as consultas como não concluídas), reconsulta dos termos, carga do mais recente ao mais antigo com retomada, publicação a cada N dias e dias marcados só depois de publicar, parada por tempo, carga sem o R2 não roda, CONTRATO_ALTERADO só depois de publicar, trava própria e o arquivo bruto (o que vai, falha no envio e execução que falha);
  - vencedores (`collector/resultRuns.db.test.ts`, com a fonte e o R2 simulados; precisa da 0087c): a coleta diária (janela de 8 dias, último dia lido pelo que a fonte tem, releitura idêntica sem publicar nem enviar bruto, fonte atrás do calendário e a volta dela, parada longa em etapas, falha antes de publicar, janela incompleta, mais de 5% de recusados, janela vazia, falha do bruto e CPF mascarado), o cancelamento tardio, a trava dividida com os contratos, a carga (do mais recente ao mais antigo, dias vazios depois do último com dado, retomada, publicação a cada N dias e marcação só depois, falha de publicação, tempo e prazo da rotina, três falhas seguidas e o reparo com `--from` e `--to`) e o status da Coleta;
  - exportação do JSON dos editais (`collector/noticePayloadExport.db.test.ts`): sem R2 não roda; lotes em partes, com o JSON e as datas de coleta; falha no envio para sem avançar, e a seguinte continua e confere (`verified`);
  - campos de busca do armazém de contratos (`contractStore/textSearch.db.test.ts`): radicais e grupos de dígitos pelo Postgres, e a frase batendo onde a busca de hoje bate;
  - contratos a vencer (`services/contractSearch.db.test.ts`, `contractSavedSearches.db.test.ts`, `contractDetail.db.test.ts` e `collector/contractNotifications.db.test.ts`), sobre um armazém de exemplo e o Postgres do banco local: cada filtro, singular e plural, só vigentes e "Só favoritos" com os vencidos, tipo de contrato e "Incluir encerrados" (com os sem vencimento), ordenações e relevância, paginação, paridade com a busca salva, total gravado com a data (e sem total com o armazém atualizando), limite de 50 à parte, prévia, isolamento, edital de origem, favoritos pela chave, as janelas dos avisos, CONTRATO_ALTERADO e o total das buscas salvas;
  - assinatura (`services/subscription.db.test.ts`): regra de acesso, teste uma vez por conta, pagamento avulso sem aplicar duas vezes (nem depois de outro pagamento ter sido aplicado) e recorrente; e o histórico de cobrança: ativação, cobrança, recusa e cancelamento (com a origem) gravados na ordem e sem duplicar, o que não mudou nada não grava, os identificadores do Mercado Pago não saem na lista, cada conta vê só os seus eventos e a lista traz no máximo os 200 mais recentes;
  - perfil da empresa (`services/companyProfile.db.test.ts`, com a fonte da consulta simulada): conta nova sem dados, edição só do que veio (vazio limpa) com o nome da conta acompanhando o fantasia ou a razão social, consulta gravando os dados e a hora, a consulta que nunca apaga o que a fonte não informou (e a lista vazia de CNAEs que limpa), falhas sem gravar nada (sem CNPJ, não achado, fonte fora do ar) e isolamento entre contas;
  - concorrentes monitorados (`services/competitors.db.test.ts` e `collector/competitorNotifications.db.test.ts`, sobre um armazém de exemplo): salvar (apelido aparado, idempotente, ordem da lista), limite de 30 por pessoa, alterar o apelido e o aviso (religar recomeça o `aviso_desde`), 404 do que não é da pessoa, isolamento entre pessoas e contas, o CHECK de 14 dígitos, o resumo (zerado para quem não tem contrato; recusa com o armazém atualizando) e os avisos: um por contrato e por pessoa nos últimos 7 dias, título pelo apelido, pelo nome ou pelo CNPJ, `aviso_desde` pelo dia de Brasília, aviso desligado e conta sem o módulo que não recebem, sem repetir numa segunda execução;
  - cofre de documentos (`services/vaultPeople.db.test.ts`, `services/vaultDocuments.db.test.ts` e `collector/documentNotifications.db.test.ts`, com o R2 simulado; precisam da `0006`): pessoas (CPF único na conta, limite de 50, edição, 404 de outra conta, apagar com a cascata dos documentos e dos avisos e só depois os arquivos do R2, e as restrições do banco), documentos (o arquivo no R2 com a chave da conta e a resposta sem ela, a situação pelo dia, o vigente de cada tipo, documento de pessoa que o dependente não vê nem abre, pessoa de outra conta recusada, limite de 300, sem R2, R2 e banco falhando sem deixar objeto solto, trocar o arquivo, apagar, link e isolamento) e os avisos (os avisos a 30, 15, 7 e 1 dia, sem repetir, a validade nova que avisa de novo, os destinatários, só conta com acesso, só o vigente, o texto, a view `usuario_com_acesso`, a etapa de lembretes da rotina e, **se o papel `licitacoes_coletor` existir no banco**, a leitura sob esse papel e a identidade fechada);
  - identidade própria: cadastro PJ transacional com teste de 15 dias, login só por e-mail, usuário bloqueado, Google existente e cadastro pelo Google sem senha, recuperação com validade, limite de erros e consumo único, e criação do admin;
  - API:
    - travas: conta sem o módulo, inativa ou alheia dá 404, dependente sem acesso dá 403 e assinatura vencida dá 402;
    - isolamento entre contas e entre pessoas da mesma conta;
    - busca: filtros, ordenações, paginação e paridade com a busca salva; esfera e situação (por cima de uma busca salva, nos editais; esfera nos contratos e a lista `spheres` de `/domains`), com o 400 de esfera ou situação inválida;
    - buscas salvas: validações, limite de 50 e prévia;
    - acompanhamento e histórico, notificações, painel e equipe (cadastro com dados de trabalho, edição, conflito de e-mail e CPF, isolamento entre contas, foto no R2 simulado e perfil do titular) e empresa (ler, editar, consultar o CNPJ da conta com a fonte simulada, 403 do dependente, 404 de outra conta, 400, 422, 503 e 500 sem detalhe interno e o limite de consultas);
    - favoritos: de cada pessoa, sem duplicar, na busca, no detalhe e no filtro `favoritesOnly`;
    - concorrentes por HTTP: validações (CNPJ, apelido, corpo vazio), salvar com máscara (201 e 200), listar, alterar, resumo do armazém (e o 503 com ele atualizando, com a lista seguindo), isolamento da colega e de outra conta, limite de 30 e o limite de consultas do resumo;
    - cofre por HTTP: catálogo, fichas e arquivos compartilhados com os membros da conta, isolamento entre empresas, validações de CPF, papéis, tipo, validade e arquivo, troca e exclusão de anexos, URL temporária, indisponibilidade do R2 e limite de envios;
    - contratos por HTTP: a chave com a barra codificada na URL, chave fora do formato (404), armazém atualizando (503 com o código `CONTRACT_STORE_UPDATING`) e os totais da Coleta vindos do manifesto;
    - itens e arquivos do PNCP com cache;
    - rotas por HTTP (`routes/routes.db.test.ts`).

## Como medir o volume

Depois de uma varredura:

```sql
SELECT count(*) AS editais,
       pg_size_pretty(pg_table_size('licitacoes.edital'))          AS tabela,
       pg_size_pretty(pg_indexes_size('licitacoes.edital'))        AS indices,
       pg_size_pretty(pg_total_relation_size('licitacoes.edital')) AS total,
       pg_total_relation_size('licitacoes.edital') / greatest(count(*), 1) AS bytes_por_edital
  FROM licitacoes.edital;
```

**Projeção de 12 meses (decisão 21 do escopo):**
1. Para cada modalidade coletada, uma requisição à consulta `publicacao` dos últimos 30 dias, lendo `totalRegistros`.
2. Somar e multiplicar por 12.
3. Multiplicar pelos bytes por edital (tabela e índices ÷ registros).
4. Comparar com o espaço livre do Postgres no Render antes de aplicar em produção.

É uma estimativa: o fluxo do PNCP varia de mês a mês.

## Decisões de mapeamento e datas

- **Datas do PNCP:** chegam sem fuso, no horário de Brasília. A conexão do coletor fixa `timezone = America/Sao_Paulo`, e o banco grava em `timestamptz`. O cliente devolve as datas como texto.
- **Valor estimado:** `0` vira nulo, porque é orçamento sigiloso ou não informado. Valor negativo também vira nulo: é erro de cadastro na origem, e o PNCP já mandou um caso real. Assim o edital não se perde. Com filtro de valor, esses editais ficam de fora da busca.
- **Textos:** os vazios (`""`) viram nulos e são aparados. Códigos vêm como número ou texto e são aceitos dos dois jeitos.
- **Datas das fontes municipais (TCEs, Petrópolis):** data de fato ocorrido (publicação, assinatura, autuação) só vale de 1990 até hoje + 7 dias; data agendada (sessão, abertura, início de vigência), até hoje + 1 ano. Fora disso (erros de digitação na origem, como 3023), fica vazia. As datas gravadas antes dessa regra são listadas por `npm --prefix apps/tenders/api run repair:source-dates` (só leitura); `-- --apply` as deixa vazias e escreve no banco, então só com confirmação explícita.
- **Registro inválido:** CNPJ sem 14 dígitos, UF fora do padrão, data fora do formato etc. conta como erro na execução, com o número de controle, e não derruba a página.
- **Edital sem prazo de proposta** (como dispensa sem disputa): entra na coleta incremental e aparece no Histórico. A varredura de oportunidades abertas usa os prazos informados pela fonte.
- **`hash_payload`:** SHA-256 do JSON com as chaves ordenadas. A mesma resposta em outra ordem dá o mesmo hash.
- **`link_pncp`:** `https://pncp.gov.br/app/editais/{cnpj}/{ano}/{sequencial}`.
- **`link` das notificações:** `/editais/<id>` ou `/contratos/<chave codificada>`, a partir do início do app do módulo. A tela completa com `/licitacoes/app` (decisão 24).

## Arquivo bruto no R2

O arquivo bruto (`collector/archive.ts`): o que as coletas leem do PNCP fica guardado no Cloudflare R2, barato e completo, e o Postgres guarda só o que a busca usa.

- **O que vai:**
  - contratos (coleta diária e carga): todos os registros lidos, inclusive os que não entram na base;
  - termos dos contratos: a resposta de cada consulta, com o número de controle (`null` quando o PNCP não conhece o contrato);
  - editais: a varredura e o comando `collect` arquivam alterações. A incremental arquiva os registros municipais aceitos da janela, inclusive em retomadas, para que falhas de envio não deixem lacunas no bruto.
  - Itens e arquivos abertos na tela não vão.
- **Chave:** `<pasta do ambiente>/<fonte>/<conjunto>/<AAAA>/<MM>/<DD>/<execução>-<parte>.jsonl.gz`, com o dia da coleta em Brasília. Exemplo: `producao/pncp/contratos/2026/10/18/412-0001.jsonl.gz`. Conjuntos: `contratos`, `contratos-termos` e `editais` (fonte `pncp`) e `resultados` (fonte `comprasgov`, dos vencedores, com o CPF mascarado). A pasta do ambiente (`R2_STORAGE_PREFIX`) é posta pelo cliente (`objectStorage.ts`); o resto do código usa as chaves sem ela.
- **Formato:** JSON Lines compactado com gzip. Cada linha é `{ "collectedAt": "<ISO>", "record": <o registro como veio> }`; nos termos, também `controlNumber`.
- **Partes:** a execução junta as linhas na memória e envia a parte ao passar de 16 MB brutos (`ARCHIVE_PART_BYTES`). O que sobra vai no fim, inclusive quando a execução falha.
- **Detalhes da execução:** `detalhes.archive = { enabled, files, records, bytes, failures }`, com o tamanho compactado. Configurações › Coleta mostra a linha "Arquivo bruto" na varredura e na coleta diária de contratos.
- **Falha no envio:** o SDK repete o envio. Se ainda falhar, a parte é descartada e conta um erro (`kind: 'archive'`, com a chave). A coleta segue, e a execução fica "Parcial".
- **Desligado:** sem as 5 variáveis do R2, a coleta segue sem arquivo, avisa no log e grava `enabled: false`.
- **Cliente:** `objectStorage.ts`, com o `@aws-sdk/client-s3` (instalado só com versões de pelo menos 2 semanas), região `auto`, caminho `/<bucket>/<chave>` e checksums só quando a operação exige. Envia, baixa, lista e apaga (um por vez: o DeleteObjects exige checksum do corpo).
- **Configuração existente:** o bucket privado e as credenciais são preservados. As cinco `R2_*` atendem o processo do coletor e o leitor da API; no ambiente local, o prefixo é `local`. O PC mantém seu arquivo próprio e seus aliases até a atualização autorizada. As chaves nunca vão para o repositório, o log ou os detalhes da execução.

**Editais sem o JSON no banco** (parte 2 do mesmo plano): o coletor não grava mais `licitacoes.edital.payload`, só o hash dele. O que já estava gravado sai em três passos, banco por banco:
1. **migration 0087:** a coluna passa a aceitar NULL;
2. **`notices-payload-export`:** lê o JSON gravado em ordem de id, em lotes de 2.000 (um arquivo por lote), e envia para `pncp/editais-legado/<AAAA>/<MM>/<DD>/<execução>-<parte>.jsonl.gz`, com `controlNumber`, `firstCollectedAt` e `lastCollectedAt` em cada linha. É uma execução `MANUAL`, retomável (continua do maior `lastId` das anteriores). No fim, confere que não sobrou JSON depois do último id e grava `detalhes.verified`. Sem o R2, não roda;
3. **migration 0088:** remove a coluna. Ela recusa rodar se ainda houver JSON sem uma exportação com `verified: true` no mesmo banco.

Ordem histórica já concluída: deploy do código da parte 2, exportação, conferência e só então a 0088. Não repetir essa operação na base atual. A remoção não tem volta: o JSON fica só no R2.

### Incorporação dos Diários Oficiais

O comando `diaries` lê os originais de `diarios-oficiais/originais/v1/` e incorpora os atos identificados às buscas e anexos atuais de Licitações. A descoberta do histórico e das novas entradas, os resultados da extração e os estados de processamento usam o prefixo `diarios-oficiais/incorporacao/v1/`. O SHA-256 do original é conferido durante a leitura. Cada lote concluído é retomável e usa a trava do catálogo de destino.

```powershell
# Inventário de um recorte, somente leitura
npm run diaries -- --state MS --from 2021-01-01 --to 2026-12-31
# Depois de confirmar o ambiente de destino, iniciar o acompanhamento contínuo
npm run diaries -- --apply --follow --ocr --max-files 5
```

O modo contínuo concilia o R2 periodicamente e prioriza os objetos novos e os recortes em andamento. O executor também verifica a folga de memória e disco antes de ler os originais. Para reconhecer páginas digitalizadas, instale Poppler (`pdftoppm`) e Tesseract com o pacote de idioma português na máquina coletora. O parâmetro `--ocr` usa esses executáveis com arquivos temporários e limites por lote. Páginas ainda ilegíveis, formatos desconhecidos, referências ambíguas e falhas de extração ficam registradas para retomada e conferência. O parâmetro `--retry-pending` adianta a revisão dos objetos pendentes.

A ligação de um ato a um edital que já existe não usa a trava da coleta (a lista de arquivos do edital no R2 fica sob a trava do acervo); só a criação de edital municipal novo e os contratos esperam as travas. Com a trava ocupada (o PNCP rodando), esses atos ficam como `Aguardando trava` e voltam em 30 min, sem prender o resto da edição. Uma edição com atos ainda sem correspondência é revista em 1, 2, 4... dias, até 30; um vínculo novo recomeça o espaçamento. O código de saída é 75 (adiado) só quando nada avançou por trava ou falta de recursos; com `--drain`, também quando o lote encheu.

O catálogo de editais reaproveita as referências nativas já existentes. Os contratos e seus termos usam o armazém e o catálogo de anexos existentes. Quando a edição inteira é um PDF confirmado, os anexos referenciam diretamente o objeto original. Os ZIPs do DOM/SC fornecem os metadados dos atos, e os PDFs oficiais correspondentes são arquivados no processamento. A busca padrão combina o catálogo incorporado com a consulta ao vivo do PNCP.

## Armazém de contratos no R2

O armazém (`contractStore/`): os contratos saem do Postgres e ficam em arquivos Parquet no R2, consultados pelo DuckDB (`@duckdb/node-api`). O coletor grava no armazém, e a API e as telas leem dele; `licitacoes.contrato` não existe mais (migration 0087b). No Postgres ficam só os dados de cada conta (favoritos, buscas salvas e avisos, que guardam o número de controle do contrato) e os dias da carga.

- **Conjuntos** (`layout.ts`), em `contratos/arquivos/<conjunto>/<pasta>/v<versão>-<nº>.parquet`:
  - `vigentes`: vencimento de hoje em diante, por faixa de vencimento (semana no 1º ano, mês no 2º, ano até 10 anos e `depois`; a pasta é o dia em que a faixa começa), em partes de até 30 mil linhas, por vencimento e UF. É refeito a cada publicação. A faixa da semana de 31/12 (fim do ano fiscal) pode ter centenas de milhares de contratos, por isso também é dividida;
  - `contratos`: todos, por ano do contrato, em partes de até 30 mil linhas por faixa de UF e número de controle. No piloto, a ordem por UF deixou a busca de palavra com UF de 3 a 9 vezes mais rápida, sem piorar órgão nem detalhe;
  - `fornecedor`: todos, só as colunas da lista, por ano, em partes de até 60 mil linhas por faixa do CNPJ do fornecedor.
  - **Por que partes desse tamanho:** cada parte é ordenada sozinha na gravação. Na importação dos 351 mil contratos locais, uma parte de 50 mil linhas não coube em 128 MB do DuckDB; com até 30 mil, a gravação coube em 160 MB (e também em 128 MB, mais devagar). Com ~2,2 milhões de contratos em produção, a primeira publicação da carga estourou 160 MB (31/10 e 02/11/2026), e o gravador passou a usar 1 GB por padrão (`TENDERS_DUCKDB_MEMORY_MB`).
- **Colunas:** as da antiga `licitacoes.contrato` (as datas e horas do PNCP como vieram, os termos em JSON), as datas da coleta, `radicais` e os grupos de dígitos de número, processo, controle e compra.
- **Busca de texto** (`textSearch.ts`): os radicais vêm do Postgres (`licitacoes.pt_unaccent`, o mesmo dicionário dos editais), e os grupos de dígitos de `licitacoes.fn_grupos_digitos`. Cada termo da busca vira a sequência dos seus radicais e bate quando ela aparece no texto do contrato. Palavras curtas no meio da frase (como "de") não exigem a posição exata.
- **Critérios** (`criteria.ts`): a regra única de termos (E/OU), exclusões, UF, município, órgão, categoria, fornecedor e faixa de valor, e de "vigente", usada pela tela, pela prévia e pelo total das buscas salvas e pelos avisos. O que vem da pessoa entra sempre como parâmetro. A relevância é simplificada: mais termos batendo primeiro e, no empate, o termo mais perto do começo do texto.
- **Chave do contrato** (`layout.ts`, `isContractKey`): o número de controle do PNCP (`03353358000196-2-000216/2026`) ou, nos federais, `comprasgov-<id>`. Só chave nesse formato vira consulta, favorito ou aviso; a das rotas é conferida antes e, fora do formato, dá 404. As chaves entram nas consultas como literais depois dessa conferência: com literais o DuckDB usa os mínimos e máximos dos arquivos para pular os que não têm o contrato.
- **Consultas** (`queries.ts`): a lista da tela (`vigentes` ou, com "Incluir encerrados" e "Só favoritos", `contratos`), com o total tirado da própria página quando ela é a última e, senão, uma segunda consulta na mesma vaga da fila; o detalhe e a existência pela chave; a contagem dos vigentes de uma busca; e os vigentes que vencem numa janela de dias (por critérios ou por chaves), para os avisos.
- **Manifesto** (`contratos/manifesto.json`, `manifest.ts`): a versão, o dia dos vigentes, os totais e os arquivos de cada conjunto, com linhas, tamanho e início da faixa.
- **Gravação** (`writer.ts`, coletor, com a trava dos contratos):
  1. baixa o manifesto e os arquivos para a cópia de trabalho;
  2. guarda as mudanças da execução numa tabela do DuckDB, no banco de trabalho em disco (1 GB de memória por padrão, `TENDERS_DUCKDB_MEMORY_MB`; 1 linha de execução). Contrato igual (mesmo hash, vencimento e conferência dos termos) não muda;
  3. publica: regrava só as partes com contrato novo ou mudado (onde ele está e onde estava), divide a parte que passa do limite, refaz os vigentes (numa tabela do banco de trabalho, não na memória), envia os arquivos e, por último, o manifesto;
  4. apaga do bucket o que nenhum dos dois últimos manifestos usa.

  Falha no envio para antes do manifesto: a versão em uso não muda.
- **Leitura** (`reader.ts`, Web Service):
  - copia os arquivos do manifesto para uma pasta local e abre as visões `vigentes`, `contratos` e `fornecedor`;
  - confere o manifesto a cada 10 minutos, baixa só os arquivos novos e troca as visões numa transação; os arquivos da versão anterior ficam até a troca seguinte;
  - até 2 buscas ao mesmo tempo, 20 s por busca, DuckDB com 128 MB;
  - sem cópia pronta: `ContractStoreUnavailableError`, que a API responde como **503** com `code: "CONTRACT_STORE_UPDATING"` e a mensagem "Os contratos estão sendo atualizados. Tente de novo em instantes."; consulta que passa do limite de tempo responde **504** (`CONTRACT_SEARCH_TIMEOUT`);
  - armazém sem nenhuma publicação: visões vazias.
- **No Web Service** (`service.ts`): o leitor começa junto com o servidor (`server.ts`), em segundo plano, na pasta temporária da máquina (`licitacoes-contratos`); o `/health` e o resto do sistema não esperam. Até a cópia ficar pronta (cerca de 1 minuto depois de um deploy ou reinício), as rotas de contratos respondem 503. Sem as variáveis do R2, ou com elas incompletas, o servidor sobe do mesmo jeito: o log registra o motivo (sem mostrar as chaves) e os contratos ficam indisponíveis.
- **No processo do coletor:** a coleta e os avisos da mesma rotina usam a mesma pasta de trabalho (`licitacoes-contratos-coletor`, no disco temporário): o que a coleta publicou já está lá quando os avisos começam, sem baixar de novo.
- **Sem extensões baixadas:** o DuckDB lê só arquivos locais, com o que vem embutido (parquet, json, icu). Os arquivos chegam pelo cliente do R2.

## Vencedores das licitações

Vencedores das licitações: quem ganhou cada licitação da Lei 14.133, lido do Compras.gov.br (dados abertos, sem autenticação) e guardado como o quarto conjunto do armazém Parquet do R2. Não há tabela de resultados no Postgres. O Web Service baixa e abre o conjunto `vencedores` (`WEB_STORE_DATASETS`, em `service.ts`) para a página do CNPJ (Parte 4, seção [Página do CNPJ](#página-do-cnpj)); sem arquivos de vencedores no manifesto a visão fica vazia e as consultas devolvem zeros. O aceite da Parte 3 é o comando `winners-lookup --cnpj`.

- **A fonte** (`comprasGovClient.ts`, medida em 25/10/2026 pela `winners-probe`):
  - `GET https://dadosabertos.compras.gov.br/modulo-contratacoes/3_consultarResultadoItensContratacoes_PNCP_14133` com `pagina`, `tamanhoPagina` (máximo 500; 501 dá HTTP 400), `dataResultadoPncpInicial` e `dataResultadoPncpFinal`;
  - **o fim da janela é inclusivo**: o dia 14/09 deu 9.719 registros, o dia 15 deu 8.328 e a janela de 14 a 15 deu 18.047;
  - uma linha por **item** e resultado; 6,7 milhões de registros desde 2021-08 (de 150 mil a 250 mil por mês em 2024 e 2025); página de uns 200 ms; cobertura nacional (25 UFs e 153 órgãos numa amostra de 2.500);
  - o documento de pessoa física vem com 11 dígitos, de pessoa jurídica com 14 e de estrangeira com 9;
  - **a fonte pode parar**: ela ficou 26 dias sem dado novo (o último dia foi 29/09/2026). A coleta trata isso, abaixo;
  - **a paginação falha na primeira leitura de um dia** (medido em 25/10/2026): a soma das páginas é igual ao `totalRegistros`, mas de 1% a 12% das linhas vêm em duas páginas seguidas e outras tantas não vêm em página nenhuma. A leitura seguinte do mesmo dia, com outro tamanho de página, veio completa nos 9 dias em que se mediu. Pedir a mesma página de novo devolve a mesma resposta (e o tamanho da primeira leitura não importa: 500 e 437 falharam igual). Das 20 amostras de dias de 2021 a 2026, 13 vieram assim (os 7 inteiros eram, em 6 casos, de até duas páginas), e dias que já tinham sido lidos várias vezes vieram inteiros. A causa na fonte não foi achada. A contagem de páginas não pega isso; a contagem de linhas distintas pega (abaixo).
- **Conjunto `vencedores`** (`layout.ts`, `winnerRows.ts`): uma linha por licitação (número de controle da compra) e fornecedor, em `contratos/arquivos/vencedores/<ano da compra>/v<versão>-<nº>.parquet`, em partes de até 25 mil linhas pela chave.
  - **Chave:** `<fornecedor>|<número de controle da compra>`. Empresa: os 14 dígitos do CNPJ. Pessoa física, estrangeira e sem documento: o documento (CPF mascarado `***.456.789-**`, texto saneado ou `sem-documento`), `#` e 8 caracteres de um hash do nome, para duas pessoas com os mesmos 6 dígitos não se fundirem.
  - **Colunas:** órgão (pelo número de controle), UF e unidade, dados do fornecedor, o mapa dos itens (`{"<item>/<sequencial>": [valor, "AAAA-MM-DD"]}`, em ordem numérica), quantidade de itens, valor total (centavos inteiros, sem ponto flutuante), primeira e última data, hash do conteúdo e as datas da coleta.
  - **Manifesto:** o mesmo dos contratos, com a chave nova `datasets.vencedores` (o formato continua 1: o Web Service antigo ignora a chave). O gravador de contratos carrega a lista adiante em toda publicação; sem isso, publicar contratos apagaria os vencedores do manifesto e a limpeza apagaria os arquivos. Há teste para isso.
- **Agregação** (`winnerRows.ts`, função pura): cada resultado tira a chave `item/sequência` de todas as linhas da compra e, se for vencedor, põe o item na linha do fornecedor atual. Isso cobre sobrescrita, cancelamento, reativação, valor ou data corrigidos e a troca de fornecedor do mesmo item. Os totais são sempre recalculados a partir do mapa, e linha com hash igual não muda (reler não publica nada). Linha que perde o último item vira lápide e sai do arquivo; **nada é removido por ausência**. O nome, o porte e a unidade do fornecedor variam de um item para outro da mesma linha (medido: uma empresa vinha "ME" nos itens de um dia e "Demais" nos do dia seguinte), então eles vêm sempre do **primeiro item da linha** (menor número e sequência): assim o estado só depende dos itens, e não da ordem nem da divisão em lotes (a regra anterior, "o mais recente do lote", fazia de 15 a 20 linhas mudarem a cada releitura). Se o primeiro item é cancelado, a linha guarda os dados dele até o novo primeiro item ser lido de novo.
  - **Quem vence:** situação 1 (informado) sem data de cancelamento. Situação 2 ou data de cancelamento é cancelado. A 3 (cadastro de reserva) e qualquer outra não vencem. O campo `ordemClassificacaoSrp` (61% preenchido) pode separar vencedor de classificado depois dele: no piloto de 09/2026, 840 de 176.070 vencedores (0,48%) têm ordem acima de 1 (`winnersWithRankAboveOne`) e hoje contam como vencedores. Não apareceu nenhuma situação 3 (reserva) e 34 registros vieram na situação 4, que também não vence.
- **Gravação** (`winnerWriter.ts`, coletor, com a trava dos contratos): baixa só os arquivos dos vencedores; o estado anterior vem por compra (as mudanças da execução valem mais que os arquivos); publica regravando o ano inteiro de cada ano tocado; envia os arquivos novos, o manifesto por último, e apaga do bucket o que nenhum dos dois últimos manifestos usa. DuckDB de 128 MB e 1 thread, partes de 25 mil linhas. É uma cópia consciente de trechos do gravador dos contratos, para não mexer no que está em produção.
- **Coleta diária** (`resultRuns.ts`, `winners-daily`): relê **7 dias antes do último dia lido** (a atualização de um resultado chega até 8 dias depois), até hoje, em etapas de até 7 dias depois de uma parada. O último dia lido é o último dia em que a fonte **tinha registro**, e nunca passa dele: com a fonte parada, a janela só se repete, sem publicar nada, e quando ela voltar nenhum dia fica para trás. Janela sem nenhum registro falha. Mais de 5% de registros recusados (com pelo menos 100 lidos) derruba a execução. Lote de 4.000 registros, que pode atravessar páginas.
  - **Cada dia é lido sozinho e só vale se vierem todas as linhas dele.** A identidade de uma linha é licitação, item e sequência (`sourceRowKey`); o dia confere as linhas distintas com o `totalRegistros`. Faltando, lê o dia de novo com outro tamanho de página (`RETRY_PAGE_SIZES`: 499, 437 e 389), aplicando só as linhas que ainda não vieram (a linha repetida não é aplicada nem arquivada outra vez). Depois de `MAX_READ_PASSES` (4) leituras sem completar, o dia não vale como lido: a execução sai PARCIAL com o erro `incomplete` (total informado, linhas distintas e leituras), a consulta fica não concluída e a janela é relida na próxima. Fonte fora do ar encerra a janela; um dia incompleto não impede os outros.
  - **Custo:** o dia que vem falho custa duas leituras. A carga completa (cerca de 13.500 páginas) passa a ~27 mil pedidos, uns 13 h de espera a 1,7 s por página; a coleta diária (9 dias, uns 7 úteis de cerca de 17 páginas) fica em ~240 pedidos, uns 7 min de leitura, antes de publicar. Medido numa janela fria de 12 dias: 408 pedidos e 12,7 min, com a publicação.
- **Carga histórica** (`winners-backfill`): do dia mais recente ao mais antigo, **um dia por vez**, retomável pela tabela `resultado_carga_dia`. Publica a cada 20 dias concluídos e no fim do bloco, e só depois de publicar marca os dias. Dia vazio depois do último dia com dado da fonte não é carregado e não fica pendente (é da coleta diária). Dia que não completa (acima) fica pendente e conta como dia com falha. Três falhas seguidas encerram o bloco. `--from` ou `--to` fazem **reparo**: releem a faixa inteira, mesmo os dias já marcados.
- **Arquivo bruto** (`comprasgov/resultados`): o registro como veio, só quando é inédito (dia ainda não coberto), mudou o estado de uma linha ou foi recusado, **com o CPF de 11 dígitos mascarado antes de entrar**. O bruto é descarregado antes de cada publicação, e falha no envio dele cancela a publicação e deixa tudo como não lido.
- **Detalhes da execução:** `queries` (a janela e até onde foi lida), `sourceLastDay`, `metrics` (páginas, linhas repetidas, leituras extras e dias incompletos, tempos de leitura, de aplicação e de publicação, registros por situação, linhas novas, alteradas, removidas e iguais, dias vazios, cancelamentos por atraso e o pico de memória do processo), `publications` e `store`. Configurações › Coleta tem o card "Vencedores".
- **Histórico do deploy original**: aplicar a **0087c** na produção antes (fora das 06:00 de Brasília; ela não depende da 0088); o merge sobe o Cron Job e o Web Service com `TENDERS_WINNERS_ENABLED` desligada, ou seja, inertes; depois do piloto aprovado, a flag é ligada no Cron Job com `TENDERS_WINNERS_BACKFILL_MINUTES=30`, acompanhando 2 ou 3 rotinas (duração, `rssMb` entre as etapas, tempo de publicação e o card). Conferir antes, no Render, o limite de duração e a memória do Cron Job.
- **Risco de rollback do coletor:** voltar o escritor para uma versão sem a linha do gravador de contratos que carrega `vencedores` adiante faz a próxima publicação de contratos apagar os vencedores do manifesto e os arquivos do bucket (refazer a carga leva dias). Esse risco histórico continua relevante ao escolher versões para o escritor.

## Contratos federais

Contratos federais: os contratos dos órgãos federais que o PNCP não tem (lei antiga, o que ele nunca recebeu e os empenhos), lidos do Compras.gov.br (dados abertos, sem chave) e gravados no mesmo armazém do R2. Entram em Contratos a vencer, na busca, nos favoritos, nas buscas salvas, nos avisos de vencimento e na página do CNPJ, sem tela nova. Na UFMG, 22% dos contratos vigentes não estavam no PNCP.

- **A fonte** (`comprasGovClient.ts`, medida em 26/10/2026):
  - `modulo-contratos/1_consultarContratos` (por início da vigência) e `1.2_consultarContratos_FimVigencia` (por fim da vigência), com os mesmos campos nas duas; exigem `codigoOrgao` e uma janela em que o fim está a **no máximo 365 dias do início** (o ano de 2024 inteiro passa; de 01/01/2024 a 01/01/2025, não: HTTP 400); `tamanhoPagina` de 10 a 500;
  - `modulo-uasg/2_consultarOrgao` (12.096 órgãos ativos, 1.159 federais, 1.104 no SISG) e `modulo-uasg/1_consultarUasg` (22.175 unidades, com UF e código do IBGE);
  - **não há id do contrato**: a chave é a unidade gestora, o tipo e o número (`153254-50-00586/2023`), e cerca de 0,3% dos contratos vêm registrados duas vezes (vale a inclusão mais recente);
  - **a paginação falha na primeira leitura** (a mesma dos vencedores, mas pior em janelas grandes): na amostra de 10 órgãos de 2025, a primeira leitura veio incompleta em 6 (de 78% a 99% das linhas), e no Ministério da Saúde (17 mil linhas) nem as 4 leituras fecharam (faltaram 2). A leitura (`federalSource.ts`) confere as linhas completas distintas com o `totalRegistros`; faltando, relê com 499 e, se ainda faltar, **divide a janela ao meio** (até 5 vezes, faixas de uns 11 dias) e confere cada metade sozinha;
  - **o módulo está parado desde o começo de setembro de 2026** (a última inclusão da UFMG é de 21/08 e a dos outros órgãos, de até 03/09): a coleta não supõe dado novo, e o painel mostra até quando a fonte tem dado;
  - volume: cerca de 131 mil linhas por ano, 82% empenhos; só 24% dos órgãos têm alguma.
- **O que entra** (`federalMapping.ts`): só a linha **sem** número do contrato no PNCP (com ele, vale o PNCP, que traz os termos), não excluída na origem e incluída há mais de **45 dias** (ela pode ganhar o número logo). Todos os tipos, empenhos inclusive. Ficam de fora, contadas por motivo: `withPncpNumber`, `excluded`, `recent`, `agencyWithoutCnpj` (órgão sem CNPJ válido) e `termEndsBeforeStart` (fim antes do início, cadastro errado da fonte: contado à parte porque o ciclo releria a linha toda semana). Linha fora do formato é erro contado, e mais de 5% numa janela (com 100 linhas ou mais) derruba a execução.
  - **Chave:** `comprasgov-<unidade>-<tipo>-<número>` (até 60 caracteres; o número só com letras, dígitos e `/ _ . -`, o resto vira `_`). O padrão está em `contractStore/layout.ts` e `apps/tenders/web/src/utils/contractKey.ts`, com os mesmos testes. O ano é o do número (`/2023` ou `2024NE...`), senão o do início da vigência; `contractSequence` é 0 (só servia ao link do PNCP).
  - **CNPJ do órgão:** o que o PNCP usa para o órgão, aprendido dos números de controle das próprias linhas (o mais frequente da janela) ou, sem eles, o do cadastro na **forma da matriz** (raiz, 0001 e dígitos verificadores). O cadastro da fonte perde o zero à esquerda (a ANP vem com 13 dígitos): completa e confere os dígitos. Medido: a matriz bate em 175 de 175 contratos de 7 órgãos, mas o Ministério dos Povos Indígenas usa o CNPJ de outro órgão, e o Exército publica o mesmo órgão (e até a mesma unidade) com 3 CNPJs (85% na matriz); por isso vale o aprendido.
  - **Tipo:** 50→1, 52→2, 53→3, 54→4, 56→5, 57→6, 97→9, 99→7, 98→8, 96→10, 95→11, 94→12; credenciamento (51) e os desconhecidos caem em "Outros" com o nome da origem. **Categoria** pelo nome, sem acento nem maiúsculas.
  - **Fornecedor:** 14 dígitos é PJ; 11 é PF com o CPF mascarado (`***.456.789-**`); outro formato fica sem tipo. O nome do MEI traz o CPF no cadastro público e segue como está.
  - **Vencimento:** só o fim da vigência da fonte, que acompanha os aditivos só em parte; o detalhe avisa e diz que a fonte não informa aditivos. O hash vem dos campos guardados, não do registro bruto: o `valorAcumulado` e as parcelas mudam a cada pagamento e não reescrevem o contrato.
- **Andamento** (`federalProgress.ts`, tabela `licitacoes.federal_orgao`, migration 0087d): um registro por órgão federal, com o CNPJ do cadastro e o do PNCP, se a fonte tem contrato dele (`com_dados`), o ano de início mais antigo que a carga já leu e publicou, quando o ciclo o leu e a inclusão mais recente vista. **Nada é marcado antes de o armazém publicar.**
- **Carga** (`federalRuns.ts`, `federal-load`): por órgão, do ano atual para trás até `TENDERS_FEDERAL_FROM`, **uma janela por ano**, cada uma só vale completa; retomável pelo ano mais antigo lido, em blocos de `TENDERS_FEDERAL_MINUTES`. Publica a cada 25 janelas e no fim do bloco. Janela que falha deixa o órgão parado e o bloco segue para o próximo; três janelas seguidas com falha encerram o bloco (`stoppedBy: source`). Órgão sem contrato em nenhum ano fica "sem dado" e é medido de novo a cada 90 dias. Com `--orgao` ou `--from`, é reparo: relê todos os anos.
- **Ciclo de 7 dias** (`federal-cycle`): só nos órgãos com dado, lê os **vigentes** (pelo fim da vigência, de 30 dias atrás até o maior fim visto, no mínimo 1 ano à frente e no máximo 15) e os **iniciados nos últimos 120 dias**. Só marca o órgão como lido depois de todas as janelas dele virem completas e o armazém publicar. Atualiza antes a lista de órgãos e a de unidades; a de unidades incompleta falha a execução (contrato sem UF e município não seria corrigido depois). Fonte sem dado novo termina com **sucesso**.
- **Aviso de vencimento:** o contrato federal favoritado que muda de vencimento gera `CONTRATO_ALTERADO` depois de publicar, como os do PNCP.
- **Arquivo bruto** (`comprasgov/contratos`): o registro como veio, só o que entrou, mudou ou foi recusado, com o CPF de 11 dígitos mascarado antes de entrar; descarregado antes de publicar (falha no envio cancela a publicação).
- **Detalhes da execução:** `backfill` (carga: ano de início, órgãos concluídos, parada) ou `cycle` (elegíveis, lidos, parada), `metrics` (páginas, janelas, janelas incompletas e divididas, linhas repetidas, tempo de leitura, de aplicação e de publicação, e as linhas puladas por motivo), `agencies`, `units`, `sourceLastInclusion`, `publications`. Configurações › Coleta tem o card "Contratos federais".
- **Rotina diária:** as etapas `tenders-federal-cycle` e `tenders-federal-backfill` só rodam com `TENDERS_FEDERAL_ENABLED=1` e usam só o tempo que sobra do prazo da rotina. Essas variáveis pertencem ao processo do coletor, não ao servidor HTTP.
- **Histórico do deploy original:** aplicar a **0087d** na produção antes (fora das 06:00 de Brasília; vem antes da 0088 e não depende dela); o merge sobe o Cron Job e o Web Service com a variável desligada, ou seja, inertes; depois do piloto aprovado, a variável é ligada no Cron Job com `TENDERS_FEDERAL_MINUTES=30` ou 60, acompanhando 2 ou 3 rotinas (duração, `rssMb`, tempo de publicação e o card). Antes de ligar, os Termos e a Privacidade precisam creditar o Compras.gov.br (texto aprovado pelo titular do projeto).

## Página do CNPJ

A página do CNPJ: o que um CNPJ é nos dados, como fornecedor (contratos e licitações vencidas) e como órgão (contratos e editais abertos). Os dados são públicos e iguais para todas as contas; a trava do módulo (acesso valendo) vale como nas outras rotas.

- **CNPJ** (`cnpj.ts`, uma regra só no backend; no front, `apps/tenders/web/src/utils/cnpj.ts` e o `isValidCnpj` de `packages/ui/src/utils/brazilDocuments.ts`):
  - `isCnpjFormat` confere só os 14 dígitos e vale nos filtros das buscas (a fonte traz CNPJs com dígito verificador errado: 5 de 92.281 fornecedores nos contratos reais);
  - `isValidCnpj` confere também os dígitos verificadores e vale para abrir a página (`400` com "CNPJ inválido"), para reconhecer um CNPJ nas caixas de busca e para os nomes virarem link;
  - `requireCnpjFormat` e `InvalidCnpjError`: as consultas do armazém só aceitam CNPJ no formato, e ele entra como literal SQL.
- **Busca de contratos por fornecedor mais rápida** (`criteria.ts`): com filtro de fornecedor e sem termos, exclusões, número nem esfera (colunas que o `fornecedor` não tem: ele guarda só as da lista, `SUPPLIER_COLUMNS`), a lista lê o conjunto `fornecedor` (todos os contratos, ordenados pelo CNPJ do fornecedor), com `fornecedor_documento IN ('...')` como literal para o DuckDB pular os arquivos. Medido no armazém local (351 mil contratos, 1 thread e 128 MB): de 160–277 ms para 63–110 ms. A poda por órgão foi testada e **retirada**: o `contratos` é ordenado por UF antes do número de controle, a faixa do CNPJ do órgão não pula arquivo e a busca ficou igual ou mais lenta. Se a base crescer a ponto de pesar, o conserto é um conjunto `orgao` ordenado pelo CNPJ do órgão (fora do plano). Com esfera, a busca com fornecedor lê `contratos` ou `vigentes`, como a de fornecedor com texto: sem a poda por arquivo do `fornecedor`, fica mais lenta (não medida no armazém de produção); se pesar, o conserto é a coluna `esfera` no conjunto `fornecedor`, o que muda o formato do armazém e pede republicá-lo.
- **API:**
  - `GET /api/tenders/cnpj/:cnpj`: `{ cnpj, name, supplier, agency, coverage }`;
    - `supplier` (`null` sem contratos nem vitórias): `contracts` (total, vigentes, valor, primeira e última publicação), `winners` (licitações, itens, valor, primeiro e último resultado e `byYear`) e `topAgencies` (os 10 órgãos que mais contrataram, pelo valor);
    - `agency` (`null` sem contratos nem editais abertos): `contracts`, `openNotices` (do Postgres) e `topSuppliers` (só fornecedores com CNPJ: o CPF mascarado serve a várias pessoas);
    - `coverage`: `contractsFrom` (primeira publicação), `winnersFrom` e `winnersTo`. O resumo do armazém é reaproveitado por publicação, CNPJ, esfera, dia de Brasília e opção de incluir parceiros. Os editais do órgão são lidos do Postgres a cada consulta.
    - CNPJ válido sem nenhum dado volta `200` com os dois blocos `null`;
  - `GET /api/tenders/cnpj/:cnpj/winners?page=&perPage=`: as licitações vencidas, da mais recente para a mais antiga (10 por página, no máximo 50; a tela pede 50 por vez, com rolagem infinita), com `noticeId` (o edital, quando ainda está no banco), `agencyName` (do edital, pois a fonte de resultados não traz o nome do órgão) e `link` para a compra;
  - `60` pedidos por minuto por usuário (`429`); armazém sem cópia pronta, `503` `CONTRACT_STORE_UPDATING`; consulta longa demais, `504`;
  - as listas de contratos e de editais da página usam as rotas que já existem (`GET /contracts` e `GET /notices`).
- **Nomes:** o nome de pessoa jurídica sai como está no cadastro público do CNPJ (MEI traz o CPF no nome, "NOME 12345678901"); o documento de pessoa física segue mascarado, e não existe busca por CPF nem página de pessoa física.
- **Tela** `/cnpj/:cnpj` (`apps/tenders/web/src/screens/CnpjScreen.tsx`): cabeçalho com o nome, o CNPJ e a nota de cobertura (sem citar a fonte); abas "Como fornecedor" e "Como órgão" (`aba=fornecedor|orgao`, a que tem dado primeiro); indicadores, licitações vencidas por ano, ranking de parceiros (com link para o CNPJ de cada um), os 10 contratos mais recentes e "Ver todos" (a tela Contratos a vencer já filtrada, com os encerrados), os editais abertos do órgão e as licitações vencidas, com rolagem infinita.
- **Entradas:** as três caixas de busca (barra superior, Editais e Contratos a vencer) abrem a página quando o texto é um CNPJ válido, com ou sem pontuação; os nomes de órgão e fornecedor viram link quando o CNPJ é válido (cards, tabelas, detalhes, vencedores e rankings); as etiquetas dos filtros "Órgão (CNPJ)" e "Fornecedor (CNPJ)" têm o atalho "Abrir a página do CNPJ".

## Concorrentes monitorados

Item 4 de Licitações (plano `.plans/licitacoes-4-concorrentes-monitorados.md`, migration `0005_competitors.sql`): cada pessoa guarda os fornecedores (CNPJ) que acompanha, vê os números e os contratos recentes de cada um e recebe no sino um aviso quando sai contrato novo deles.

- **Dados** (`licitacoes.concorrente_monitorado`, `db/schema.ts`):
  - chave primária (conta, pessoa, CNPJ); `apelido` (até 80 caracteres), `notificar` e `aviso_desde` (o instante em que o aviso passou a valer: na criação e quando o aviso é religado);
  - **pessoal**, como as buscas salvas e os favoritos: toda leitura e escrita filtra a conta e a pessoa da sessão (nunca do pedido), e cada pessoa tem até **30**;
  - o CNPJ só tem 14 dígitos (CHECK da tabela, porque ele vira literal nas consultas do armazém); os dígitos verificadores são conferidos na rota (`isValidCnpj`, com ou sem máscara). Qualquer CNPJ válido pode ser acompanhado, mesmo sem contrato hoje; pessoa física (CPF mascarado) não;
  - o nome do concorrente **não é gravado**: vem do contrato mais recente no armazém, e o apelido, se houver, tem prioridade.
- **API** (`routes/competitors.ts`, `services/competitors.ts`, atrás da trava do módulo):
  - `GET /competitors` → `{ items: [{ cnpj, nickname, notify, createdAt }], limit }`: só o Postgres, nunca espera o armazém;
  - `GET /competitors/summary` → `{ items: [{ cnpj, name, total, active, last30Days, lastPublishedAt }] }`, um item por concorrente na ordem da lista (zerado e sem nome quando não tem contrato): lê o armazém; sem cópia pronta, 503 `CONTRACT_STORE_UPDATING`; consulta longa demais, 504; 60 por minuto por pessoa, como a página do CNPJ; sem concorrente, responde vazio sem consultar o armazém;
  - `POST /competitors { cnpj, nickname? }` → 201 criado, ou 200 se a pessoa já acompanhava (nada muda: nem apelido, nem aviso); o 31º dá 400;
  - `PATCH /competitors/:cnpj { nickname?, notify? }` (ao menos um; apelido vazio ou `null` limpa; 404 se não é da pessoa). **Religar o aviso** (de desligado para ligado) recomeça o `aviso_desde`, então o que foi publicado enquanto esteve desligado não gera aviso retroativo; desligar não mexe;
  - `DELETE /competitors/:cnpj`: idempotente.
- **Armazém** (`contractStore/competitorQueries.ts`): os indicadores são lidos em lote. Sem esfera explícita, a consulta usa o conjunto `fornecedor`, ordenado por CNPJ. Com esfera, usa `contratos`. O resumo pode ser reaproveitado na mesma publicação, conta, pessoa, esfera, dia de Brasília e conjunto de CNPJs acompanhados.
- **Aviso** (`collector/contractNotifications.ts`, `notifyCompetitorContracts`, chamado por `runContractReminders`, a etapa `tenders-contract-reminders`, sem etapa nova; o resultado vai para `details.competitors` da execução `CONTRATOS_AVISOS`: monitorados, CNPJs, contratos achados e avisos criados):
  - `CONTRATO_NOVO_CONCORRENTE`, um aviso por contrato e por pessoa que acompanha o fornecedor com o aviso ligado, de conta com acesso valendo (`fn_conta_com_acesso`);
  - vale para contratos publicados nos **últimos 7 dias** e **no dia do `aviso_desde` (em Brasília) ou depois**: nada retroativo ao adicionar ou religar. Contrato publicado há mais de 7 dias e só coletado agora não avisa;
  - os CNPJs distintos de todas as contas vão ao armazém em lotes de 500; o índice único (conta, pessoa, tipo, contrato, referência) com `ON CONFLICT DO NOTHING` impede repetir numa segunda execução. A referência é o dia da publicação (AAAA-MM-DD);
  - título `Novo contrato de <apelido, ou nome no contrato, ou CNPJ formatado>`, mensagem com o trecho do objeto (200 caracteres) e link `/contratos/<chave codificada>` (a chave federal também vale);
  - **a `0005` tem de estar aplicada antes** de a API e o coletor novos rodarem: sem a tabela e sem o tipo no CHECK, a etapa falharia depois de gravar os avisos de vencimento.
- **Tela** (`/concorrentes`, item de menu depois de Contratos a vencer, e o botão "Acompanhar concorrente" no cabeçalho da página do CNPJ): ver a seção [Telas](#telas-fase-4).

## Documentação › Cofre

Item 5 de Licitações (plano `.plans/licitacoes-5-cofre-de-documentos.md`, migration `0006_vault.sql`): os documentos de habilitação da empresa (certidões, contrato social, atestados...), as pessoas ligadas a ela (sócios, representantes, procuradores e responsáveis técnicos) com os documentos pessoais delas, cada documento com emissão, validade e o arquivo, a situação (válido, vencendo, vencido) e o aviso de vencimento no sino. O navegador faz a leitura assistida dos arquivos, com revisão antes do envio.

- **Quem acessa** (a regra de privacidade do item):
  - **documentos da empresa:** todos com acesso ao módulo (titular e dependentes com acesso) veem e abrem; só o **titular** guarda, troca, assina, apaga e cadastra exercícios (task F);
  - **documentos de pessoa** (RG ou CNH, procuração): todos com acesso veem e abrem; o titular altera os de qualquer pessoa da conta e o dependente só os da **própria ficha** (a pessoa com `usuario_id` dele). Fora disso, criar, trocar, registrar assinatura e apagar dão **403** (`assertDocumentWriteAllowed` em `services/vaultDocuments.ts`), inclusive a emissão do editor para o acervo e apagar a ficha de outra pessoa (que apagaria os documentos dela). O app esconde essas ações para o dependente (`hooks/useDocumentWriteAccess.ts`);
  - **pessoas** (fichas): membros autorizados da empresa cadastram e editam as fichas da conta. `GET /access` devolve `permissions.manageVaultPeople`. A gestão de credenciais de outros usuários exige o titular;
  - tudo filtra a conta da sessão (nunca a do pedido) e a pessoa do documento é da mesma conta, garantido também pela chave estrangeira composta `(pessoa_id, conta_id)`.
- **Dados** (`db/schema.ts`):
  - `licitacoes.pessoa`: nome (até 120), CPF (11 dígitos, **único na conta**, com os dígitos verificadores conferidos na API), `papeis` (um ou mais códigos de `PERSON_ROLES`: `SOCIO` e `SOCIO_ADMINISTRADOR`, que vêm da Receita, `REPRESENTANTE`, a única marcação da ficha, e `EQUIPE`, o valor interno de quem não tem papel; migration `0037`). Assinam propostas e declarações o sócio-administrador e o Representante (`SIGNER_ROLES`), cargo, e-mail e telefone opcionais; até **50** por conta;
  - `licitacoes.documento`: `tipo` (código do tipo da conta), `pessoa_id` (só no grupo Pessoais), `emitido_em` (obrigatória) e `valido_ate` (nula no documento que não vence, migration `0043`; emissão até o vencimento), `exercicio_ano` (só no grupo Contábeis), e do arquivo só a chave no R2, o nome, o tipo e o tamanho; até **300** por conta;
  - `notificacao.documento_id` (o aviso de vencimento, que se apaga com o documento) e o índice único `(conta, pessoa, tipo, documento, referência)`; apagar uma pessoa apaga os documentos dela e os avisos deles (cascata).
- **Tipos de documento** (`licitacoes.tipo_documento`, migrations `0031`, `0035`/`0036` e `0039`; `services/documentTypes.ts`; `GET /domains` devolve `documentTypes`): cada conta tem os seus, só com **nome, página e grupo** (task B, plano `.plans/documentos-B-tipos-e-validade.md`). Todo documento é um arquivo com emissão; o vencimento segue a regra abaixo.
  - **página:** `proposta`, `habilitacao`, `declaracoes` (só aqui se registra assinatura) ou `orcamento` (só no Comercial);
  - **grupo** (só na habilitação; nas outras páginas é `EMPRESA`): `EMPRESA`, `CERTIDOES`, `CONTABEIS` ou `PESSOAIS`. O grupo organiza a lista e, por exceção pedida pela task F, decide duas coisas: **Pessoais** é documento de uma pessoa (pede de quem é e só quem vê documentos pessoais o recebe) e **Contábeis** pede o exercício. Na tela Documentos, `CERTIDOES` aparece como **Certidões e regularidade** e os de `PESSOAIS` ficam em **Empresa**;
  - **vencimento** (`documentExpiryRule`, em `domains.ts`, usada pela API e pela tela): obrigatório em Certidões e regularidade e fora da habilitação; opcional no alvará, no registro no INPI, nos documentos de pessoa e nos tipos de Empresa criados pela conta; não existe nos demais padrões de Empresa e nos Contábeis (a API grava nulo mesmo que venha uma data);
  - **tipos padrão do sistema** (`SYSTEM_DOCUMENT_TYPES`, `sistema = true`): **33**, sendo 25 de habilitação e 8 declarações, na ordem em que a tela os mostra (plano `.plans/documentos-tipos-padrao.md`), gravados em cada conta quando a lista de tipos é lida (a FK `documento (conta_id, tipo)` continua valendo) e **sem edição nem arquivamento** (409). O nome é único na conta: o tipo dela com o nome de um padrão vira `<nome> — da conta`. Vínculo com a empresa e Certificação saíram da lista em 25/12/2026 (plano `.plans/ficha-so-documentos-principais.md`): a `0039` os deixa como tipos comuns arquivados em cada conta, que o titular pode reativar, e os arquivos já anexados seguem abrindo. **Aplicar a `0039` depois do deploy**: o código anterior regrava os 9 tipos padrão ao ver menos deles e desfaria a migration. O atestado (`ATESTADO_CAPACIDADE`) é um documento comum da empresa: o vínculo com contratos saiu na task F (migration `0038` apaga `documento_atestado_contrato` e `documento_atestado_contrato_publico`);
  - exemplos editáveis com que a conta começa: Proposta comercial e Orçamento.
- **Arquivo** (`services/documentUpload.ts`, `vaultFiles.ts`): PDF, JPG ou PNG de até **10 MB**, um por documento, no corpo JSON como data URL `{ name, data }` (como a foto de perfil; o limite do corpo do servidor é 50 MB). O tipo vale pelo **conteúdo** (assinatura do arquivo) e precisa bater com o declarado; o nome é só um rótulo limpo (sem caminho nem caracteres reservados, com a extensão do conteúdo). Mora no R2 em `documentos/<conta>/<uuid>.<extensão>`, privado, com `Content-Disposition: inline` e o nome original codificado; **a chave nunca sai na API**: o app abre por `GET /vault/documents/:id/link`, um link assinado de **2 minutos**. Envio com limite de **30 a cada 10 minutos** por usuário (só o pedido com arquivo conta).
  - a ordem é a da foto de perfil: o objeto novo vai ao R2, depois a linha; se a linha falhar, o objeto novo é desfeito. Trocar o arquivo grava o novo, aponta a linha e só então apaga o antigo. Apagar o documento (ou a pessoa) apaga as linhas e só depois os objetos (chaves colhidas antes, como manda o AGENT.md); falha no R2 nessa hora fica só no log, com a chave (sem dado pessoal);
  - **sem R2 configurado** (variáveis `R2_*` ausentes), guardar, trocar e abrir arquivo dão **503** e o resto segue; `GET /vault/documents` devolve `storageAvailable: false` e a tela avisa. O token do R2 da API precisa ter **escrita**, como na foto de perfil.
- **Situação** (`services/documentStatus.ts`, pura, com a data de referência como parâmetro): vence em mais de 5 dias, **válido**; de 0 a 5 dias, **vencendo** (o **próprio dia do vencimento ainda vale**); antes da data de referência, **vencido**; sem vencimento, sempre **válido** (`daysToExpire` nulo). A API calcula contra o dia de hoje em Brasília e devolve `status` e `daysToExpire`; a tela mostra o contador ("vence em N dias", "vencido há N dias") e, nas linhas sem arquivo, "Sem arquivo". Declarações mostram "Assinatura registrada" ou "Pendente".
- **Vigente e histórico:** documentos do mesmo tipo convivem: anexar outro não tira o anterior da lista (a conta apaga quando quiser). Vigente é o documento sem `substituido_em`: a via antiga só existe quando se troca o arquivo de um documento já usado em proposta, preparação ou editor, ou quando uma declaração é emitida de novo, e fica no histórico do documento. A ordem de recência (`services/documentRecency.ts`: emissão mais nova; no empate, o último enviado) escolhe a via sugerida na proposta.
- **API** (`routes/vault.ts`, atrás da trava do módulo; corpo e respostas em inglês, textos em português):
  - `GET /vault/documents` → `{ items, limit: 300, storageAvailable }`, cada item com `id`, `type`, `personId`, `issuedOn`, `validUntil` (nulo no que não vence), `fileName`, `fileType`, `fileSize`, `status`, `daysToExpire`, `current`, `createdAt` e `updatedAt`. A lista inclui os arquivos da empresa e das pessoas cadastradas na conta;
  - `POST /vault/documents { type, personId?, issuedOn, validUntil?, accountingYear?, file: { name, data } }` → 201 `{ document }`. Emissão obrigatória; vencimento pela regra do tipo (onde é obrigatório, a tela sugere emissão + 60 dias quando ele não foi lido); emissão não depois do vencimento; tipo fora de Pessoais não aceita pessoa; Pessoais exige uma pessoa da conta (404 se for de outra); exercício só em Contábeis;
  - `PATCH /vault/documents/:id { issuedOn?, validUntil?, accountingYear?, file? }`: o tipo e a pessoa não mudam; campo ausente mantém; a emissão não pode ficar vazia, nem o vencimento onde é obrigatório;
  - `DELETE /vault/documents/:id`; `GET /vault/documents/:id/link` → `{ url, expiresInSeconds, fileName }`;
  - `GET /vault/people` traz `{ items, limit: 50 }` com `documentCount` de cada pessoa. `POST /vault/people`, `PATCH /vault/people/:id` e `DELETE /vault/people/:id` operam nos registros da conta (o `DELETE`, para o dependente, só na própria ficha). CPF repetido na conta dá 400. Falhas inesperadas registram apenas o código do Postgres e o nome da restrição.
- **Documentos obrigatórios** (task F, parte F2; `services/requiredDocuments.ts`, sem tabela; as regras puras ficam em `domains.ts`):
  - empresa, com o titular: Cartão CNPJ, Contrato social e pelo menos um Balanço, de qualquer exercício (alterações contratuais e atestados são opcionais);
  - cada ficha: Documento pessoal e, se for Representante sem ser sócio-administrador, a Procuração. A ficha com login (`usuario_id`) é do próprio usuário; a sem login, do titular;
  - quem entrou sem ficha precisa cadastrá-la; o titular sócio cuja ficha do quadro tem o CPF do login não precisa;
  - cumprido = documento vigente (não substituído) do tipo, da pessoa certa (ou da empresa), vencendo hoje ou depois (dia de Brasília) ou sem vencimento; vencendo em até 5 dias ainda vale;
  - `GET /vault/required-documents` → `{ items: [{ type, personId, personName, status: 'OK' | 'MISSING' | 'EXPIRED', validUntil, needsPerson? }], pending }`; `GET /access` devolve `documentsPending`. Com pendência, o app abre normalmente com uma faixa no topo de todas as telas ("Anexar agora"). A lista (`PendingDocumentsPanel`) fica em `/documentos-pendentes`, no menu do usuário ("Documentos obrigatórios") e no perfil da empresa para o titular. Também aparece no lugar das telas que esperam os documentos: Documentos, Clientes, Produtos, Orçamentos, Modelos de documentos, Timbrados, Regras de precificação e Integrações de IA (`utils/documentGate.ts`). A ficha nova do dependente só salva com os obrigatórios anexados (enviados logo depois de criar a ficha).
- **Aviso** (`collector/documentNotifications.ts`, `notifyExpiringDocuments`, chamado por `runDeadlineReminders`, a etapa `tenders-deadline-reminders`, sem etapa nova; o resultado vai para `details.documents` da execução `LEMBRETES`: documentos que vencem e avisos criados):
  - um **único aviso** `DOCUMENTO_VENCE_5D` por documento vigente, quando faltam de 0 a 5 dias para o vencimento, para cada destinatário autorizado. Documentos vencidos e vias substituídas não geram aviso;
  - a referência é a data de vencimento: o índice único com `ON CONFLICT DO NOTHING` impede duplicatas, e um vencimento novo avisa de novo.
  - destinatários: o titular e os dependentes ativos com acesso, para documento da empresa; só o titular, para documento de pessoa (grupo Pessoais); só contas com acesso valendo (`fn_conta_com_acesso`);
  - título `<tipo> [de <pessoa>] vence em DD/MM/AAAA`, mensagem com o nome do arquivo e link para a aba do documento (`/documentos?aba=habilitacao`, por exemplo).
- **Permissões do coletor e a view `licitacoes.usuario_com_acesso`:** a rotina diária roda com o usuário restrito `licitacoes_coletor`, que **não lê a identidade** em `public` (ver [Usuário de banco restrito](#usuário-de-banco-restrito)). Para saber a quem avisar, a `0006` cria a view `licitacoes.usuario_com_acesso`, que só expõe `(conta_id, usuario_id, papel)` de quem pode usar o módulo agora (o titular ativo da conta ativa e os dependentes ativos com vínculo ativo e linha em `acesso_membro`); a view roda com os direitos de quem a criou, então o coletor lê só essas três colunas. A migration também concede ao papel (se ele existir) o `SELECT` nas tabelas novas e na view, **e em `concorrente_monitorado`, da `0005`, que ficou sem o GRANT**: sem ele, a etapa de avisos de contratos falharia no banco de produção depois de o coletor receber o código novo (provado numa instância descartável com o papel simulado: "permissão negada para tabela concorrente_monitorado").
- **Publicação:** a `0006` tem de estar aplicada no banco **antes** de a API e o coletor novos rodarem (a listagem de notificações lê a coluna nova e as rotas e a etapa de lembretes leem as tabelas). O aviso só sai quando a máquina da coleta rodar a rotina diária com o código novo.
- **Publicação da task B (tipos, validade obrigatória e aviso único):** `0035` (aditiva: grupo, tipos padrão, datas faltantes, `DOCUMENTO_VENCE_5D`) **antes** do deploy; depois o deploy da API na Render e a **publicação do coletor novo no PC**; só então a `0036` (destrutiva: apaga os atributos antigos dos tipos, `revisar_em` e os avisos 30D/7D, e torna as datas obrigatórias). A `0036` antes do coletor novo quebra a etapa de avisos no PC; antes do deploy, quebra a API.
- **Publicação dos 33 tipos padrão e do fim da descrição:** deploy da API na Render, **publicação do coletor novo no PC** e, logo depois, a `0043` (destrutiva: apaga `documento.descricao`; `valido_ate` passa a aceitar nulo). Os tipos entram sozinhos em cada conta. A `0043` antes do deploy quebra a API; antes do coletor novo, só o aviso de vencimento de documento falha no PC. Entre o deploy e a `0043`, salvar documento sem vencimento falha.
- **LGPD:** o cofre guarda CPF e documentos de sócios e procuradores. A Política de Privacidade e os Termos de Uso (versão de novembro de 2026, item 9 do ESCOPO) cobrem isso: a FINGERENCE é operadora desses dados e o Usuário, o controlador. O texto fica em `apps/site/src/screens/public/legalContent.ts`, com a lista dos comportamentos do produto que ele afirma: se um deles mudar, o texto muda junto.
- **Exigências do edital e ZIP** (plano `.plans/documentos-de-para-edital.md`, sem migration; `/proposal-ai` lê o edital e `/preparations` compara com o cofre e monta o ZIP): regras, limites e rotas em [Preparação de licitações](../PREPARACAO.md#análise-e-revisão).
- **Tela**. Consulte [Preparação de licitações](../PREPARACAO.md) para a localização de cada operação.

## Contratos a vencer (dados)

Contratos a vencer: os contratos do PNCP, com o vencimento atual pelos aditivos, para a área "Contratos a vencer" (Parte B). A API do PNCP só filtra contratos por data de publicação, data de atualização e órgão. Por isso eles ficam numa base própria, com uma carga inicial e uma coleta diária. Desde a adoção do armazém Parquet, essa base é o [armazém no R2](#armazém-de-contratos-no-r2), e não mais a tabela `licitacoes.contrato` (migrations 0085 a 0087, removida pela 0087b).

**O que entra** (`collector/contractMapping.ts`; origem histórica: migration 0087):
- todos os tipos (contrato, empenho, carta contrato, termo de adesão, "Outros"...), de qualquer duração, vigentes e encerrados, com o tipo gravado (`tipo_contrato_id` e `tipo_contrato_nome`). Antes, só o "Contrato (termo inicial)" com 180 dias ou mais e ainda vigente;
- **sem vencimento**, contados nos detalhes da execução, sem erro: sem data de fim (`withoutEndDate`) e vigência de mais de 35 anos (`implausibleTerm`: digitação como 2227, ou água e energia com 2100 e 3024). Entram com `vigencia_fim_original` e `vencimento` nulos; um aditivo de prazo ou uma rescisão dá o vencimento depois;
- registro fora do formato (CNPJ, datas, fim antes do início) conta erro, como nos editais;
- fornecedor pessoa física: o CPF fica só mascarado (`***.456.789-**`).
- **Medido em 15/10/2026** (PNCP, um dia): 8.959 publicados (3.524 termos iniciais, 3.059 empenhos, 2.337 "Outros") e 11.658 atualizados. Com sinal de alteração, 2.752 (2.382 do termo inicial): cerca de 16% mais consultas de termos que antes. Pela conta (o piloto levou de 25 a 30 min com ~1.900 consultas), a coleta diária deve ficar abaixo da meta de 1 h, e por isso os termos continuam consultados para todos os tipos.

**Vencimento pelos termos:**
- **Sinal de alteração:** a atualização global mais de 24 h depois da publicação. Só com o sinal os termos são consultados (`GET /v1/orgaos/{cnpj}/contratos/{ano}/{sequencial}/termos`, na API principal). Eles só voltam a ser consultados quando a data de atualização global muda (`aditivos_referencia`).
- **Regra:** vale o termo mais recente (pela assinatura e depois pelo sequencial) que muda a vigência:
  - aditivo com `qualificacaoVigencia`: vale a `dataVigenciaFim`;
  - rescisão ("Termo de Rescisão"): vale a `dataVigenciaFim` ou, sem ela, a assinatura;
  - apostilamento não conta.
- **Aditivo de prazo sem a data nova:** mantém o vencimento anterior e é contado em `termsWithoutEndDate`. Data de fim fora do formato conta erro.
- **`aditivos`:** NULL = termos não conferidos; `[]` = conferidos, sem termo.
- **Link do contrato no PNCP:** `https://pncp.gov.br/app/contratos/{cnpj}/{ano}/{sequencial}`.

**Carga inicial** (`contracts-backfill`):
- **Ordem:** um dia de publicação por vez, do mais recente (ontem, na primeira execução) até `TENDERS_CONTRACTS_BACKFILL_FROM`.
- **Publicação:** os contratos lidos ficam nas mudanças da execução, e o armazém é publicado a cada 10 dias concluídos (`BACKFILL_PUBLISH_EVERY_DAYS`) e no fim do bloco. O dia só é marcado em `contrato_carga_dia` **depois** da publicação: um processo derrubado perde no máximo esses dias, que ficam pendentes. O dia com falha do PNCP também fica para a próxima execução. `detalhes.publications` lista as publicações da execução.
- **Paradas:** antes de cada dia, a carga confere o tempo do bloco. Para no primeiro limite, com o motivo em `detalhes.backfill.stoppedBy`:
  - `time`: tempo do bloco;
  - `pncp`: 3 dias seguidos com falha do PNCP.
- **Ligar na produção:** a carga roda com o R2 configurado (as 5 variáveis, com a pasta `producao`) e com dia pendente. Sem o R2, a etapa sai com "carga não iniciada: R2 não configurado". Sem dia pendente, sai com "carga concluída". Não há mais limite de tamanho do banco: os contratos não estão nele.
- **Andamento:** em Configurações › Coleta (bloco Contratos) ou no comando `status`.

**Coleta diária:**
- **Coleta** (janelas de publicação e atualização): os contratos publicados e os atualizados, cada consulta na sua janela:
  - **início:** o último dia que aquela consulta leu sem falha do PNCP, que é o fim gravado em `detalhes.queries` da última `CONTRATOS_DIARIA` em que ela terminou. Sem nenhuma, ou se for depois de ontem, ontem. Num dia normal, de ontem a hoje;
  - **fim:** hoje, ou no máximo 7 dias depois do início (`DAILY_MAX_WINDOW_DAYS`). Uma parada longa é recuperada em etapas, sem dia perdido, e Configurações › Coleta mostra "Recuperando dias sem coleta";
  - erro de registro ou de termos não segura o início. Reler um dia já lido não duplica nada;
  - a coleta publica o armazém no fim da execução, e só então as consultas valem como lidas: se a publicação falhar (R2 fora do ar), as consultas ficam como não concluídas nos detalhes e a próxima execução lê as mesmas janelas. Sem mudança nenhuma, nada é publicado;
  - quem favoritou um contrato que mudou de vencimento recebe `CONTRATO_ALTERADO` também só depois da publicação.
- **Reconsulta dos termos:** depois das consultas, até 200 contratos (`TERMS_RETRY_LIMIT`) com sinal de alteração e termos não conferidos para a atualização global atual, que sobram quando o PNCP falhou antes, na coleta ou na carga. Vão da atualização mais antiga para a mais nova, sem os que falharam na própria execução, e a reconsulta para depois de 3 falhas seguidas. A lista sai de uma consulta do DuckDB sobre a cópia de trabalho (as mudanças da execução valem mais que os arquivos), e a conferência é gravada nas mudanças, para a publicação levar ao armazém. O resumo fica em `detalhes.termsRetry`.
- **Sem limpeza:** os encerrados ficam na base. Antes dessa mudança, a limpeza apagava todo dia os vencidos, menos os favoritados.

**Medido no piloto** (13 e 14/10/2026, no Postgres, ainda só com o termo inicial; números completos no plano):
- **Ritmo:** nenhum 429 com termos a 4 s, 1 s e 0,5 s (mais de 10 mil consultas a 0,5 s). A consulta de contratos, a 4 s entre páginas de 500, levou de 1 a 3 s por página.
- **Espaço** (no Postgres, antes do armazém): 1.797 bytes por contrato com os índices (tabela 1.203, TOAST 51 e índices 543). No R2, 5 milhões de contratos ocupam cerca de 1 GB.
- **Setembro/2026:** 175.638 registros e 43.386 contratos (24,7%), ~2,6 min por dia útil.
- **Carga completa** (5 milhões de registros, de 2021 a 10/2026): 68 a 78 h, ~585 mil contratos e ~1 GB. Com blocos de 8 h, ~10 dias. Em um ano, ~1,1 GB.
- **Coleta diária:** ~1.900 consultas de termos e ~43 páginas, de 25 a 30 min.
- **Busca no Postgres local** (59,5 mil contratos): de 0,05 a 4,7 ms.

**Conferir** depois da carga: o manifesto do armazém (`contratos/manifesto.json`) tem os totais da versão em uso (contratos, vigentes e sem vencimento), e Configurações › Coleta mostra os mesmos números (a data é a da publicação que contou os vigentes). O comando `status` mostra a versão em uso do armazém (`contractStore`) e os dias carregados da carga.

## Contratos a vencer: busca, favoritos e avisos

Parte B do plano dos contratos a vencer (migration `0086_licitacoes_contratos_favoritos_buscas.sql`), refeita na Parte R2 do plano dos contratos no R2 (migration `0087b_licitacoes_contratos_no_r2.sql`): os contratos vêm do armazém, e o Postgres guarda só o que é de cada pessoa.

**O identificador é o número de controle do PNCP** (a "chave", `03353358000196-2-000216/2026`), no lugar do id numérico. Nas URLs a barra vai codificada (`%2F`). Os campos `pncpControlNumber` da lista e do detalhe são a chave.

**Busca** (`services/contractSearch.ts`, consultas em `contractStore/queries.ts`):
- mostra só os contratos vigentes (conjunto `vigentes`: vencimento de hoje em diante, em Brasília; sem vencimento, fica de fora). Com "Só favoritos", aparecem também os favoritos vencidos: as chaves da pessoa vão para a consulta do conjunto `contratos`;
- **"Incluir encerrados"** (`includeClosed`): todos, inclusive os vencidos e os sem vencimento (conjunto `contratos`). A ordem padrão passa a ser a publicação mais recente. É a busca mais lenta (a palavra em todos os contratos, de 3 a 12 s);
- **tipo de contrato** (`contractType`, repetível): os ids da lista `CONTRACT_TYPES` (`domains.ts`, a mesma do PNCP), com nomes curtos para a tela. O tipo e os encerrados são só da tela: a busca salva e os avisos continuam com os vigentes;
- **esfera** (`sphere`, repetível: `F`, `E`, `M` ou `D`, a lista `GOVERNMENT_SPHERES`): também só da tela, no mesmo modelo do tipo. Vale em todos os conjuntos (a coluna `esfera` existe em `vigentes`, `contratos` e `fornecedor`) e compara sem diferenciar maiúsculas nem espaços; contrato sem esfera não entra quando há esfera escolhida;
- palavras como na busca de editais, no objeto e na informação complementar. As frases de cada termo (com singular e plural) vêm do Postgres (`licitacoes.fn_frases_termo`, migration 0087a), e os radicais já estão nos arquivos;
- **número** (grupos de dígitos, como na 0079): número do contrato + ano, processo + ano, controle PNCP do contrato ou controle da compra; todos os grupos no mesmo campo;
- critérios em comum com a busca salva e os avisos (`contractStore/criteria.ts`): termos, exclusões, UF, município, órgão, categoria, fornecedor (CNPJ) e faixa de valor global, com "incluir sem valor";
- ordem padrão: o vencimento mais próximo (os sem vencimento por último). A relevância só vale com palavras e é simplificada (quantos termos batem e a posição do primeiro);
- **trecho destacado:** o `ts_headline` do Postgres, só para as linhas da página (o armazém não o tem);
- **favorito de cada linha:** uma consulta ao Postgres com as chaves da página.

**Favoritos** (`favorito_contrato`, chave primária conta + pessoa + chave): de cada pessoa na conta e idempotentes. Favoritar confere que o contrato está no armazém (404 se não está); tirar o favorito não consulta o armazém e vale mesmo com os contratos atualizando.

**Buscas salvas** (`busca_salva_contrato`): os mesmos critérios da tela, menos número, ano e "Só favoritos", com até 50 por pessoa e conta, contadas à parte das de editais.
- **Total "vigentes agora":** `activeCount` e a data `countedAt` (colunas `total_vigentes` e `total_em`). É contado no armazém ao salvar ou alterar e pela rotina diária (etapa dos avisos, todas as buscas das contas com acesso, as pausadas também). Listar não consulta o armazém. Com o armazém atualizando ao salvar, a busca é salva sem total (`null`), e a rotina conta depois;
- **prévia** (`POST /contract-searches/preview`): conta e lista os 5 primeiros no armazém.

**Avisos** (`contract-reminders`, etapa diária, e a gravação dos contratos), em `collector/contractNotifications.ts`:
- só para contas com acesso (`fn_conta_com_acesso`), sem repetir: o índice único de `notificacao` (conta, pessoa, tipo, chave, referência) usa como referência o vencimento (AAAA-MM-DD). Um vencimento novo gera os avisos de novo;
- os destinatários e os critérios vêm do Postgres; quem diz quais vigentes vencem na janela é o armazém, e o coletor cruza os dois;
- **buscas salvas** ativas com Notificar: `CONTRATO_VENCE_90D` para vencimento entre hoje + 84 e + 90 dias, e `CONTRATO_VENCE_30D` entre hoje + 24 e + 30. Assim, ao criar a busca, não chegam avisos em massa dos contratos que já estavam na janela;
- **favoritos:** `CONTRATO_VENCE_90D` entre hoje + 31 e + 90, e `CONTRATO_VENCE_30D` de hoje até + 30, um aviso por janela. O favorito avisa primeiro: o mesmo contrato não recebe de novo pela busca salva;
- **`CONTRATO_ALTERADO`:** quando a coleta ou a reconsulta dos termos grava um vencimento diferente do anterior, quem favoritou recebe "Vencimento de contrato favorito mudou para dd/mm/aaaa", depois da publicação do armazém. Contrato que ficou sem vencimento não gera aviso;
- **`CONTRATO_NOVO_CONCORRENTE`:** contrato novo de um concorrente monitorado, na mesma etapa (`runContractReminders`); regras na seção [Concorrentes monitorados](#concorrentes-monitorados);
- link `/contratos/<chave codificada>` (a barra vira `%2F`). A 0087b trocou o id pela chave nos links dos avisos que já existiam. Como o contrato mora no armazém, o aviso não tem chave estrangeira.

## Singular e plural na busca (migrations 0075 e 0077)

A configuração `licitacoes.pt_unaccent` (escopo 7.1) tira os acentos **antes** de reduzir a palavra ao radical, e o radical do português depende do acento em alguns sufixos. Medido no banco local em 05/10/2026, sem ajuste:

- **Batiam (plural regular):** licença × licenças, sistema × sistemas, serviço × serviços, computador × computadores.
- **Não batiam:**
  - -ção × -ções: licitação (`licitaca`) × licitações (`licitaco`);
  - -ão × -ões/-ães: gestão × gestões, pão × pães;
  - -al × -ais, -el × -éis, -ol × -óis, -il × -is: material × materiais, papel × papéis, farol × faróis, barril × barris;
  - -m × -ns: item × itens, bem × bens;
  - palavra estrangeira: software × softwares.

**Como funciona:**
- `licitacoes.fn_tsquery_termos` monta cada termo também com a outra forma de cada palavra (`licitacoes.fn_variantes_palavra`). As frases alternativas entram com OU, cada uma pelo `phraseto_tsquery`, que mantém a ordem e as palavras de ligação.
- Só vira alternativa a forma de radical diferente do original. No máximo 16 frases por termo.
- Vale para termos e exclusões, na busca da tela, nas buscas salvas e nas notificações.
- Só a consulta muda: a coluna `busca_tsv` e o índice continuam iguais.
- Conferido com 49 pares de singular e plural de licitação.
- **Efeito colateral raro:** uma forma gerada pode coincidir com outra palavra e trazer um resultado a mais.

## API (`/api/tenders`)

Coleção completa em `tenders.http`. Montagem no `server.ts`:

- `POST /api/tenders/billing/webhook`, público: aviso do Mercado Pago (seção [Assinatura](#assinatura)). Fica antes das outras montagens.
- `/api/tenders/auth`, público: `POST /login`, `/register`, `/forgot-password`, `/verify-recovery-code`, `/reset-password`, `/google` e `/google/register`.
- `/api/tenders/admin`, com `authenticate` + `requireAdmin` próprios de Licitações:
  - `GET /accounts`: contas PJ ativas da plataforma, com o dono, a cortesia e a situação de cada uma no módulo. Ordem: com o módulo primeiro, depois o nome e o id;
  - `PUT /accounts/:accountId { courtesy }`: liga ou tira a cortesia. Ligada, a conta usa sem cobrança e sem limite de usuários; tirada, segue pela assinatura (sem teste nem período pago, fica vencida).
  - O `GET /api/tenders/access` devolve `permissions.manageEnabledAccounts` (admin da plataforma) para o app mostrar a tela.
- `/api/tenders`, com `authenticate` próprio. A cobrança (`/billing`) vem antes da trava do módulo, porque a assinatura pode estar vencida; o resto passa pela trava (`middleware/tenderAccess.ts`). A antiga rota `/activation` foi removida.
- Nenhuma das montagens usa `requireActivePlan`: o módulo não depende do plano do app de finanças.

**Conta da requisição** (sem troca de conta desde 26/12, plano `.plans/entrada-em-licitacoes.md`, entrega B):
- A conta é sempre a da pessoa, resolvida no servidor; `GET /access` não devolve mais a lista `accounts`.
- **Dependente** (membro ativo de uma conta): a conta do vínculo.
- **Titular:** a conta dele. Cada cadastro cria um login por CNPJ; se um dado antigo tiver mais de uma, vale a com acesso marcada como padrão (`eh_padrao`), senão a de menor id, e a vencida só se nenhuma outra tiver acesso.
- `accountId` na query string, opcional, só pode repetir essa conta: outro valor dá 404 e um valor fora de inteiro positivo, 400. A cobrança (`/billing`) continua recebendo o `accountId`, conferido contra o dono.
- **Recusas:**
  - conta sem o módulo, desligada, inativa ou de outra pessoa: 404, igual à rota inexistente;
  - dependente sem linha em `acesso_membro`: 403;
  - assinatura vencida: 402 `{ code: 'TENDERS_SUBSCRIPTION_EXPIRED', message, data: { role, account } }`. O app mostra a assinatura ao titular e o aviso ao dependente;
  - documento obrigatório faltando ou vencido (task F, `createRequireRequiredDocuments` em `middleware/tenderAccess.ts`): 403 `{ code: 'TENDERS_DOCUMENTS_PENDING', message, data: { pending } }` só na preparação e no Comercial (`requiresCompleteDocuments`: `/preparations`, `/proposal-drafts`, `/document-studio`, `/proposal-ai`, `/customers` e `/commercial`). A consulta (editais, contratos, concorrentes, CNPJ, buscas, avisos e painel), o cofre, o perfil, a empresa e a equipe ficam livres com pendência (revisão de 26/12, plano `.plans/entrada-em-licitacoes.md`). Quem está em dia é conferido de novo a cada minuto; quem tem pendência, a cada pedido.

**Convenções:**
- Envelope `{ success, data }`. Listas paginadas: `{ items, page, perPage, total, totalPages }`, com 20 por página e no máximo 100.
- Validação: 400 `{ success: false, message: 'Validation error', errors: [{ field, message }] }`.
- Datas em ISO 8601 com o fuso de Brasília (`2026-10-20T09:30:00-03:00`).

**Regras que completam o escopo:**
- **Busca da tela:**
  - `q` aceita até 500 caracteres: aspas = frase e `-palavra` = exclusão; o modo padrão é E. Termos com menos de 2 caracteres são ignorados.
  - Os critérios em comum com a busca salva passam pela mesma função do banco (`fn_edital_atende_criterios`), e "só abertos" usa `fn_edital_aberto`.
  - A resposta traz `parsedQuery`, para "Salvar esta busca".
  - **Número** (`number`, até 60 caracteres com ao menos um dígito) e **ano da compra** (`purchaseYear`, de 2000 a 2100), migration 0079:
    - o número vira grupos de dígitos, sem os zeros à esquerda: "PE 352/2026" vira 352 e 2026;
    - o edital entra se todos os grupos estiverem num mesmo campo: número da compra + ano, processo + ano ou controle PNCP;
    - a função `licitacoes.fn_grupos_digitos` e três índices GIN de expressão deixam a busca em 1 a 2 ms. A consulta (`services/noticeSearch.ts`) usa as mesmas expressões dos índices: mudar uma exige mudar a outra;
    - número e ano são filtros da tela: valem por cima de uma busca salva e não são gravados nela.
  - **Esfera** (`sphere`, repetível: `F`, `E`, `M` ou `D`, a lista `GOVERNMENT_SPHERES` de `domains.ts`, que o `GET /domains` devolve em `spheres`) e **situação** (`situation`, repetível: 1 Divulgada, 2 Revogada, 3 Anulada, 4 Suspensa, a lista `TENDER_SITUATIONS`):
    - são filtros da tela, como número e ano: valem por cima de uma busca salva, não são gravados nela e não passam pela `fn_edital_atende_criterios` (`services/noticeSearch.ts`). Não há migration;
    - a esfera é comparada sem diferenciar maiúsculas nem espaços (`upper(btrim(esfera))`), porque a coleta grava o que o PNCP manda;
    - "só abertos" já é situação Divulgada com prazo por vencer: na API, pedir uma situação diferente com "só abertos" ligado não traz nada. A tela desabilita a seção Situação enquanto "Só editais abertos" está ligado, limpa as situações escolhidas ao ligá-lo e descarta a `situacao` de um link que também esteja com "só abertos" ligado.
- **Busca salva:** tem `includeWithoutValue`. Com faixa de valor, o edital sem valor só entra com a opção ligada.
- **Acompanhamento:**
  - o histórico é gravado na mesma transação, só quando o status ou a observação mudam;
  - a remoção fica no histórico como `REMOVIDO`.
- **Favoritos** (tabela `licitacoes.favorito`, migration 0078):
  - `PUT /notices/:id/favorite` favorita e `DELETE /notices/:id/favorite` tira dos favoritos, para a pessoa logada na conta da requisição. As duas são idempotentes; edital inexistente dá 404;
  - a busca e o detalhe trazem `isFavorite`, e `favoritesOnly=true` na busca traz só os favoritos da pessoa;
  - o favorito é só da pessoa: ninguém vê o de outra, nem na mesma conta;
  - a limpeza da coleta não apaga edital favoritado.
- **Painel:**
  - "Novos hoje": coletados hoje que batem com alguma busca salva ativa do usuário;
  - "Encerrando em 7 dias": acompanhados da conta como ANALISAR ou PARTICIPAR.
- **Equipe e perfil** (`routes/team.ts` e `routes/profile.ts`). A conta vem da autorização do módulo. O titular administra os acessos da equipe.
  - `GET /team/directory` lista o titular e os dependentes ativos para abrir as fichas em Dependentes. A rota aceita os membros autorizados da própria empresa;
  - `GET /team`: os dependentes com `userId`, `name`, `lastName`, `email`, `document` (só os dígitos do CPF), `phone`, `sector`, `jobTitle` (códigos das listas padrão), `admissionDate` (AAAA-MM-DD), `hasAccess`, `grantedAt` e `photoUrl` (link assinado, nulo sem foto);
  - `POST /team { name, lastName?, email, password, document?, phone?, sector?, jobTitle?, admissionDate? }`: usuário novo, só de Licitações (nada é criado em Finanças), já com acesso ao módulo. CPF só de dependente (conta é sempre de empresa); o valor da assinatura acompanha (`warning` se o recorrente não pôde mudar);
  - `PUT /team/:userId { hasAccess }`: libera ou retira o acesso (muda o valor da próxima cobrança);
  - `PATCH /team/:userId`: edita o dependente. Campo ausente mantém; vazio ou `null` limpa sobrenome, CPF, telefone, setor, cargo e admissão; `newPassword` só quando informada. E-mail e CPF não podem ser de outro acesso (o próprio não conta). Não mexe no acesso nem no valor da assinatura;
  - `PUT /team/:userId/photo { image }` e `DELETE /team/:userId/photo`: troca e tira a foto. `image` é o data URL do recorte feito pelo app (`data:image/jpeg|png|webp;base64,...`); o tipo vale pelo conteúdo (assinatura do arquivo), até 1 MB. Grava o objeto novo, aponta a coluna e só então apaga o antigo;
  - `GET /profile`, `PATCH /profile { name?, lastName?, phone?, newPassword? }` e as ações de foto usam a identidade autenticada. O e-mail de login está no formulário Meus dados e usa `/profile/email` para solicitar e confirmar o novo endereço;
  - `GET /domains` também traz `spheres` (`F` Federal, `E` Estadual, `M` Municipal e `D` Distrital), a lista dos filtros de esfera de Editais e de Contratos;
  - `GET /domains` ganha `memberSectors` e `memberJobTitles`: as listas padrão (`domains.ts`: os mesmos 8 setores e 10 cargos com que as contas de Finanças começam), sem tela para editar. A API grava o código (`financeiro`, `gerente`), valida no código e não há CHECK no banco. Também traz `companySizes` (`MEI`, `ME`, `EPP`, `DEMAIS`) e `legalTypes` (`LTDA`, `SLU`, `EIRELI`, `SA`, `OUTROS`), as listas da seção Empresa.
- **Empresa** (`routes/company.ts`, `services/companyProfile.ts`). Titulares e dependentes autorizados consultam e editam o perfil e a logo da empresa. A consulta à Receita usa o CNPJ da conta resolvida pela API. Um `accountId` de outra empresa retorna 404.
  - `GET /company`: `{ company }` com `accountId`, `document` (os 14 dígitos), `legalName`, `tradeName`, `openingDate` (AAAA-MM-DD), `size` e `legalType` (códigos das listas), `legalNature` (`{ code, description }`), `registrationStatus` (`{ code, since }`, com `code` em `ATIVA`, `SUSPENSA`, `INAPTA`, `BAIXADA` ou `NULA`), `mainCnae` e `secondaryCnaes` (`{ code, description }`), `zipCode`, `street`, `number`, `complement`, `district`, `city`, `state`, `phone`, `email` e `lookedUpAt` (hora da última consulta, de Brasília; nulo se nunca consultou). Sem dado é `null`; CNAEs secundários sem dado é `[]`;
  - `PATCH /company`: campo ausente mantém; vazio ou `null` limpa tudo menos a razão social, que é obrigatória (até 150 caracteres). Edita razão social, nome fantasia, abertura, porte, tipo jurídico, endereço (CEP de 8 dígitos, UF da lista), telefone e e-mail; o CNPJ, a situação cadastral, a natureza jurídica e os CNAEs não se editam (o que vier para eles é ignorado) e corpo sem nada a alterar dá 400. Quando razão social ou fantasia mudam, o nome da conta (`contas.nome`, o que o app mostra) passa a ser o fantasia ou, sem ele, a razão social;
  - `POST /company/lookup`, sem corpo: consulta o CNPJ **gravado na conta** (nunca um recebido no pedido) e grava o resultado na hora, atualizando também o nome da conta. O que a fonte informa vale, mesmo sobre o que foi digitado (a tela pede confirmação antes se já há dados); o que a fonte não informa **nunca apaga** o que a conta tem, e uma lista vazia de CNAEs secundários é um fato ("sem secundário") que limpa a lista. Conta sem CNPJ: 400; fonte sem o CNPJ: 422; fonte fora do ar, no limite de uso ou com resposta inesperada: 503. Nesses erros nada é gravado;
  - porte e tipo jurídico são campos separados: `MEI` vem da opção pelo MEI na Receita (e some se foi excluído do MEI); `ME`, `EPP` e `DEMAIS` pelo código de porte. O tipo vem da natureza jurídica: 2062 `LTDA`, 2305 `EIRELI`, 2046 e 2054 `SA` e qualquer outra natureza `OUTROS`; a consulta não preenche `SLU`, que só se escolhe à mão.
- **Itens e arquivos:**
  - vêm da API principal do PNCP, com cache de 24 h em `cache_detalhe`;
  - na hora do pedido da tela: 10 s por tentativa, uma repetição curta e sem espera longa;
  - se o PNCP falhar, volta a cópia guardada com `stale: true`; sem cópia, 503;
  - compra que o PNCP ainda não tem (HTTP 404, ex.: publicada há minutos) volta vazia com `foundOnPncp: false` e não vai para o cache;
  - até 2 páginas de 500 itens; acima disso, `hasMore`.
- **Limite de taxa:**
  - prévia da busca salva: 60 por minuto por usuário, em memória;
  - consulta do CNPJ da empresa (`POST /company/lookup`): 5 a cada 10 minutos por usuário, em memória; as que falham também contam, ler e editar não;
  - é por usuário porque o servidor não configura `trust proxy`.
- **Contratos a vencer** (seção [Contratos a vencer: busca, favoritos e avisos](#contratos-a-vencer-busca-favoritos-e-avisos)):
  - `GET /contracts` (filtros `q`, `termsMode`, `state`, `municipalityCode`, `agencyCnpj`, `category`, `supplierCnpj`, `minValue`, `maxValue`, `includeWithoutValue`, `publishedFrom/To`, `expiryFrom/To`, `favoritesOnly`, `number`, `contractYear`, `sphere`, `savedSearchId`, `sort` e paginação), com `parsedQuery`;
  - `GET /contracts/:chave`: detalhe, aditivos, `originNoticeId` (edital de origem na base) ou `originPncpLink` (a compra no PNCP), `pncpLink` e `origin` (`NATIONAL`, a base nacional de contratações, ou `FEDERAL`, o sistema de contratos do governo federal). A chave é o número de controle do PNCP ou, nos contratos federais, `comprasgov-<unidade>-<tipo>-<número>`, com a barra codificada (`%2F`); chave fora do formato ou contrato fora do armazém dá 404. No contrato federal o `pncpLink` é `null` (o documento não tem página pública), o `amendments` é sempre `null` e a tela avisa que o vencimento pode estar sem o último aditivo (a lista de contratos também traz `pncpLink` nulo);
  - `PUT` e `DELETE /contracts/:chave/favorite`, idempotentes; o `PUT` de contrato fora do armazém dá 404;
  - **armazém sem cópia pronta:** todas as rotas que consultam contratos respondem **503** com `{ success: false, code: "CONTRACT_STORE_UPDATING", message }` (cerca de 1 minuto depois de um deploy ou reinício); consulta que passa de 20 s responde **504** com `CONTRACT_SEARCH_TIMEOUT`. Editais, favoritos (tirar), buscas salvas (listar, salvar, alterar) e o resto do módulo não param;
  - `GET /cnpj/:cnpj` e `GET /cnpj/:cnpj/winners`: a página do CNPJ (seção [Página do CNPJ](#página-do-cnpj));
  - `GET /collection/status`: "Contratos na base" e os vigentes vêm do manifesto do armazém (`contracts`, `activeContracts` e a data da contagem `countedOn`), ou `null` sem cópia pronta;
  - `/contract-searches`: as mesmas rotas de `/saved-searches` (listar, criar, alterar, `PATCH` de `active` e `notify`, excluir, duplicar e `POST /preview`, também com 60 por minuto por usuário).
- **Concorrentes monitorados** (seção [Concorrentes monitorados](#concorrentes-monitorados); só do usuário logado na conta):
  - `GET /competitors` e `POST /competitors { cnpj, nickname? }`; `PATCH` e `DELETE /competitors/:cnpj`;
  - `GET /competitors/summary`: os números do armazém (503 com o armazém atualizando, como as rotas de contratos).
- **Cofre de documentos** (seção [Documentação › Cofre](#documentação--cofre)). Fichas e documentos estão disponíveis para os membros autorizados da empresa.
  - `GET`, `POST`, `PATCH /:id` e `DELETE /:id` em `/vault/documents`, e `GET /vault/documents/:id/link` (link do arquivo, de 2 minutos);
  - `GET`, `POST`, `PATCH /:id` e `DELETE /:id` em `/vault/people`;
  - `GET /domains` traz também `documentTypes` e `personRoles`, e `GET /access`, `permissions.manageVaultPeople`;
  - envio de arquivo: 30 a cada 10 minutos por usuário; sem R2 configurado, 503.
- **Exportação CSV/XLSX:** fora do módulo (decisão do plano da Fase 2).

## Assinatura

Origem histórica: migration `0080_licitacoes_assinatura.sql`. Licitações é cobrado à parte do FINGERENCE, por conta.

**Dados** (colunas novas em `licitacoes.conta_habilitada`):
- `tipo_acesso`: `cortesia` (sem cobrança e sem limite de usuários) ou `assinatura`. As contas que já tinham o módulo antes da 0080 ficaram como cortesia;
- `teste_ate`, `pago_ate`, `recorrente_id` (assinatura no cartão), `usuarios_cobrados`, `ultimo_pagamento_id` e `atualizada_em`.

**Regra de acesso:** uma só, na função `licitacoes.fn_conta_com_acesso(conta_habilitada)`, usada pela trava da API e pelas notificações da coleta. A conta tem acesso se estiver ligada e for cortesia, tiver recorrente ativo ou estiver dentro do teste ou do período pago.

**Preço** (`services/billing.ts`, em centavos): R$ 4,99 por mês com 2 usuários (o titular conta) e R$ 2,99 por usuário a mais. A mudança de usuários vale a partir da próxima cobrança, sem proporcional; com recorrente, o valor no Mercado Pago é atualizado na hora (`services/recurringAmount.ts`) e, se falhar, a resposta traz um aviso.

**Como a conta entra:**
- cadastro pelo login do produto (`POST /api/tenders/auth/register`): exige CNPJ válido, razão social, e-mail e senha de ao menos 8 caracteres; cria usuário titular, conta `empresa` padrão e teste de 15 dias na mesma transação. Nome fantasia e data de abertura são opcionais. O cadastro não pede porte nem tipo jurídico (o antigo "enquadramento"): eles vêm da consulta do CNPJ no Perfil da empresa, e um `enquadramento` enviado por um site antigo é ignorado. Nenhuma conta ou pessoa de Finanças é copiada.
- preenchimento do cadastro (`POST /api/tenders/auth/company-lookup` com `{ documento }`): recebe um CNPJ válido de 14 dígitos e retorna `legalName`, `tradeName` e `openingDate` a partir da BrasilAPI, a mesma fonte cadastral do Perfil. Nome fantasia e data de abertura podem vir vazios (`null`). A operação é pública e somente de leitura dos dados cadastrais. O limite é de 60 pedidos por minuto por IP visto pela instância, com bloqueio de um minuto após o excedente. Quando a aplicação recebe todos os pedidos pelo mesmo IP de proxy, o limite é compartilhado. Em caso de falha ou de limite atingido, o cadastro aceita preenchimento manual.
- login (`POST /api/tenders/auth/login { email, senha }`): **só por e-mail** desde a entrega C de `.plans/entrada-em-licitacoes.md`. CPF ou CNPJ no campo dá 400 "Entre com o e-mail cadastrado."; e-mail sem conta, 401 "E-mail não cadastrado"; senha errada, 401 "Senha incorreta"; conta sem senha (criada pelo Google), 401 com o caminho do Google ou de "Esqueci a senha"; bloqueio e inatividade, 403, só depois da senha certa.
- Google (`POST /api/tenders/auth/google { code, redirect_uri }`): e-mail já cadastrado entra (o id do Google fica guardado uma vez); bloqueio e inatividade dão 403. E-mail sem conta recebe `{ signupRequired: true, signupToken, email, name }`, sem sessão: o passe é um JWT do `TENDERS_JWT_SECRET` com público próprio (`licitacoes-cadastro-google`), válido por 15 minutos, que não serve como sessão nem a sessão serve como passe.
- cadastro pelo Google (`POST /api/tenders/auth/google/register { signupToken, documento, razao_social, nome_fantasia?, data_abertura?, nome_responsavel? }`): o mesmo cadastro da empresa, com o e-mail e o id do Google tirados do passe e **sem senha** (`usuarios.senha` nula, migration `0040`); o nome do responsável, sem o campo, vem do Google. Passe vencido ou adulterado dá 401; e-mail já cadastrado, 400. Até 10 pedidos por 15 minutos por IP. A senha pode ser criada depois em Meus dados ("Criar senha", com `hasPassword: false` no `GET /profile`) ou em "Esqueci a senha". Trocar o e-mail exige ter senha, porque a troca desliga o Google.
- membros são criados pela equipe da própria conta, sempre com senha; bloqueio e inatividade são conferidos no banco a cada requisição.
- recuperação: código de 6 dígitos válido por 15 minutos, até 3 erros, na tabela `public.codigo_recuperacao`. O código só pode redefinir a senha uma vez.

**Sessões no navegador:** `createSession` em `packages/ui` usa `finance.*` e `tenders.*`. Cada 401 e logout limpa somente seu produto; as chaves antigas são ignoradas e todos entram novamente uma vez. Google volta a `/index.html` com `state=google-oauth:finance` ou `google-oauth:tenders`.

**Migrations e primeiro admin:**

```bash
npm --prefix apps/tenders/api run migrations:status -- --banco local --projeto tenders
npm --prefix apps/tenders/api run tenders:create-admin:dev -- --email admin@empresa.example --cnpj 11222333000181 --razao-social "Empresa exemplo"
```

O comando do admin mostra o destino e exige confirmação antes da senha, que é digitada sem eco e nunca passada por argumento. Fora do script `:dev`, exportar `TENDERS_DATABASE_URL` no terminal; não carrega o `.env` de produção por padrão. O admin nasce com conta PJ em cortesia.

A troca anterior está descrita no [roteiro da 3B](../../../docs/tenders-3b-cutover.md). Agora cada API tem seu runner: Licitações usa `apps/tenders/api/scripts/migrations.ts` e `migrations/`; Finanças usa `apps/finance/api/scripts/migrations.ts` e `drizzle/`. `--projeto` é opcional e aceita somente o projeto da própria API. O runner escolhe `DOTENV_CONFIG_PATH` quando explícito; senão, o `.env.dev` da raiz para o banco local ou o `.env` da raiz para produção, se existir. Sem arquivo, usa as variáveis do processo. `--banco` continua obrigatório e a URL é validada antes da conexão. Produção só grava com `--confirmo` e aprovação do usuário.

A **`0002_member_profile.sql`** (item 1A, `.plans/licitacoes-1a-configuracoes-e-usuarios.md`) acrescenta só colunas opcionais: `usuarios.foto_chave` e, em `conta_membros`, `setor`, `cargo` e `data_admissao`. É aditiva (o código anterior continua funcionando sem ela), mas o código novo lê as colunas, inclusive o login, que lê `usuarios` inteira: **aplicar a 0002 em cada banco antes de publicar a API que a usa**, com autorização explícita, pelo runner (`migrations:aplicar -- 0002 --banco local|producao --projeto tenders`, produção com `--confirmo`).

A **`0040_optional_password.sql`** (entrega C de `.plans/entrada-em-licitacoes.md`) deixa `public.usuarios.senha` aceitar NULL, para o cadastro pelo Google. Não destrutiva e sem mudar usuário existente. **Aplicar antes do deploy da entrega C**, com autorização explícita: o código anterior convive com a coluna nula porque nunca grava NULL.

A migration `0003_company_profile.sql` acrescenta campos de cadastro, endereço e contato em `contas`. Ela copia o `enquadramento` antigo para `porte` (MEI, ME, EPP) ou `tipo_juridico` (SLU, EIRELI, LTDA, SA). A API de Licitações usa os campos novos. A migration `0008_municipal_notice_sources.sql` cria a tabela de fontes de editais. A coluna antiga permanece no schema de instalações que seguiram as migrations versionadas. A retirada dessa coluna depende de uma verificação do ambiente e de uma migration própria. Finanças tem um campo de enquadramento no banco do próprio produto.

Não editar nem reaplicar a baseline ou as migrations históricas. O coletor mantém `TENDERS_COLLECTOR_DATABASE_URL`, com a identidade restrita e o progresso existentes. A migration `0096` e sua proteção histórica ficam apenas em Finanças; a conferência excepcional do banco próprio só é usada se essa migration histórica precisar ser aplicada em outro ambiente. Status normal e boot de Finanças não exigem conexão com Licitações. A montagem transitória foi removida; somente o POST exato do webhook legado permanece como compatibilidade HTTP.

**Cobrança** (`/billing`, só o titular e só em conta dele; em cortesia, os pagamentos dão 409):
- `GET /billing?accountId=`: situação (`cortesia`, `teste`, `paga`, `recorrente`, `vencida` ou `desligada`), usuários, valor do mês e preço;
- `GET /billing/history?accountId=`: o histórico de cobrança da conta (item 1B), `data: { events }`, do mais recente ao mais antigo, até 200. Cada evento traz `id`, `type`, `status`, `method`, `origin`, `amountCents`, `users` e `occurredAt` (ISO de Brasília): `PAGAMENTO` aprovado ou recusado (`method` `PIX`, `CARTAO` ou `RECORRENTE`, a cobrança mensal da assinatura), `ASSINATURA` ativada e `CANCELAMENTO` cancelada (`origin` `TITULAR`, `MERCADO_PAGO` ou `COBRANCA_RECUSADA`). Os identificadores do Mercado Pago e o código da recusa ficam no banco e não saem na API. Vale também em cortesia (lista vazia sem cobrança) e com a assinatura vencida, como o resto de `/billing`;
- `GET /billing/config`: a chave pública do Mercado Pago da plataforma (`public_key`, nula sem a variável `MP_PUBLIC_KEY`) para o formulário de cartão do app. Só com login, e é a rota que o app de Licitações usa em vez da de Finanças;
- `POST /billing/pix`, `/card`, `/checkout` e `/recurring`, com `{ accountId }`, nos mesmos moldes do FINGERENCE (`services/mercadoPagoCharges.ts`). A referência é `lic:<conta>`;
- pagamento avulso aprovado: mais 30 dias, contados do maior entre hoje, o fim do teste e o fim do período pago;
- `POST /billing/cancel`: para o recorrente. O acesso continua até o fim do teste ou do período já pago (no FINGERENCE é diferente). Vale também em cortesia, porque a cortesia não cancela o recorrente no Mercado Pago.

**Webhook** (`POST /api/tenders/billing/webhook`): busca o pagamento ou a assinatura no Mercado Pago pelo id e só trata a referência `lic:<conta>`. O mesmo pagamento não é aplicado duas vezes (`ultimo_pagamento_id` e a linha do histórico). Cobrança recusada ou recorrente cancelado/pausado limpam o `recorrente_id`.

**Histórico de cobrança** (item 1B, `.plans/licitacoes-1b-assinatura-e-historico.md`; tabela `licitacoes.cobranca_historico`, migration `0004`; `services/billingHistory.ts`): uma linha por evento, sem dado de cartão nem do pagador. O evento é gravado **na mesma transação** que muda a assinatura (`services/subscription.ts`): pagamento avulso ou recorrente aprovado (com o valor e os usuários cobrados; o índice único parcial por conta, pagamento e status faz um aviso repetido do Mercado Pago não gravar de novo nem estender o acesso), assinatura recorrente ativada e cancelada (só quando a assinatura da conta foi encerrada de fato: o aviso de uma assinatura já trocada não gera evento). A recusa (cartão na hora, ou `rejected` no webhook) é gravada à parte e uma falha nessa gravação é registrada e não derruba a resposta. Não aparecem: Pix gerado e não pago, cartão em análise (entra quando for aprovado), a assinatura antiga cancelada na troca de cartão, estorno e chargeback. Não há dado anterior à publicação. **Aplicar a `0004` em cada banco antes de publicar a API que a usa**: sem a tabela, o aviso do Mercado Pago não consegue aplicar o pagamento (migration aditiva, com autorização explícita, pelo mesmo comando da 0002 e da 0003).

## App do módulo (front, Fases 3 e 4)

O app tem workspace próprio em `apps/tenders/web` e build separado de site e Finanças. Quem usa só o app de Finanças não baixa esse código.

- **Entrada:** `tenders.html` e `apps/tenders/web/src/`, com rotas sob `/licitacoes/app` (`BrowserRouter` com `basename`).
- **Endereço:** o sistema abre só em `/licitacoes/app`. O `/licitacoes/` é a página de Licitações no site.
- **Login:** o formulário do site usa `/api/tenders/auth/*`: entrada só por e-mail (o modo Finanças da mesma tela continua com CPF, CNPJ ou e-mail), cadastro somente com CNPJ e teste de 15 dias, também pelo Google (o retorno do Google sem conta abre o cadastro sem e-mail nem senha). A sessão `tenders.*` e o `state=google-oauth:tenders` levam a `/licitacoes/app`; não há ativação por conta de Finanças nem envio de `modulo`.
- **Entrada no módulo**, conforme `GET /api/tenders/access`:
  - sem sessão: login;
  - 404: erro de acesso, sem oferta de ativação;
  - 402: o titular vê a assinatura da conta vencida e paga ali mesmo; o dependente, "peça ao titular para renovar", com "Conferir de novo";
  - 403: "peça ao titular", com "Conferir de novo". Nas duas telas, voltar para a aba também confere o acesso: quando o titular libera ou renova, o dependente entra sem sair;
  - acesso liberado com `documentsPending` acima de zero: o app abre com a faixa de pendências, e as telas de preparação e do Comercial mostram a lista no lugar. Um 403 `TENDERS_DOCUMENTS_PENDING` no meio do uso confere o acesso de novo;
  - outro erro: "tentar de novo".
- **Servidor local:** `npm run dev` usa a configuração combinada do Vite para as entradas dos dois produtos. `npm run preview:main` e `npm run preview:tenders` servem seus builds próprios; a configuração compartilhada preserva `/licitacoes/app` e suas rotas no alvo que contém Licitações.

**Hospedagem em produção:** o site principal encaminha `/licitacoes/app` e `/licitacoes/app/*` ao Static Site próprio de Licitações. Nele, as rotas abrem `/licitacoes/app/tenders.html`; o build principal mantém a página pública `/licitacoes/`. As origens, diretórios e regras estão na [matriz de publicação](#publicação-registrada-na-render).

**Caminhos até o módulo**, separados do sistema de Finanças:
- **Site:** a página `/licitacoes/` tem "Teste grátis por 15 dias" (abre o cadastro com `context="tenders"`) e "Entrar" (abre o login de Licitações, que leva a `/licitacoes/app`). As páginas da empresa não têm atalho de login.
- **Sem atalhos entre os sistemas:** o FINGERENCE não mostra Licitações (menu lateral, bloqueio de plano), e Licitações não mostra o FINGERENCE (menu, menu do usuário, telas de bloqueio). Cadastro, banco e sessão já são próprios de cada produto.

**Desempenho medido no banco local** (05/10/2026, cerca de 25 mil editais abertos):
- busca: 4 a 17 ms, com o índice GIN;
- 50 buscas salvas com `openCount`: 271 ms;
- painel completo: 547 ms.

### Telas (Fase 4)

As fases originais do frontend entregaram Dashboard, Editais, Detalhe, Buscas salvas, Acompanhamento, sino de notificações e Configurações.

As telas usam a largura toda da janela. UF, Modalidade e Acompanhamento têm "Todos" e "Limpar", em Editais e no formulário de Busca salva.

**Listas com rolagem infinita**: Editais, Contratos a vencer, Favoritos (as duas abas), as licitações vencidas da página do CNPJ e o histórico da Coleta não têm "Por página", Anterior e Próxima, nem alternância Cards/Tabela ou modo Compacta:
- a lista começa com 50 itens e pede os próximos 50 (`page` e `perPage=50` da API) quando a pessoa chega perto do fim; o rodapé mostra "Mostrando N de T", "Carregando…", "Fim da lista" ou o erro com "Tentar de novo" (a lista que já chegou fica);
- é virtualizada (`@tanstack/react-virtual`, virtualizador de janela): só os cards perto da tela ficam desenhados, e o Ctrl+F do navegador só acha o que está desenhado;
- a página não vai para a URL (`pagina` e `porPagina` de links antigos são ignorados, e o link abre do início); mudar filtro ou ordem recomeça do topo;
- ao voltar de uma página de detalhe, a lista volta ao ponto onde estava (o ponto fica na memória do navegador, por entrada do histórico, e vale com a lista ainda em cache; sem isso, volta ao topo);
- favoritar e acompanhar mudam o item na lista em cache, sem reler as páginas; só as listas filtradas por favorito ou por acompanhamento são relidas (`services/listCache.ts`);
- as peças são `hooks/useInfiniteList.ts`, `components/VirtualCardList.tsx`, `utils/infiniteList.ts` e as chaves `infinite` de `services/queryKeys.ts`.

**Cartão padrão** (`components/ListCard.tsx`): editais, contratos, licitações vencidas, buscas salvas e execuções da Coleta usam a mesma casca, e cada tela só preenche os encaixes (selos e ação no topo, título, linhas de contexto, métricas e rodapé de ações). O quadro de Acompanhamento, o sino, o Dashboard, a Equipe e Admin › contas têm formato próprio.

**Contas habilitadas (`/admin/contas`)**:
- tela só do admin da plataforma (`permissions.manageEnabledAccounts`), no fim do menu;
- busca por conta, dono ou e-mail;
- interruptor de cortesia por conta PJ, com a situação de cada uma no módulo (sem o módulo, teste, pago, recorrente, vencida);
- tirar a cortesia pede confirmação, porque, sem teste nem período pago, a conta fica vencida (na conta em uso, o admin pode perder o acesso ao módulo);
- dar cortesia a uma conta com recorrente avisa que a cobrança no cartão continua até o titular cancelar.

- **Dashboard (`/`):** a tela inicial usa `GET /dashboard?compact=1` para obter os cards, as publicações, o funil e a atualização exibidos. `GET /dashboard` mantém a resposta completa. Contratos a vencer têm consulta própria em `GET /dashboard/contracts`.
  - oito cards: publicados ontem (com 7 e 30 dias), abertos agora, novos hoje nas minhas buscas, contratos vencendo em 30 dias, em análise, vou participar, encerrando em 7 dias e participei; cada um abre a lista correspondente em Editais ou em Contratos a vencer;
  - um card por modalidade que a base tem: publicados em 30 dias, mini-gráfico diário, abertos, em análise, vou participar e participei; abre Editais filtrado pela modalidade;
  - gráficos: publicações por dia (30 dias) ou por mês (12 meses), empilhadas por modalidade (a cor segue a modalidade, em ordem fixa); funil dos últimos 30 dias (acompanhados, vou participar e participei); carga de prazos das próximas 4 semanas; abertos por UF das buscas salvas; esfera dos abertos; órgãos que mais publicam; contratos que vencem em 30, 60 e 90 dias e por categoria, das buscas de contratos ativas e dos favoritos;
  - **Participei** é derivado: Vou participar com o prazo de proposta já vencido (não há status de participação, e isso não prova que a proposta foi enviada);
  - as publicações contam os editais divulgados (situação 1) da base, por dia de Brasília e até ontem: a coleta roda 1 vez por dia, às 06:00, então "hoje" é parcial. A base só tem editais com prazo de proposta, nas modalidades coletadas, e a limpeza semanal apaga os encerrados há mais de 12 meses (os acompanhados e os favoritados ficam). Por isso "ano" vira "últimos 12 meses", e o gráfico avisa "a base começou a receber editais em…" quando a coleta é mais nova que a janela;
  - o rodapé mostra a última coleta (âmbar se ela falhou).
- **Editais (`/buscar`):**
  - **prazo mínimo:** por padrão, só aparecem os editais que encerram a partir de hoje + 3 dias (contados por dia), porque com menos não dá tempo de preparar a proposta;
    - o filtro "Incluir os que encerram em menos de 3 dias" (`prazoCurto=1`) traz os demais;
    - a barra de resultados avisa quantos ficaram de fora, com "Mostrar";
    - a regra não vale sem "Só editais abertos", com filtro de acompanhados (Analisar, Vou participar ou Descartado), com "Só favoritos", com número informado nem com período de encerramento que termina antes do mínimo;
    - num período escolhido, só o início sobe para o mínimo;
  - filtros na URL, para o link ser compartilhável e o voltar do navegador funcionar;
  - chips removíveis e "Limpar tudo";
  - cards com rolagem infinita (50 por vez);
  - ações rápidas, coração de favorito e "Salvar esta busca";
  - filtro "Só favoritos" (`favoritos=1`);
  - **Esfera** (depois de Modalidade) e **Situação** (depois de Encerramento), no painel de filtros: listas de marcar, com várias escolhas, chips removíveis e URL (`esfera`, `situacao`). A esfera e a situação valem por cima de uma busca salva aberta (não são travadas por ela). Com "Só editais abertos" ligado, a seção Situação fica desabilitada, com a dica de que os abertos são os Divulgados; ligar "Só editais abertos" limpa as situações escolhidas. Em "Salvar esta busca", as duas ficam de fora e o aviso as nomeia;
  - "Número e ano", no topo do painel de filtros: o campo "Número, processo ou controle" (número da compra, processo ou número de controle) vale ao sair dele ou com Enter, e "Ano da compra" lista do ano seguinte até 4 anos atrás.
- **Detalhe:** abre no painel lateral (`?edital=<id>` em Editais) e na rota `/editais/:id`, com o botão Favoritar no cabeçalho. Itens e arquivos do PNCP só são pedidos quando a aba abre.
- **Contratos a vencer (`/contratos`):**
  - os contratos vigentes, no modelo de Editais: filtros na URL, chips, "Limpar tudo", cards com rolagem infinita, coração de favorito e "Salvar esta busca";
  - filtros: vencimento de/até, com os atalhos de 30, 90, 180 e 365 dias, "Só favoritos", número e ano do contrato, UF, município, categoria, valor global, publicação, órgão, fornecedor (CNPJ) e esfera (depois do tipo de contrato; vale por cima de uma busca salva e fica de fora de "Salvar esta busca", com o aviso);
  - o card mostra o objeto, o órgão e o local, o fornecedor, o valor global e o vencimento, com "Vence em N dias" (vermelho até 30, âmbar até 90) e os selos "Prorrogado" e "Vencido";
  - detalhe no painel lateral (`?contrato=<chave>`) e na rota `/contratos/:chave` (a barra da chave vai codificada): vigência, aditivos e rescisões, dados do contrato, fornecedor e valores, "Ver documento original" e "Edital de origem";
  - **contratos sendo atualizados:** com o 503 da API, a lista, o detalhe e os Favoritos mostram "Atualizando os contratos" (não é falha) e tentam de novo a cada 15 s, com o botão "Tentar de novo";
  - **busca em todos os contratos:** com "Incluir encerrados", a tela mostra "Buscando em todos os contratos…" enquanto a consulta roda;
  - no rodapé, a última coleta diária de contratos.
- **Concorrentes (`/concorrentes`):** os fornecedores que a pessoa acompanha (até 30; ver a seção [Concorrentes monitorados](#concorrentes-monitorados)):
  - cabeçalho "N de 30 concorrentes" e "Adicionar concorrente" (CNPJ com máscara e conferência dos dígitos, apelido opcional; desabilitado no limite);
  - um card por concorrente: título (o apelido, senão o nome no contrato mais recente, senão o CNPJ), nome e CNPJ, os números (contratos, vigentes, novos em 30 dias e o último publicado), "Contratos recentes" (abre a mesma lista curta da página do CNPJ), "Ver todos os contratos" (Contratos a vencer filtrado pelo fornecedor, com os encerrados), "Página do CNPJ" e o interruptor "Avisar contratos novos"; o menu do card edita o apelido e deixa de acompanhar (com confirmação);
  - a lista vem do Postgres e aparece sempre; com o armazém atualizando, os cards seguem sem os números ("Atualizando os contratos") e a tela tenta de novo a cada 15 s; outra falha dos números mostra o aviso com "Tentar de novo";
  - estados: carregando, erro com "Tentar de novo", vazio (explica e oferece adicionar) e limite atingido;
  - na página do CNPJ, o botão "Acompanhar concorrente" (vira "Acompanhando") fica no cabeçalho de quem é fornecedor ou ainda não tem registro; quem só aparece como órgão contratante não o tem. Lê a lista de concorrentes (não os números), então a página não depende do armazém para isso;
  - o sino mostra o aviso `CONTRATO_NOVO_CONCORRENTE` ("Novo contrato de …"), que abre o contrato.
- **Página do CNPJ (`/cnpj/:cnpj`):** ver a seção [Página do CNPJ](#página-do-cnpj); abre pelas caixas de busca, pelos nomes de órgãos e fornecedores e pelo atalho dos filtros de CNPJ.
- **Telas sem a marca da fonte** (crédito da fonte nos termos e na privacidade):
  - nenhum texto de tela cita o PNCP: "Número de controle", "Abrir edital original", "Ver documento original", "Buscando os itens…", "Edital" nas ações rápidas e avisos neutros;
  - os links ao documento original continuam, para o site oficial;
  - a API também não cita a fonte no que chega à tela: a situação 1 vira "Divulgada", a falha nos itens e arquivos diz "Não foi possível buscar os dados da compra agora", o aviso de edital alterado é "Edital acompanhado foi alterado", e os erros das consultas na Coleta dizem "A consulta falhou…". O que já estava gravado com o texto antigo (avisos e erros) aparece com o texto novo na leitura;
  - a fonte fica nos Termos de Uso e na Política de Privacidade (`apps/site/src/screens/public/legalContent.ts`), como pede a política de dados abertos (Decreto 8.777/2016, art. 1º, III: livre uso, "limitando-se a creditar a autoria ou a fonte");
  - `apps/tenders/web/src/screenTexts.test.ts` confere que nenhum texto das telas do módulo cita o PNCP (nomes de código, comentários e endereços não contam).
- **Favoritos.** O coração aparece nos cartões e nos detalhes. O caminho legado `/favoritos?aba=contratos` abre Contratos com o filtro de monitorados. `/favoritos` abre Meus editais.
- **Buscas salvas (`/buscas`):**
  - abas Editais e Contratos (`aba=contratos`), cada uma com o seu limite de 50;
  - cards com o resumo dos critérios, os abertos agora (editais) ou os vigentes (contratos, com a data da contagem; "—" enquanto ainda não foram contados) e os interruptores Ativa e Notificar;
  - editar, duplicar e excluir, com confirmação;
  - formulário com prévia ao vivo (500 ms sem digitar).
- **Acompanhamento (`/acompanhamento`):**
  - quadro com as colunas Analisar, Vou participar e Descartado (até 100 por coluna, inclusive os encerrados), ordenadas pelo prazo;
  - arrastar e soltar no desktop e "Mover para…" em cada card, para o teclado e o celular; a mudança mantém a observação gravada;
  - o quadro e a tabela dão acesso à preparação pelo edital acompanhado.
- **Meus editais** abre `/editais/:id/preparacao`. A participação reúne as fontes, as exigências do edital, a proposta de preço e o ZIP dos documentos. Consulte [Preparação de licitações](../PREPARACAO.md) para as rotas, as regras de acesso e a migração 0022.
- **Documentos** reúne rascunhos e versões finalizadas. A emissão usa o editor compartilhado e disponibiliza o PDF no acervo da conta.
- **Configurações** expande páginas no menu lateral. Empresa preserva a consulta do CNPJ e dos sócios. Dependentes reúne as fichas e os acessos. Documentos da empresa reúne habilitação, declarações e ficha de fornecedor. Modelos e timbrados têm grades próprias. Oportunidades, IA, assinatura, contas e coleta respeitam as permissões da conta.
- **Meus dados** permanece no avatar, com o campo de senha conforme a autenticação. O sino abre o painel de notificações com leitura e acesso aos destinos dos avisos antigos.

**Parâmetros da URL de Editais** (em português; os padrões ficam fora):

| URL | API | Observação |
| --- | --- | --- |
| `q`, `modo=ou` | `q`, `termsMode` | o modo E é o padrão |
| `uf`, `municipio`, `orgao`, `modalidade` | `state`, `municipalityCode`, `agencyCnpj`, `modality` | repetíveis |
| `esfera`, `situacao` | `sphere`, `situation` | repetíveis; esfera `F`, `E`, `M` ou `D`; situação 1 a 4. São da tela (valem por cima da busca salva); valor inválido é ignorado na URL |
| `valorMin`, `valorMax`, `semValor=1` | `minValue`, `maxValue`, `includeWithoutValue` | decimal com ponto |
| `publicacaoDe`, `publicacaoAte`, `encerramentoDe`, `encerramentoAte` | `publishedFrom` … `closingTo` | AAAA-MM-DD |
| `abertos=0`, `descartados=1` | `openOnly=false`, `hideDiscarded=false` | sem `abertos=0` ("só abertos" ligado, o padrão), a `situacao` da URL é descartada: só há editais Divulgados |
| `prazoCurto=1` | sem `closingFrom` mínimo | sem ele, o front envia `closingFrom` = hoje + 3 dias (salvo as exceções da regra) |
| `acompanhamento` | `trackingStatus` | `analisar`, `participar`, `descartado` ou `sem` |
| `favoritos=1` | `favoritesOnly=true` | só os favoritos da pessoa; sem prazo mínimo |
| `numero`, `ano` | `number`, `purchaseYear` | número com ao menos um dígito (sem prazo mínimo); ano AAAA de 2000 a 2100 |
| `busca` | `savedSearchId` | os critérios vêm da busca salva, e os da tela saem |
| `ordem` | `sort` | `prazo`, `recentes`, `maior-valor`, `menor-valor`, `relevancia`; a página (`page`) e o tamanho (`perPage=50`) não vão para a URL: quem pede cada página os acrescenta |

**Parâmetros da URL de Contratos a vencer** (os mesmos nomes de Editais, quando o filtro é o mesmo):

| URL | API | Observação |
| --- | --- | --- |
| `q`, `modo=ou` | `q`, `termsMode` | o modo E é o padrão |
| `uf`, `municipio`, `orgao`, `categoria`, `fornecedor` | `state`, `municipalityCode`, `agencyCnpj`, `category`, `supplierCnpj` | repetíveis |
| `esfera` | `sphere` | repetível: `F`, `E`, `M` ou `D`; da tela, vale por cima da busca salva; valor inválido é ignorado na URL |
| `valorMin`, `valorMax`, `semValor=1` | `minValue`, `maxValue`, `includeWithoutValue` | valor global, decimal com ponto |
| `publicacaoDe`, `publicacaoAte`, `vencimentoDe`, `vencimentoAte` | `publishedFrom` … `expiryTo` | AAAA-MM-DD |
| `favoritos=1` | `favoritesOnly=true` | só os favoritos da pessoa, inclusive os vencidos |
| `numero`, `ano` | `number`, `contractYear` | número com ao menos um dígito; ano do contrato, de 2000 a 2100 |
| `busca` | `savedSearchId` | busca salva de contratos: os critérios vêm dela |
| `ordem` | `sort` | `vencimento`, `recentes`, `maior-valor`, `menor-valor`, `relevancia`; sem página na URL, como em Editais |

**Observação do acompanhamento:** o `PUT /notices/:id/tracking` grava o status e a observação juntos, e a observação ausente vira vazia. Por isso a ação rápida da lista lê o edital antes de gravar e reenvia a observação atual.

## OpenAPI do PNCP × escopo

Conferido em 05/10/2026 contra `collector/docs/pncp-openapi.json` (API PNCP CONSULTA 1.0). Não há divergência que mude o coletor:

- **`proposta`:** `dataFinal` e `pagina` são obrigatórios e `codigoModalidadeContratacao` é opcional. O coletor envia a modalidade sempre, como pede o escopo.
- **`publicacao` e `atualizacao`:** `dataInicial`, `dataFinal` (`yyyyMMdd`), `codigoModalidadeContratacao` e `pagina` são obrigatórios.
- **`tamanhoPagina`:** de 10 a 50; **`pagina`:** a partir de 1.
- **Parâmetros opcionais que o escopo não cita:** `codigoUnidadeAdministrativa`, `idUsuario` e, na publicação e na atualização, `codigoModoDisputa`. Não são usados.
- **HTTP 204:** o cliente trata como página vazia.
