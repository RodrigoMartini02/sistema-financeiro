# Task: Documentos A — remoções (bloco duplicado, sanções e barra de progresso)

Índice e diretrizes: [documentos-00-indice.md](documentos-00-indice.md).

## Contexto

A aba **Documentos → Documentos de habilitação** mostra a grade Acervo e, abaixo dela, o painel antigo de Configurações → Empresa (`QualificationTools`), copiado sem adaptação na reorganização em três abas. Configurações → Empresa tem uma barra de progresso com regras por tipo. A consulta a sanções do Portal da Transparência não será mais usada.

## Problema

Informação duplicada na aba (certidões, histórico, exercícios), lista fixa "Regularidade fiscal e trabalhista" escrita no código e funcionalidades que o Rodrigo decidiu eliminar.

## Objetivo

Aba de habilitação sem o bloco duplicado, código sem sanções e Configurações → Empresa sem a barra de progresso.

## Escopo

### Dentro do escopo

- **Bloco duplicado:** remover "Regularidade fiscal e trabalhista" com "Histórico (n)" (`Renewals`) e "Habilitação econômico-financeira → Ver exercícios e certidão" (diálogo com `CompanyAccountingDocuments`). **Manter a área de arrastar documentos** (útil para clientes novos).
- **Sanções:** remover de todo o código — tela, rotas, serviços, comando `sanctions-probe` do coletor, domínio, schema Drizzle, exclusão por pessoa em `vaultPeople`, testes e documentação. O link antigo `/sancoes` passa a abrir Documentos → Habilitação sem `area=sancoes`. Deixar de ler `PORTAL_TRANSPARENCIA_API_KEY` e o intervalo de requisições.
- **Tabela `licitacoes.consulta_sancao`:** apagar com nova migration (está vazia), aplicada só com confirmação e depois do deploy do código.
- **Barra de progresso de Configurações → Empresa:** remover o "x% completo" e as seis regras (cadastro e contato, quadro societário, representação, regularidade fiscal, financeiro, capacidade técnica). Manter `suggestedTerms`, que fica no mesmo arquivo e alimenta as sugestões de palavras-chave da busca.
- Remover o código que ficar sem uso por causa destes itens.

### Fora do escopo inicial

Mudanças na grade (task C), tipos e validade (task B), leitura automática (task D), Termos e Privacidade do site (`apps/site/src/screens/public/legalContent.ts` — fica como está; outro site será feito).

## Impacto Previsto

### Frontend

Aba de habilitação, Configurações → Empresa, compatibilidade de links antigos.

### Backend

Rotas e serviços de sanções, dependências da API (`sanctions` em `deps`/`server`), comando do coletor.

### Banco de Dados

Migration que apaga `licitacoes.consulta_sancao` (vazia em produção em 23/12/2026). A `0007_sanctions.sql` fica no histórico.

### Infra/Deploy

Depois do deploy, Rodrigo retira `PORTAL_TRANSPARENCIA_API_KEY` da Render. A migration roda depois do deploy, para o código antigo não consultar a tabela já apagada.

## Segurança e Dados

Nenhum dado de usuário é perdido (tabela vazia). Nunca executar a migration sem confirmação explícita. Nunca alterar `.env`.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/screens/DocumentsScreen.tsx` (renderização de `QualificationTools`, linhas ~72–77)
- `apps/tenders/web/src/components/settings/CompanyProfileSection.tsx` (`QualificationTools`, `Sanctions`, diálogo de exercícios)
- `apps/tenders/web/src/components/settings/DocumentIntake.tsx` (`Renewals`; manter a área de arrastar)
- `apps/tenders/web/src/components/Sanctions.tsx`
- `apps/tenders/web/src/utils/settings.ts` e `settings.test.ts` (link `/sancoes`)
- `apps/tenders/web/src/utils/companyReadiness.ts`, `components/settings/CompanyWorkspace.tsx` (barra), `components/CompanyKeywordSuggestions.tsx` (mantém `suggestedTerms`)
- `apps/tenders/api/src/routes/sanctions.ts`, `routes/index.ts`, `routes/deps.ts`, `server.ts`
- `apps/tenders/api/src/services/sanctions.ts`, `sanctionSource.ts`, `sanctionInput.ts`, `sanctionStatus.ts` e testes (inclusive `sanctions.db.test.ts`)
- `apps/tenders/api/src/collector/sanctionProbe.ts` e teste, `collector/cli.ts` e `cli.test.ts`
- `apps/tenders/api/src/domains.ts` (`SANCTION_*`, `SanctionRecord`), `db/schema.ts` (`tenderSanctionChecks`), `services/vaultPeople.ts`
- Testes que passam `sanctions: null`: `app.test.ts`, `services/proposalAnalysis.db.test.ts`, `routes/routes.db.test.ts`
- `apps/tenders/api/README.md`, `apps/tenders/PREPARACAO.md`

## Critérios de Aceite

- A aba Documentos de habilitação mostra só a área de arrastar e a grade.
- Nenhuma referência a sanções no código de Licitações (web, API, coletor, testes, documentação da API); `/sancoes` abre a aba de habilitação.
- Configurações → Empresa sem barra de progresso; sugestões de palavras-chave da busca continuam funcionando.
- Typecheck (conferindo cada workspace), testes da raiz e das duas APIs e builds passam.

## Perguntas Para o Planejamento

Nenhuma pendente.

## Instruções Para /planejar

- Usar esta task como especificação de entrada.
- Ler `AGENT.md` e `CLAUDE.md`.
- Inspecionar arquivos citados antes de propor alterações.
- Gerar plano em `.plans/`.
- Não implementar código durante o planejamento.
- Não assumir staging ou PR.
