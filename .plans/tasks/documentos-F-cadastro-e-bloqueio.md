# Task: Documentos F — documentos no cadastro e bloqueio por usuário

Índice e diretrizes: [documentos-00-indice.md](documentos-00-indice.md). Depende das tasks B, C e E.

## Contexto

Hoje a empresa se cadastra no site, recebe 15 dias de teste e entra direto, sem nenhuma etapa obrigatória. Documentos são anexados quando o usuário quiser, na aba de habilitação, e documentos de pessoa podem ficar sem vínculo. O titular cria os dependentes em Configurações → Dependentes. Já existe uma estrutura de bloqueio (`gateState`, `GateScreens`) usada quando a assinatura vence. A API não restringe documento de pessoa por usuário.

## Problema

Documentos essenciais podem faltar ou vencer sem impedir o uso, e documentos pessoais podem ficar soltos, sem dono.

## Objetivo

Lista fixa de documentos obrigatórios para a empresa e para cada pessoa, anexados no cadastro, refletidos na lista geral, com bloqueio por usuário enquanto faltar ou vencer um obrigatório dele.

## Escopo

### Dentro do escopo

- **Obrigatórios da empresa** (anexados no cadastro da empresa):
  - Cartão CNPJ
  - Contrato Social, com a opção de adicionar alterações contratuais
  - Balanço por ano: o usuário informa o ano e pode adicionar ou atualizar; o botão "Adicionar" abre o mesmo modal dos documentos
  - Documentos pessoais dos sócios, uma linha por sócio
  - Atestados de capacidade técnica: **opcional**, guardados como documento da empresa (sai o vínculo atestado ↔ contrato e a seção de atestados da tela de Contratos)
- **Obrigatórios do dependente** (anexados na ficha da pessoa):
  - Documentos pessoais
  - Vínculo com a empresa (opcional)
  - Certificações (opcional)
  - Procuração, só para quem está marcado como Representante
- **Titular que não é sócio:** anexa os próprios documentos pessoais.
- Os itens da lista são **tipos padrão do sistema** (task B).
- **Ficha da pessoa:** mesma grade de documentos da aba de habilitação, com o "Adicionar documento", só com os documentos dela (o envio em lote, com a área de arrastar, saiu na task D). O que é anexado ali fica vinculado à pessoa e aparece na lista geral com o nome dela e o grupo Pessoais. Sai a coluna de validade da procuração da grade de Dependentes. O perfil da empresa não ganha uma segunda grade além da lista de obrigatórios.
- **Na aba de habilitação:** ao anexar um tipo de pessoa, pedir de quem é; nada fica sem vínculo.
- **Bloqueio por usuário:** cada usuário logado fica preso na tela de cadastro enquanto faltar ou estiver vencido um obrigatório **dele**. O titular responde pelos da empresa e pelos pessoais (se não for sócio). O dependente é criado pelo titular já com os documentos anexados, entra sem bloqueio e depois mantém os próprios documentos; se um vencer, fica preso até anexar o novo. Reaproveitar `gateState`/`GateScreens`.
- **Permissões na API:** o dependente anexa e troca só os próprios documentos; não mexe nos da empresa nem nos de outras pessoas.
- **Criação do dependente:** exige os documentos obrigatórios dele no ato.

### Fora do escopo inicial

Se o teste de 15 dias conta durante o bloqueio; alterações no cadastro pelo site além do necessário para o bloqueio.

## Impacto Previsto

### Frontend

Cadastro da empresa, ficha da pessoa, Dependentes, nova tela de pendências no bloqueio, aba de habilitação (escolha do titular), tela de Contratos (sai seção de atestados).

### Backend

Resolução de acesso (novo motivo de bloqueio), criação de dependente com documentos, autorização no cofre por pessoa/usuário, cálculo de pendências por usuário.

### Banco de Dados

A definir no plano (pendências podem ser calculadas, sem tabela nova). Banco limpo.

### Infra/Deploy

A definir no plano.

## Segurança e Dados

Autorização na API, não só na tela: dependente limitado aos próprios documentos; isolamento por conta. Documentos pessoais são dados sensíveis.

## Arquivos Provavelmente Afetados

- API: `src/services/access.ts`, `src/middleware/tenderAccess.ts`, `src/routes/vault.ts`, `src/services/vaultDocuments.ts`, `src/services/vaultPeople.ts`, `src/services/dependents.ts`, `src/services/team.ts`, `src/routes/team.ts`, `src/services/accountMemberCreation.ts`, `src/services/vaultDocuments.ts` (atestados/contratos)
- Web: `src/TendersApp.tsx`, `src/utils/gateState.ts`, `src/screens/GateScreens.tsx`, `src/components/PersonFormDialog.tsx`, `src/components/settings/DependentsSection.tsx`, `src/components/settings/CompanyWorkspace.tsx`, `src/components/settings/CompanyProfileSection.tsx`, `src/components/settings/CompanyPartners.tsx`, `src/components/DocumentationFilesTab.tsx` (`TechnicalEvidence`), `src/screens/ContractsScreen.tsx`

(Relativos a `apps/tenders/`.)

## Critérios de Aceite

- Titular sem um obrigatório da empresa (ou pessoal, se não for sócio) fica na tela de cadastro até anexar; ao anexar, entra.
- Não é possível criar dependente sem os documentos obrigatórios dele; o dependente entra sem bloqueio.
- Documento obrigatório vencido bloqueia só o usuário dono dele.
- Dependente não consegue, pela API, alterar documento da empresa ou de outra pessoa.
- Documentos anexados na ficha aparecem na lista geral com o nome da pessoa e o grupo Pessoais.
- Atestados guardados nos documentos da empresa; sem vínculo com contratos.

## Perguntas Para o Planejamento

Nenhuma pendente.

## Instruções Para /planejar

- Usar esta task como especificação de entrada.
- Ler `AGENT.md` e `CLAUDE.md`.
- Inspecionar arquivos citados antes de propor alterações.
- Gerar plano em `.plans/`.
- Não implementar código durante o planejamento.
- Não assumir staging ou PR.
