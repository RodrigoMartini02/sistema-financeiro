# Plano: Unificar cadastro, login e documentos de dependentes

## Origem

- Task `.plans/tasks/unificar-cadastro-e-edicao-de-dependentes.md`.
- Classificação `fullstack` e `database`.
- Plano aprovado no chat em 14/12/2026.

## Resumo

Em Configurações de Licitações, o botão Adicionar dependente e a linha inteira da grade abrem o mesmo formulário. Nesse formulário o titular registra a qualificação e o endereço, administra os dados de login e anexa os documentos pessoais da ficha.

## Escopo

### Dentro do escopo

- Configurações mais larga em desktop e conteúdo adaptável a telas estreitas. Rolar verticalmente a grade e o corpo do formulário conforme necessário.
- Grade com as colunas Dependente, Papel na empresa e Validade da procuração. Mostrar nome e e-mail na primeira coluna. Retirar a busca, os filtros, os botões dentro das linhas e a abertura intermediária da ficha de consulta.
- Organizar as seções do modal de cadastro e edição na ordem abaixo.
  - Dados pessoais com nome completo, CPF, telefone, RG, órgão expedidor, UF de emissão, nacionalidade, estado civil e profissão.
  - Dados de login com e-mail e senha no mesmo grupo. Usar Senha inicial no cadastro e no primeiro acesso de uma ficha existente. Usar Nova senha opcional na edição de um login ativo. Usar o controle de visibilidade dentro do campo de senha.
  - Papéis na empresa com seleção múltipla. O papel Representante legal identifica o dependente que representa a empresa. Retirar o campo Cargo do formulário.
  - Endereço residencial com CEP, logradouro, número, complemento, bairro, município e UF.
  - Documentos pessoais com seleção do tipo e do arquivo, envio, abertura e remoção de anexos da ficha, incluindo documento de identificação e procuração.
- Dados da empresa continuam disponíveis na aba própria. Reutilizar os campos de razão social, CNPJ e endereço da sede já presentes. A qualificação do representante é registrada na ficha do dependente.

### Fora do escopo

- Geração e preenchimento dos dados próprios de uma procuração, incluindo poderes, local e data de assinatura. Esse trabalho pertence à etapa futura do modelo.
- Vínculos com editais ou contratos, ajustes nas demais seções de Configurações e alteração dos dados da empresa em produção.

## Leitura de Contexto

- O modal Configurações usa o `Drawer` compartilhado. A aba Dependentes combina o titular, os colaboradores e as fichas da conta. A grade `CompactTable` já aceita uma ação de linha por clique, Enter e Espaço.
- Atualmente a aba abre modais distintos para consulta da ficha, edição, criação ou vínculo de acesso e documentos pessoais. O quadro societário também utiliza o modal de documentos da pessoa.
- O backend de Licitações distingue a ficha pessoal, o usuário de login e os documentos que apontam para a ficha. A criação de membros já vincula o usuário à ficha e tem integração com a cobrança existente.
- A data de validade é armazenada no documento. O cofre já ordena documentos por data de emissão e identificador.

## Impacto por Área

### Frontend

- Ajustar o tamanho de Configurações para Licitações e reaproveitar os componentes compartilhados de modal, tabela, formulário e senha. Limitar mudanças de layout às telas em escopo.
- Substituir os caminhos paralelos na aba Dependentes pelo formulário único. Reaproveitar a experiência de anexos onde ela também é usada no quadro societário.

### Backend

- Estender a leitura e a validação da ficha. Consolidar no mesmo salvamento as gravações da ficha e do login quando ambos estiverem envolvidos.
- Buscar a validade da procuração por dependente junto aos dados da lista, em lote e com filtro de conta. Reaproveitar as operações existentes de anexos pessoais.

### Banco de Dados

- Criar uma migration aditiva na tabela de pessoas de Licitações para os campos de qualificação e endereço, com colunas opcionais para manter compatibilidade com fichas antigas. Preservar os papéis, dados existentes, vínculos com usuários e anexos.
- Usar a validade já registrada na tabela de documentos. A migration deve atuar na ficha pessoal, com preservação dos dados de editais e contratos.

### Infra/Deploy

- Reaproveitar a API, o armazenamento privado e a infraestrutura de Licitações. A atualização do Render segue o fluxo de aprovação de publicação do projeto.

## Arquivos Provavelmente Afetados

- Configurações e ficha em `apps/tenders/web/src/components/settings/SettingsModal.tsx`, `apps/tenders/web/src/components/settings/DependentsSection.tsx`, `apps/tenders/web/src/components/PersonFormDialog.tsx` e `apps/tenders/web/src/controls.css`.
- Fluxos existentes de acesso e anexos em `apps/tenders/web/src/components/settings/MemberFormDialog.tsx`, `apps/tenders/web/src/components/settings/OwnerProfileDialog.tsx`, `apps/tenders/web/src/components/settings/ProfilePersonDocumentsDialog.tsx` e `apps/tenders/web/src/components/settings/CompanyPartners.tsx`.
- Componentes compartilhados a reaproveitar em `apps/tenders/web/src/components/ListView.tsx`, `packages/ui/src/components/drawer.tsx`, `packages/ui/src/components/dialog.tsx` e `packages/ui/src/components/form.tsx`.
- Tipos e comunicação com a API em `apps/tenders/web/src/types.ts`, `apps/tenders/web/src/hooks/useVault.ts` e `apps/tenders/web/src/services/vaultService.ts`.
- API e persistência em `apps/tenders/api/src/routes/vault.ts`, `apps/tenders/api/src/routes/team.ts`, `apps/tenders/api/src/routes/profile.ts`, `apps/tenders/api/src/services/vaultInput.ts`, `apps/tenders/api/src/services/vaultPeople.ts`, `apps/tenders/api/src/services/team.ts`, `apps/tenders/api/src/services/documentRecency.ts` e `apps/tenders/api/src/db/schema.ts`.

## Estratégia de Implementação

1. Adicionar os campos da ficha ao schema, aos formatos de entrada e resposta da API e aos tipos do frontend. Aceitar fichas já cadastradas com campos novos vazios e atualizações parciais que preservem os valores omitidos.
2. Consolidar o salvamento de ficha e login em uma transação. Aproveitar as regras atuais de criação de membro, unicidade, vínculo, senha e sessão. O primeiro acesso de um dependente antigo deve usar o ID da ficha existente. Para membro ou titular sem ficha, o formulário deve carregar os dados já disponíveis e aproveitar a ficha correspondente quando o CPF coincidir e o vínculo for autorizado na mesma conta. Validar conflitos antes de concluir. Preservar a situação de acessos suspensos e reaproveitar os avisos atuais de cobrança quando a operação liberar um novo acesso. Na ficha do titular, apresentar o e-mail cadastrado para consulta e usar o mecanismo de troca de senha do próprio titular.
3. Reaproveitar o armazenamento privado no formulário. Enviar arquivos selecionados depois de a ficha estar gravada. Indicar quais anexos foram aceitos e quais precisam ser reenviados. Impedir envio simultâneo pelo mesmo botão e limitar a nova tentativa aos anexos ainda pendentes. Usar as operações existentes para abrir e remover arquivos.
4. Expor à grade a validade da procuração não substituída mais recente de cada ficha. Seguir a ordenação do cofre, com data de emissão decrescente e identificador decrescente no empate ou quando não houver emissão. Exibir a validade do documento selecionado ou “—” quando o documento ou a data estiver ausente.
5. Adaptar o layout e ligar a ação da linha diretamente ao modal. Manter o botão Adicionar dependente visível acima da grade. Exibir o formulário em uma coluna em telas estreitas e deixar o corpo rolável, com os controles acessíveis. Limpar estados, estilos e botões da grade que deixarem de ter uso.

## Segurança, Dados e Multi-Tenant

- Aplicar as permissões atuais de titular às rotas administrativas de fichas e membros. Resolver a conta pela sessão e validar a associação da ficha, do usuário e do documento à conta no backend.
- Usar consultas Drizzle com filtro de conta e reaproveitar as restrições e os vínculos existentes. A alteração mantém o modelo de isolamento na aplicação para a tabela atual. Validar acesso cruzado com duas contas de teste.
- Reaproveitar validação, hash e controle de sessões já usados no produto. O campo senha começa vazio na edição. Manter senha, RG, CPF e endereço fora dos logs e expor dados de ficha apenas nas rotas autorizadas.
- Usar armazenamento privado e links assinados de curta duração para arquivos. Preservar as regras atuais de remoção de documentos e objetos.

## Validações Necessárias

- Validar typecheck e build do frontend de Licitações e build e testes da API.
- Conferir navegador em desktop e mobile, incluindo teclado, foco ao fechar o modal, rolagem vertical, ausência de rolagem horizontal na grade e abertura pelo clique na linha.
- Validar a migration em PostgreSQL descartável, com registros representativos de fichas, usuários, anexos, editais e contratos, após confirmação específica do alvo. Conferir a preservação dos registros e dos vínculos existentes.

## Testes Recomendados

- Cadastrar um dependente com login e anexos, recarregar e conferir a ficha e a possibilidade de entrar.
- Dar primeiro acesso a uma ficha antiga e editar uma ficha com login ativo e senha em branco. Testar titular e membro sem ficha, conflito de CPF/e-mail e acesso suspenso.
- Validar a troca de senha conforme o fluxo existente e conferir que a senha anterior deixa de autenticar.
- Simular falha de envio de um arquivo após o salvamento da ficha, reenviar o arquivo pendente e verificar que o cadastro, o login e os anexos já enviados aparecem uma única vez.
- Conferir validade com nenhuma procuração, uma procuração com ou sem data e múltiplas procurações de datas diferentes ou empatadas. Remover um anexo e conferir a nova data exibida.
- Conferir que outro usuário ou conta sem permissão não consegue ler ou editar a ficha, alterar o login nem abrir o documento.

## Riscos e Pontos de Atenção

- Uma alteração de acesso pode passar pela sincronização de cobrança já existente. Manter o aviso nesse fluxo e validar com dados de teste.
- Fichas antigas podem existir antes do login ou sem parte dos dados. A migration e o formulário devem preservar esse cenário e permitir completar a ficha.
- A API precisa encontrar as colunas novas antes de o formulário entrar em uso em produção. Confirmar o ambiente, a execução da migration e a publicação no Render nos respectivos passos do fluxo.

## Perguntas em Aberto

- A regra de seleção da validade foi aprovada para esta etapa. A escolha manual de uma procuração específica pode ser tratada no desenho futuro da geração.

## Critérios de Aceite

- Grade de três colunas com largura ajustada, ação única por linha e entrada pelo botão Adicionar dependente.
- Cadastro e edição abrem o mesmo modal, com dados de login agrupados e documentos pessoais disponíveis dentro da ficha.
- Dados de qualificação e endereço persistem. O titular consegue criar um login, liberar o primeiro acesso de ficha antiga e editar um login existente preservando a senha quando o campo é deixado vazio.
- É possível anexar, abrir e remover documentos. A grade exibe a validade da procuração conforme a regra aprovada.
- A identidade do representante vem da ficha com papel Representante legal. Dados da empresa, fichas, usuários, anexos, editais e contratos existentes são preservados.

## Instruções Para /implementar

- Ler a task, este plano, `AGENT.md` e `CLAUDE.md` antes de editar código. Seguir o escopo aprovado em Licitações.
- Preparar a migration aditiva e confirmar o ambiente antes de executá-la. Qualquer alteração de `.env` exige confirmação explícita.
- Registrar os testes realizados e as pendências de validação para `/finalizar`. Solicitar confirmação própria para a publicação.
