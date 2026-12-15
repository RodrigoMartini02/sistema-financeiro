# Task: Unificar cadastro, login e documentos de dependentes

## Contexto

Em Licitações, Configurações reúne as abas Dados da empresa e Dependentes. A grade de dependentes abre uma ficha de consulta e distribui a edição, a gestão de acesso e os documentos por outros modais. A razão social, o CNPJ e o endereço da sede já têm campos no cadastro da empresa. Para a futura geração de procurações, faltam dados de qualificação e endereço nas fichas dos dependentes.

## Problema

A grade exige rolagem horizontal e apresenta filtros e ações que foram retirados do esboço aprovado. Para completar uma única ficha, o titular precisa alternar entre telas. RG, qualificação civil e endereço residencial ainda não podem ser registrados nessa ficha.

## Objetivo

Editar a ficha, definir os dados de login e gerenciar os documentos pessoais no mesmo modal usado para cadastrar um dependente. Acessar o modal pelo clique na linha inteira de uma grade compacta.

## Escopo

### Dentro do escopo

- Ampliar Configurações em telas maiores e adaptar o conteúdo às telas estreitas. A grade deve caber sem rolagem horizontal e o conteúdo longo do formulário deve rolar dentro do modal.
- Na aba Dependentes, deixar o botão “Adicionar dependente” e as colunas “Dependente”, “Papel na empresa” e “Validade da procuração”. Exibir nome e e-mail na primeira coluna. Remover busca de dependente, filtros de papéis e acessos, colunas de documentos e acesso e ações separadas na linha.
- Abrir o mesmo formulário centralizado ao cadastrar ou selecionar um dependente. Organizar o formulário nas seções Dados pessoais, Dados de login, Papéis na empresa, Endereço residencial e Documentos pessoais.
- Em Dados pessoais, reunir nome completo, CPF, telefone, RG, órgão expedidor, UF de emissão, nacionalidade, estado civil e profissão. Em Papéis na empresa, manter a seleção de múltiplos papéis e retirar o campo “Cargo” desse fluxo. Quem pode assinar pela empresa é identificado na própria ficha pelo papel “Representante legal”.
- Em Dados de login, reunir e-mail de login e senha. No cadastro, usar “Senha inicial” e criar o acesso ao salvar. Na edição, usar “Nova senha” opcional quando já houver login. Permitir que um dependente antigo sem acesso receba seu primeiro login ao definir a senha no mesmo formulário, preservando a ficha e seus anexos.
- Em Endereço residencial, oferecer CEP, logradouro, número, complemento, bairro, município e UF.
- Em Documentos pessoais, selecionar e anexar arquivos no próprio formulário, incluindo RG ou CNH e procuração. Permitir abrir e remover anexos da ficha no mesmo modal. Usar a validade já registrada no documento para a coluna “Validade da procuração” e exibir “—” quando não houver data disponível.
- Usar os campos existentes na aba Dados da empresa para razão social, CNPJ e endereço da sede. A qualificação do representante fica na ficha do dependente.

### Fora do escopo inicial

- Gerar procurações ou criar um formulário de emissão com poderes concedidos, local, data de assinatura e outros dados próprios de cada procuração.
- Criar vínculos com editais ou contratos e redesenhar as demais seções de Configurações.

## Impacto Previsto

### Frontend

- Ajustar a largura de Configurações e simplificar a grade e os fluxos de cadastro e edição de Dependentes.
- Consolidar as seções da ficha, os dados de login e as ações de documentos no mesmo modal.

### Backend

- Estender a leitura, a validação e a gravação dos dados do dependente. Reaproveitar as operações de acesso e de documentos pessoais da conta e verificar a consistência do salvamento quando houver arquivos.
- Disponibilizar à grade a validade registrada na procuração associada ao dependente.

### Banco de Dados

- Prever alteração aditiva para persistir a qualificação e o endereço residencial na ficha. O planejamento deve definir a estrutura e a compatibilidade com fichas já cadastradas.
- A validade pertence ao registro de documento vinculado à ficha. Preservar os anexos, vínculos e acessos já cadastrados.

### Infra/Deploy

- Sem impacto de infra/deploy identificado inicialmente.

## Segurança e Dados

- Restringir cadastro, alteração de credenciais e operações com documentos às permissões existentes e à conta de Licitações autorizada.
- Proteger CPF, RG, endereço e documentos pessoais. Usar o armazenamento privado existente e links de curta duração para abertura de arquivos.
- Usar o fluxo existente de validação e armazenamento seguro de senhas. Proteger credenciais de respostas e logs.
- Executar migrations somente após confirmação explícita. Preservar os arquivos `.env`.

## Arquivos Provavelmente Afetados

- Interface de Configurações e Dependentes em `apps/tenders/web/src/components/settings/SettingsModal.tsx`, `apps/tenders/web/src/components/settings/DependentsSection.tsx` e `apps/tenders/web/src/components/PersonFormDialog.tsx`.
- Fluxos atuais de acesso e anexos em `apps/tenders/web/src/components/settings/MemberFormDialog.tsx` e `apps/tenders/web/src/components/settings/ProfilePersonDocumentsDialog.tsx`.
- Tipos e comunicação com a API em `apps/tenders/web/src/types.ts` e `apps/tenders/web/src/services/vaultService.ts`.
- Rotas, validação e persistência em `apps/tenders/api/src/routes/vault.ts`, `apps/tenders/api/src/routes/team.ts`, `apps/tenders/api/src/services/vaultInput.ts`, `apps/tenders/api/src/services/vaultPeople.ts`, `apps/tenders/api/src/services/team.ts` e `apps/tenders/api/src/db/schema.ts`.

## Critérios de Aceite

- Configurações apresenta as três colunas aprovadas sem rolagem horizontal, filtros ou botões dentro da linha. A linha inteira abre a edição com mouse e teclado.
- O cadastro e a edição usam o mesmo modal com todas as seções previstas. Em tela estreita, o conteúdo e os botões de salvar e cancelar ficam acessíveis.
- Os campos de qualificação e endereço salvos são recuperados ao reabrir a ficha. Dependentes antigos continuam editáveis.
- O titular consegue cadastrar um dependente com login, conceder o primeiro acesso a uma ficha existente e salvar uma edição sem trocar a senha de um login já ativo. Os vínculos existentes são preservados e a operação evita duplicar fichas ou usuários.
- O titular consegue anexar, abrir e remover documentos pessoais a partir da ficha. A coluna mostra a validade do registro associado ou “—” quando o documento não tem validade registrada.
- O papel “Representante legal” identifica o dependente que pode ser escolhido para assinar pela empresa futuramente.

## Perguntas Para o Planejamento

- Como aproveitar as operações atuais para salvar a ficha, o acesso e os anexos com recuperação segura em caso de falha parcial?
- Qual critério selecionar quando uma ficha tiver mais de uma procuração cadastrada?
- Como apresentar e editar fichas de titular, de dependentes com login ou sem login e de membros antigos sem ficha, respeitando as permissões atuais?

## Instruções Para /planejar

- Usar esta task como especificação de entrada.
- Ler `AGENT.md` e `CLAUDE.md` e inspecionar os arquivos citados antes de propor alterações.
- Gerar o plano em `.plans/` e submetê-lo à aprovação antes de implementar.
- Seguir o fluxo local do projeto.
