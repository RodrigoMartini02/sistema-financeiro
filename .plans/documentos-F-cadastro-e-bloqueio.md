# Plano: Documentos F — documentos no cadastro e bloqueio por usuário

## Origem

- Task/arquivo de origem: `.plans/tasks/documentos-F-cadastro-e-bloqueio.md` (índice em `.plans/tasks/documentos-00-indice.md`)
- Classificação: `fullstack` + `database` (migration destrutiva) + `documentação`
- **Revisto em 26/12/2026** (`.plans/entrada-em-licitacoes.md`, entrega A): com documento pendente, a consulta fica livre; o bloqueio, na API e no app, vale só para a preparação (preparação, rascunhos, estúdio de documentos e IA de proposta) e o Comercial (clientes, produtos, preços e orçamentos). A ficha nova do dependente continua exigindo os obrigatórios.
- Aprovado em 24/12/2026 com as decisões: bloqueio também na API; pelo menos um balanço não vencido (qualquer exercício); pendências das fichas sem login contam para o titular; dependente vê os documentos da empresa e altera só os próprios; **entrega em duas partes (F1 e F2)**, cada uma com `/implementar` → `/finalizar` → produção.

## Resumo

Documentos obrigatórios da empresa e de cada pessoa, calculados (sem tabela nova), com bloqueio por usuário enquanto faltar ou vencer um obrigatório dele; o dependente passa a ser criado já com os documentos e só altera os próprios; o atestado vira um documento comum da empresa, sem o vínculo com contratos.

## Escopo

### Dentro do escopo

**F1 — atestado comum, permissões do dependente e Dependentes**
- **Atestado sem vínculo com contratos:** sair as rotas `PUT /vault/documents/:id/public-contract` e `PUT /vault/documents/:id/contracts/:contractId`, os serviços (`setTechnicalEvidence`, `setPublicTechnicalEvidence`, `listTechnicalEvidence` e afins em `vaultDocuments.ts`), o retorno `publicTechnicalEvidence`, o componente `TechnicalEvidence` e a seção `contracts` do `DocumentationFilesTab`, a "Via anterior" (`previousEvidence`), o botão e a janela "Contratos próprios e atestados" do `ContractsScreen`, os hooks/serviços web (`useSetTechnicalEvidence`, `useSetPublicTechnicalEvidence`, `setTechnicalEvidence`, `setPublicTechnicalEvidence`) e os helpers `CERTIFICATE_DOCUMENT_TYPE`, `isCertificateDocument`, `isContractEvidenceDocument` (com os usos em `preparationRules.ts`, `proposalDocuments.ts`, `keywordSuggestions.ts`, `DocumentFormDialog.tsx`). O atestado fica como documento da empresa (grupo Empresa), com descrição livre.
- **Migration `0038`:** apagar `licitacoes.documento_atestado_contrato_publico` e `licitacoes.documento_atestado_contrato`. Aplicar **depois** do deploy da F1.
- **Permissões do cofre na API:** o dependente (papel `DEPENDENTE`) só cria, troca e apaga documentos da própria ficha (pessoa ligada ao usuário dele); documento da empresa ou de outra pessoa: 403. Leitura continua (lista, abrir e baixar), para montar propostas. O titular segue podendo tudo na conta.
- **Dependentes:** sair a coluna "Validade da procuração" e o filtro/contagem "procuração vencida" da grade.

**F2 — obrigatórios, bloqueio e criação do dependente**
- **Serviço de pendências** (API, puro sobre o banco, sem tabela nova): para o usuário logado, a lista de obrigatórios com a situação (cumprido, falta ou vencido).
  - Empresa (responsabilidade do titular): Cartão CNPJ; Contrato Social (alterações opcionais); Balanço (pelo menos um não vencido, de qualquer exercício); Documento pessoal de cada sócio. Atestado opcional.
  - Pessoa com login (o próprio dependente): Documento pessoal; Procuração se for Representante. Vínculo com a empresa e Certificação opcionais.
  - Fichas sem login (sócios e outras pessoas): as pendências contam para o titular.
  - Titular que não é sócio: o próprio Documento pessoal, na ficha dele (sem ficha, a pendência pede para cadastrá-la).
  - Cumprido = existe documento atual (não substituído) daquele tipo, da pessoa certa (ou da empresa), com vencimento de hoje em diante (Brasília).
- **`/access`:** devolve as pendências do usuário; com pendência, um middleware deixa passar só o necessário para resolvê-la (acesso, listas de domínios e tipos, cofre — documentos, fichas, exercícios, formulário — e leitura da empresa e do perfil, além de auth) e recusa o resto com um código próprio (`TENDERS_DOCUMENTS_PENDING`).
- **Tela de pendências:** novo estado no `gateState` e tela em `GateScreens` com a lista de obrigatórios do usuário e o "Adicionar" (abre o `DocumentFormDialog` com o tipo e a pessoa já escolhidos); ao cumprir, o app entra.
- **Empresa:** o perfil da empresa mostra a mesma lista de obrigatórios para o titular (uma linha por sócio, Balanço por ano com "Adicionar exercício"); sem segunda grade.
- **Dependente novo:** o formulário do dependente mostra a grade de documentos da ficha (rascunhos, `drafts`, que a grade já suporta) e só salva com o Documento pessoal (e a Procuração, se Representante); o app cria a pessoa e envia os rascunhos em seguida.

### Fora do escopo

- Se o teste de 15 dias conta durante o bloqueio.
- Mudanças no cadastro pelo site.
- "Na aba de habilitação, pedir de quem é o documento de pessoa": já está feito (API e tela exigem a pessoa).
- Documentos anexados na ficha na lista geral com o nome e o grupo Pessoais: já está feito.

## Leitura de Contexto

- Bloqueio atual: `services/access.ts` (`resolveTenderAccess`: `memberWithoutAccess` 403, `subscriptionExpired` 402) e `middleware/tenderAccess.ts`; `web/src/utils/gateState.ts` resolve o estado pelo status HTTP de `/access`; `screens/GateScreens.tsx` mostra as telas.
- Cofre: `routes/vault.ts` (documentos, exercícios, formulário, vínculo do atestado, dependente) sem restrição por pessoa.
- Pessoas: `licitacoes.pessoa.usuario_id` liga a ficha ao usuário; `services/dependents.ts` (`saveDependent`) cria e atualiza a ficha com login.
- Atestado ↔ contrato: tabelas da `0015` (`documento_atestado_contrato`) e da `0019` (`documento_atestado_contrato_publico`); uso em `vaultDocuments.ts`, `DocumentationFilesTab.tsx` (`TechnicalEvidence`, seção `contracts`, `previousEvidence`), `ContractsScreen.tsx`, `useVault.ts`, `vaultService.ts`, `types.ts`.
- Rascunhos de documento para ficha nova: `DocumentationFilesTab` (`person.drafts`, `onSaveDraft`), sem uso hoje.

## Impacto por Área

### Frontend

F1: grade de documentos, formulário de documento, Contratos, Dependentes. F2: entrada no app (gate), tela de pendências, perfil da empresa, formulário do dependente.

### Backend

F1: rotas e serviços do cofre (sem o vínculo; permissões por pessoa). F2: serviço de pendências, `/access`, middleware de bloqueio, criação do dependente.

### Banco de Dados

F1: migration `0038` (drop das duas tabelas do vínculo), depois do deploy. F2: nenhuma migration.

### Infra/Deploy

Cada parte: prévia só de leitura em produção → push → (F1) `0038` depois do deploy. Coletor do PC não precisa ser republicado.

## Arquivos Provavelmente Afetados

- API: `src/domains.ts`, `src/db/schema.ts`, `src/routes/vault.ts`, `src/services/vaultDocuments.ts`, `src/services/vaultPeople.ts`, `src/services/dependents.ts`, `src/services/preparationRules.ts`, `src/services/access.ts`, `src/middleware/tenderAccess.ts`, novo `src/services/requiredDocuments.ts`, `src/routes/index.ts` (montagem do middleware), testes, `migrations/0038_drop_certificate_contracts.sql`, `README.md`
- Web: `src/TendersApp.tsx`, `src/utils/gateState.ts`, `src/screens/GateScreens.tsx`, novo componente da lista de obrigatórios, `src/components/PersonFormDialog.tsx`, `src/components/settings/DependentsSection.tsx`, `src/components/settings/CompanyProfileSection.tsx`, `src/components/settings/CompanyPartners.tsx`, `src/components/DocumentationFilesTab.tsx`, `src/components/DocumentFormDialog.tsx`, `src/screens/ContractsScreen.tsx`, `src/hooks/useVault.ts`, `src/services/vaultService.ts`, `src/types.ts`, `src/utils/proposalDocuments.ts`, `src/utils/keywordSuggestions.ts`, testes
- Docs: `apps/tenders/PREPARACAO.md`, `apps/tenders/api/README.md`

## Estratégia de Implementação

**F1**
1. Tirar o vínculo atestado ↔ contrato (API, web, helpers) e a "Via anterior".
2. Permissões do dependente no cofre (escrita só na própria ficha).
3. Tirar a coluna/filtro da procuração em Dependentes.
4. Migration `0038` e aplicação no banco local (com confirmação); testes de banco.

**F2**
1. Serviço de pendências e testes puros/banco.
2. `/access` com as pendências e o middleware de bloqueio (lista de rotas liberadas).
3. Gate e tela de pendências; lista de obrigatórios no perfil da empresa.
4. Dependente novo com documentos (rascunhos e envio em seguida).

## Segurança, Dados e Multi-Tenant

- Permissão do dependente e bloqueio impostos na API, não só na tela; isolamento por `conta_id` mantido.
- Documentos pessoais são dados sensíveis: o dependente não altera os de outras pessoas nem os da empresa.
- O bloqueio nunca impede abrir a tela de pendências nem anexar o que falta.

## Validações Necessárias

- F1: testes da API e do app; testes de banco das permissões (dependente na própria ficha, 403 na empresa e em outra pessoa, titular livre); busca sem `TechnicalEvidence`, `isCertificateDocument`, `isContractEvidenceDocument`, `CERTIFICATE_DOCUMENT_TYPE`, `public-contract`; typecheck e builds; teste visual (atestado como documento comum, Contratos sem a janela, Dependentes sem a coluna).
- F2: testes de banco das pendências (titular sócio e não sócio, sócios sem login, dependente, Representante sem procuração, documento vencido, balanço) e do middleware (rotas liberadas e recusadas); teste visual (titular com e sem pendências, dependente com documento vencido, criação de dependente com documentos, lista na Empresa).

## Testes Recomendados

Os listados nas validações, mais: pendência some ao anexar; documento vencendo (até 5 dias) não bloqueia; documento substituído não conta.

## Riscos e Pontos de Atenção

- Cálculo de pendências errado bloqueia sem motivo: cobrir os casos nos testes de banco.
- Envio de um rascunho falhando logo após criar o dependente: ele fica sem o documento e é bloqueado ao entrar até alguém anexar.
- F1 remove dados (vínculos de atestado): a prévia em produção diz quantos existem.

## Perguntas em Aberto

Nenhuma.

## Critérios de Aceite

- Titular sem um obrigatório da empresa (ou pessoal, se não for sócio, ou de ficha sem login) fica na tela de pendências até anexar; ao anexar, entra.
- Não é possível criar dependente sem os documentos obrigatórios dele; o dependente entra sem bloqueio.
- Documento obrigatório vencido bloqueia só o usuário responsável por ele.
- Dependente não consegue, pela API, alterar documento da empresa ou de outra pessoa.
- Documentos anexados na ficha aparecem na lista geral com o nome da pessoa e o grupo Pessoais.
- Atestados guardados nos documentos da empresa; sem vínculo com contratos.

## Instruções Para /implementar

- Implementar **F1** primeiro e parar no fim dela (finalizar e publicar antes de começar a F2).
- Aplicar migrations só com confirmação; `0038` em produção só depois do deploy da F1.
- Teste visual obrigatório em cada parte, com a conta de teste local.
- Sem commit, push ou deploy dentro do `/implementar`.
