# Task: Documentos B — base de tipos, validade obrigatória e situação simplificada

Índice e diretrizes: [documentos-00-indice.md](documentos-00-indice.md).

## Contexto

A migration 0031 criou tipos de documento por conta com atributos que mudam o comportamento: exige validade, validade padrão, substitui anterior, por exercício, vincula contrato, titular empresa/pessoa e link do emissor. Documentos sem validade recebem uma "data de revisão". A situação tem dez variações e os avisos saem a 30, 15, 7 e 1 dia do vencimento.

## Problema

Regras por tipo e tratamentos especiais (certidões, substituição, revisão) deixam o sistema complexo. Rodrigo quer que todo documento seja tratado igual: um arquivo com emissão e vencimento.

## Objetivo

Tipo de documento só com **nome, página e grupo**; validade obrigatória em todo documento; situação com três estados e contador de dias; um único aviso aos 5 dias.

## Escopo

### Dentro do escopo

- **Tipo de documento:** ficam `nome`, `pagina` e um novo campo **grupo** (Empresa, Certidões, Contábeis, Pessoais), escolhido no cadastro do tipo, que só organiza. Saem `exige_validade`, `validade_padrao_dias`, `substitui_anterior`, `por_exercicio`, `vincula_contrato`, `titular` e `link_emissor`.
- **Tipos padrão do sistema:** fixos, iguais para todas as contas, não editáveis nem apagáveis pelo usuário — base para a lista de obrigatórios da task F (Cartão CNPJ, Contrato Social, Alteração contratual, Balanço, Atestado de capacidade técnica, Documento pessoal, Vínculo com a empresa, Certificação, Procuração). Os demais tipos continuam livres por conta. Rever os 4 exemplos criados por conta pela 0031.
- **Validade obrigatória:** emissão e vencimento obrigatórios em todo documento. Quando o vencimento não for informado pela leitura automática, usar emissão + 60 dias (o usuário pode alterar). Sai a data de revisão (`revisar_em`/`reviewOn`).
- **Nenhum tratamento especial por tipo:** sem regras de certidão e sem substituição automática. Anexar um arquivo novo cria um documento novo; o anterior continua na lista até o usuário apagar.
- **Situação:** só **Válido**, **Vencendo** (a partir de 5 dias antes do vencimento) e **Vencido**, mais **Sem arquivo** para tipos obrigatórios sem documento. Saem revisão programada, revisar em breve, revisão atrasada, sem validade, via anterior e aguarda envio. Declarações mantêm "Assinatura registrada" e "Pendente" (marcação manual).
- **Contador de dias:** ao lado da situação nos três estados, contado a partir do dia em que o documento foi anexado até o vencimento (decrescendo dia a dia; após vencer, dias vencido).
- **Avisos:** uma única notificação 5 dias antes do vencimento (hoje `DOCUMENT_WARNING_DAYS = 30` e avisos a 30/15/7/1).
- **Leitores dos atributos removidos:** ajustar o painel de exigências do edital (IA), as regras de conferência da proposta e a preparação, que hoje leem validade, exercício, vínculo e substituição.

### Fora do escopo inicial

Colunas e visual da grade (task C), leitura automática das datas (task D), lista de obrigatórios e bloqueio (task F), vínculo atestado ↔ contrato (sai na task F, junto com a ida do atestado para os documentos da empresa).

## Impacto Previsto

### Frontend

Configurações → Tipos de documento, formulário do documento, cálculo e rótulos da situação, painel de exigências, documentos da proposta.

### Backend

Serviço de tipos, cofre (criação, edição, situação), rotina diária de avisos, regras de preparação/proposta.

### Banco de Dados

Migration: em `licitacoes.tipo_documento` remover os 7 atributos e criar `grupo`; em `licitacoes.documento` remover `revisar_em` e tornar emissão e vencimento obrigatórios; tipos padrão do sistema. Banco sem dados legados (limpo em 23/12/2026), sem conversão de dados. Aplicar só com confirmação.

### Infra/Deploy

Migration antes do deploy do código que depende dela (ou compatível nas duas ordens); definir no plano.

## Segurança e Dados

Isolamento por conta mantido nos tipos livres; tipos padrão do sistema sem dado de conta. Nunca executar migration sem confirmação. Nunca alterar `.env`.

## Arquivos Provavelmente Afetados

- API: `src/db/schema.ts`, `src/domains.ts`, `src/services/documentTypes.ts`, `src/services/documentStatus.ts`, `src/services/vaultDocuments.ts`, `src/services/vaultInput.ts`, `src/services/documentRecency.ts`, `src/services/preparationRules.ts`, `src/services/preparations.ts`, `src/services/proposalDrafts.ts`, `src/collector/documentNotifications.ts`, `src/routes/documentTypes.ts`, `src/services/documentTypesTestSupport.ts`, nova migration em `migrations/`
- Web: `src/components/settings/DocumentTypesSettings.tsx`, `src/components/DocumentFormDialog.tsx`, `src/hooks/useDocumentTypes.ts`, `src/types.ts`, `src/utils/vault.ts`, `src/utils/proposalDocuments.ts`, `src/components/ProposalDocumentsPanel.tsx`, `src/components/documents/RequirementsPanel.tsx`, `src/components/DocumentationFilesTab.tsx` (função `standing`), `src/services/proposalDraftService.ts`; base do contador em `src/utils/countdown.ts`

(Todos relativos a `apps/tenders/`.)

## Critérios de Aceite

- Cadastro de tipo só com nome, página e grupo; tipos padrão aparecem para toda conta e não podem ser editados ou apagados.
- Não é possível salvar documento sem emissão e vencimento; sem vencimento lido, o formulário sugere emissão + 60 dias.
- Situação mostra só Válido / Vencendo (≤ 5 dias) / Vencido / Sem arquivo, com contador de dias.
- Rotina diária gera um único aviso por documento, 5 dias antes do vencimento.
- Nenhum código lê os atributos removidos; testes e builds passam.

## Perguntas Para o Planejamento

- Nomes finais dos tipos padrão e em qual grupo/página cada um cai (proposta inicial na lista acima).

## Instruções Para /planejar

- Usar esta task como especificação de entrada.
- Ler `AGENT.md` e `CLAUDE.md`.
- Inspecionar arquivos citados antes de propor alterações.
- Gerar plano em `.plans/`.
- Não implementar código durante o planejamento.
- Não assumir staging ou PR.
