# Plano: ficha só com os documentos principais

## Origem

- Task/arquivo de origem: pedido no chat em 25/12/2026, com a captura da ficha ("elimina os demais docs e deixamos só os principais")
- Classificação: `fullstack` + `database` (migration não destrutiva) + `documentação`
- Aprovado em 25/12/2026 com as decisões:
  - ficam Documento pessoal (todos) e Procuração (só Representante sem ser sócio-administrador);
  - saem Vínculo com a empresa, Certificação e as linhas "Outro arquivo · …";
  - os dois tipos são arquivados, sem apagar arquivos.
- Substitui a opção do botão "Adicionar documento" na ficha, que não chegou a ser salva.

## Resumo

A ficha da pessoa passa a mostrar só o que ela precisa ter: Documento pessoal sempre e Procuração quando a pessoa é Representante sem ser sócio-administrador. Vínculo com a empresa e Certificação deixam de ser tipos padrão e viram tipos arquivados em cada conta. Os arquivos já anexados continuam abrindo. As linhas "Outro arquivo · …" saem.

## Escopo

### Dentro do escopo

- **Tipos padrão** (`apps/tenders/api/src/domains.ts`, `SYSTEM_DOCUMENT_TYPES`): de 9 para 7, sem `VINCULO_EMPRESA` e `CERTIFICACAO`.
- **Migration `0039_archive_optional_personal_types.sql`:** em todas as contas, `VINCULO_EMPRESA` e `CERTIFICACAO` ficam com `sistema = false` e `arquivado_em = now()` (mantém a data se já estiver arquivado), e `atualizado_em = now()`.
  - Não apaga tipo nem documento; a FK `documento (conta_id, tipo)` continua valendo.
  - Efeito: os dois deixam de ser oferecidos para anexos novos (`requireActiveType` recusa tipo arquivado).
  - Em Configurações → Tipos de documento aparecem como "Arquivado"; o titular pode reativá-los como tipo da conta.
- **Grade da ficha** (`DocumentationFilesTab`, `section="personal"`), usada na ficha (`PersonFormDialog`) e no editor do sócio (`CompanyPartners`):
  - saem as linhas "Outro arquivo · …";
  - linhas vazias só para os obrigatórios da pessoa (`personRequiredDocumentTypes(roles)`): Documento pessoal sempre; Procuração só se `needsPowerOfAttorney(roles)`;
  - a grade recebe os papéis atuais do formulário, para a linha da Procuração aparecer ao marcar Representante:
    - na ficha, `values.roles`;
    - no editor do sócio, `rolesFor(...)` com a qualificação e o Representante escolhidos;
  - arquivos já anexados continuam como linhas, de qualquer tipo pessoal, inclusive dos dois arquivados e a Procuração de quem deixou de ser Representante.
- **Testes:** atualizar os que contam 9 tipos padrão ou usam os dois tipos (`documentCatalog.test.ts`, `services/documentGroups.test.ts` e os demais que aparecerem); novos testes da grade (sem "Outro arquivo"; Procuração só para Representante sem ser sócio-administrador; arquivo de tipo arquivado continua visível).
- **README de Licitações:** lista dos tipos padrão (seção em `apps/tenders/api/README.md`, perto da linha 790) e o registro da `0039` com a ordem de aplicação.

### Fora do escopo

- Documentos da empresa (Cartão CNPJ, Contrato Social, Alteração contratual, Balanço, Atestado).
- Apagar arquivos, tipos ou documentos já gravados.
- A regra dos obrigatórios (`services/requiredDocuments.ts` já exige só Documento pessoal e Procuração).
- Trocar o tipo de um arquivo já salvo (o formulário não permite; quem quiser reclassifica excluindo e anexando de novo).
- O plano do CEP (`.plans/cep-preenche-endereco.md`), que vem em commit próprio.

## Leitura de Contexto

- `domains.ts:231-241`: `SYSTEM_DOCUMENT_TYPES`; `:305-317`: obrigatórios (`personRequiredDocumentTypes`, `needsPowerOfAttorney`).
- `services/documentTypes.ts`:
  - `seedDocumentTypes` regrava os tipos padrão com `sistema = true` e `arquivado_em = NULL`;
  - `listDocumentTypes` chama o seed quando a conta tem menos tipos padrão que `SYSTEM_DOCUMENT_TYPES.length`;
  - `archiveDocumentType` e `updateDocumentType` recusam tipo de sistema (409).
- `migrations/0035_document_groups.sql`: gravou os 9 tipos padrão em cada conta (`licitacoes.tipo_documento`, PK `conta_id, codigo`).
- `web/src/components/DocumentationFilesTab.tsx:150-178`: linhas de arquivos, rascunhos, linha vazia por tipo ativo sem arquivo e "Outro arquivo" por tipo com arquivo (só na ficha); `sectionAccepts` aceita tipo arquivado, então arquivos dos dois continuam aparecendo.
- `web/src/components/PersonFormDialog.tsx:258-270` e `settings/CompanyPartners.tsx:122-188`: de onde vêm os papéis.
- `web/src/components/settings/DocumentTypesSettings.tsx:164-179`: tipo de sistema mostra "Padrão" e não tem ações; tipo comum arquivado mostra "Arquivado" e "Reativar".
- `services/vaultDocuments.ts` (`updateDocument`): "Trocar arquivo" substitui o arquivo; a via anterior só fica no histórico quando já foi usada numa proposta, preparação ou documento emitido.

## Impacto por Área

### Frontend

Grade da ficha e do editor do sócio sem as linhas extras e com a Procuração condicionada aos papéis.

### Backend

Lista de tipos padrão com 7 itens.

### Banco de Dados

Migration `0039`, não destrutiva (dois `UPDATE` de marcação por código, em todas as contas).

### Infra/Deploy

Deploy normal da API e do web de Licitações; depois, a `0039` em produção com confirmação explícita.

## Arquivos Provavelmente Afetados

- `apps/tenders/api/src/domains.ts`
- `apps/tenders/api/migrations/0039_archive_optional_personal_types.sql` (novo)
- `apps/tenders/api/README.md`
- `apps/tenders/api/src/documentCatalog.test.ts`, `apps/tenders/api/src/services/documentGroups.test.ts` e outros testes que contarem os tipos padrão
- `apps/tenders/web/src/components/DocumentationFilesTab.tsx` e `DocumentationFilesTab.test.ts`
- `apps/tenders/web/src/components/PersonFormDialog.tsx`
- `apps/tenders/web/src/components/settings/CompanyPartners.tsx`

## Estratégia de Implementação

1. Tirar os dois tipos de `SYSTEM_DOCUMENT_TYPES` e ajustar os testes da API que dependem da lista.
2. Escrever a `0039`, no formato das anteriores:
   - cabeçalho com o objetivo, "não destrutiva" e a ordem (depois do deploy);
   - os comandos do runner para local e produção;
   - o aviso de confirmação;
   - sem BEGIN/COMMIT.
3. Na grade, aceitar na prop `person` os tipos obrigatórios da pessoa (ou os papéis) e criar linha vazia só para eles; tirar o laço do "Outro arquivo".
4. Passar os papéis atuais a partir da ficha e do editor do sócio.
5. Atualizar e criar os testes da grade; atualizar o README.

## Segurança, Dados e Multi-Tenant

- A migration só marca tipos; nenhum documento muda de conta, de pessoa ou de tipo, e nada é apagado.
- A API segue recusando anexo em tipo arquivado e conferindo a conta e a ficha (regra do dependente, item 5 da auditoria).
- Sem mudança nas permissões.

## Validações Necessárias

- `npm run typecheck` (só o erro conhecido de `logger.ts:71`)
- `npm test` na raiz e `npm test --workspace apps/tenders/web`
- `npm --prefix apps/tenders/api test` e `npm --prefix apps/tenders/api run build`
- `npm run build:tenders`
- Testes de banco de Licitações (cofre, rotas, tipos de documento), depois de aplicar a `0039` no banco local; a aplicação e os testes só com confirmação explícita.

## Testes Recomendados

- Grade da ficha:
  - sem "Outro arquivo";
  - linha vazia de Documento pessoal sempre;
  - Procuração só com Representante sem ser sócio-administrador;
  - arquivo de tipo arquivado continua listado.
- Catálogo: 7 tipos padrão; conta com os dois tipos arquivados não dispara o seed de novo.
- Teste visual local:
  - ficha com e sem Representante (marcar e desmarcar);
  - dependente novo (rascunhos);
  - editor do sócio;
  - Configurações → Tipos de documento com os dois "Arquivado";
  - modo escuro e largura estreita.

## Riscos e Pontos de Atenção

- **Ordem:** aplicar a `0039` **depois** do deploy. O código atual, ao ver menos de 9 tipos padrão, regrava os 9 com `sistema = true` e `arquivado_em = NULL`, desfazendo a migration.
- Entre o deploy e a `0039`, os dois tipos ainda aparecem na escolha de tipo da Habilitação (inofensivo).
- Quem precisar de um segundo arquivo do mesmo tipo na ficha passa a usar Documentos → Habilitação.

## Perguntas em Aberto

Nenhuma.

## Critérios de Aceite

- A ficha e o editor do sócio mostram só Documento pessoal e, quando a pessoa é Representante sem ser sócio-administrador, Procuração, além dos arquivos já anexados.
- Não há mais linhas "Outro arquivo · …".
- Depois da `0039`, Vínculo com a empresa e Certificação não são oferecidos para anexos novos, e os arquivos antigos continuam abrindo.
- Validações e testes passam; o teste visual não mostra quebra de layout.

## Instruções Para /implementar

- Fazer este plano antes do CEP; cada um com o seu commit.
- Não aplicar a `0039` em nenhum banco sem confirmação explícita; no local, pedir antes de rodar os testes de banco.
- Em produção, a `0039` só depois do deploy, com confirmação.
