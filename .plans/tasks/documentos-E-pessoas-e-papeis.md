# Task: Documentos E — pessoas e papéis (só "Representante"; colaborador vira dependente)

Índice e diretrizes: [documentos-00-indice.md](documentos-00-indice.md).

## Contexto

A ficha da pessoa tem caixas de "Papéis na empresa" (Representante legal, Procurador, Responsável técnico, Preposto; sócios vêm da Receita). Elas definem quem assina propostas e declarações e preenchem variáveis dos modelos (`extra.agent`, `extra.attorney`, `extra.technical`). O papel de quem não é titular se chama `COLABORADOR` no código e no banco (cerca de 75 ocorrências em ~29 arquivos, inclusive a view `licitacoes.usuario_com_acesso` da 0006).

## Problema

Papéis demais para o uso real, e o termo "colaborador" não é o que o negócio usa: quem não é titular é **dependente**.

## Objetivo

Ficha da pessoa com uma única marcação **Representante**; termo "dependente" em todo o sistema.

## Escopo

### Dentro do escopo

- Tirar as caixas de "Papéis na empresa"; deixar só **Representante**. Sócios continuam vindo da Receita.
- Quem assina: sócio-administrador ou quem estiver marcado como Representante.
- Remover as variáveis `extra.agent` (preposto), `extra.attorney` (procurador) e `extra.technical` (responsável técnico) e conferir os modelos iniciais do sistema. Manter `signer.*` e `partner.*`.
- Trocar "colaborador" por "dependente" no código, telas, mensagens e testes.
- Trocar o valor gravado do papel (`COLABORADOR` → `DEPENDENTE`), inclusive a view `usuario_com_acesso`, por migration.

### Fora do escopo inicial

Documentos na ficha e obrigatórios (task F). A palavra "contador" que aparece como profissão na leitura do contrato social (`partnerImport.ts`) fica.

## Impacto Previsto

### Frontend

Ficha da pessoa, Dependentes, telas de bloqueio, mensagens de acesso.

### Backend

Acesso, login, equipe, cofre, notificações, variáveis dos modelos.

### Banco de Dados

Migration do papel e da view. Banco limpo, sem conversão de dados relevante. Aplicar só com confirmação.

### Infra/Deploy

Migration e código precisam ser compatíveis na ordem de publicação; definir no plano.

## Segurança e Dados

Autorização por papel (titular × dependente) não pode mudar de comportamento com a troca de nome.

## Arquivos Provavelmente Afetados

- API: `src/domains.ts` (`PERSON_ROLES`, `TENDER_ROLES`), `src/services/documentFields.ts`, `src/services/documentStudio.ts`, `src/services/access.ts`, `src/middleware/tenderAccess.ts`, `src/services/team.ts`, `src/routes/team.ts`, `src/services/accountMemberCreation.ts`, `src/services/dependents.ts`, `src/services/vaultPeople.ts`, `src/services/vaultDocuments.ts`, `src/collector/documentNotifications.ts`, `src/db/schema.ts`, `src/db/identity.ts`, nova migration
- Web: `src/components/PersonFormDialog.tsx`, `src/components/settings/DependentsSection.tsx`, `src/components/settings/CompanyPartners.tsx`, `src/hooks/useTeamAccess.ts`, `src/hooks/useTenderAccess.ts`, `src/screens/GateScreens.tsx`, `src/utils/gateState.ts`, `src/types.ts`

(Relativos a `apps/tenders/`. Lista completa de "colaborador" a levantar no plano.)

## Critérios de Aceite

- Ficha da pessoa com só a marcação Representante.
- Documentos gerados com assinante correto (sócio-administrador ou Representante).
- Nenhuma ocorrência de "colaborador" em Licitações (código, telas, testes); papel gravado como `DEPENDENTE`.
- Testes e builds passam.

## Perguntas Para o Planejamento

Nenhuma pendente.

## Instruções Para /planejar

- Usar esta task como especificação de entrada.
- Ler `AGENT.md` e `CLAUDE.md`.
- Inspecionar arquivos citados antes de propor alterações.
- Gerar plano em `.plans/`.
- Não implementar código durante o planejamento.
- Não assumir staging ou PR.
