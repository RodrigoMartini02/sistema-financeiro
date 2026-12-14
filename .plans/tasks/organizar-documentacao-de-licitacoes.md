# Task: Organizar documentos de habilitação, declarações e propostas

## Contexto

O módulo de Licitações reúne Proposta de preço, Documentos de habilitação, Declarações e Sanções em Documentação. Os anexos pessoais são gerenciados em Configurações → Usuários. A aplicação já tem tipos de documento, leitura de datas para certidões compatíveis, controle de prazos e vínculo de documentos a propostas.

## Problema

A aba de habilitação exibe uma fileira de filtros por situação e um botão de avanço para uma aba que já está acessível pela navegação principal. Alguns tipos atuais agrupam documentos diferentes, como contrato social e alterações ou balanço e demonstrações contábeis. A aba Declarações usa um tipo genérico. A lista aprovada precisa de tipos individuais para acomodar arquivos e validades diferentes.

## Objetivo

Simplificar a aba Documentos de habilitação, completar os tipos disponíveis, organizar os atestados com seus contratos comprobatórios e associar as versões original e readequada à mesma proposta de preço.

## Escopo

### Dentro do escopo

- Remover da aba Documentos de habilitação os filtros Todos, Válido, Vencendo, Vencido, Revisar em breve, Revisão atrasada, Revisão programada e Sem validade. Remover também o botão Continuar para declarações.
- Manter a busca, o seletor de categoria, o botão Adicionar documento e as colunas de situação e prazo.
- Completar o catálogo com os tipos abaixo. Reaproveitar os tipos existentes que já representam o mesmo documento. Cada tipo funciona como opção de cadastro e o usuário fornece o arquivo quando precisar. A instalação do catálogo cria somente os tipos.
- Permitir vários atestados de capacidade técnica e vincular a cada atestado seu contrato comprobatório, quando fornecido pelo usuário.
- Organizar Proposta de Preço e Proposta de Preço Readequada como versões da mesma proposta. Preservar o conteúdo da versão original ao cadastrar a readequada.

#### Documentos de habilitação

1. Documentos da empresa
   - Cartão CNPJ
   - Inscrição Estadual
   - Inscrição Municipal
   - Comprovante de Cadastro de Contribuinte
   - Alvará de Funcionamento
   - Certificado de Registro do INPI
2. Documentos societários da empresa
   - Contrato Social
   - Alteração Contratual
   - Contrato Social Consolidado
   - Certidão Simplificada
   - Certidão Específica
   - Documento de Identificação do Sócio
   - CPF do Sócio
   - Documento de Identificação do Administrador
3. Habilitação fiscal e trabalhista
   - Certidão Negativa de Débitos Federais
   - Certidão Negativa de Débitos Estaduais
   - Certidão Negativa de Débitos Municipais
   - Certificado de Regularidade do FGTS (CRF)
   - Certidão Negativa de Débitos Trabalhistas (CNDT)
   - Certidão Negativa Correcional da CGU (CEIS, CNEP e CEPIM)
4. Habilitação econômico-financeira
   - Certidão Negativa de Falência
   - Balanço Patrimonial
   - Demonstração do Resultado do Exercício (DRE)
   - Demonstração Contábil
   - Escrituração Contábil Digital (ECD/SPED Contábil)
   - Recibo de Entrega da ECD
   - Termo de Abertura e Encerramento da ECD
   - Demonstrativo de Coeficientes de Análise
5. Habilitação técnica
   - Atestado de Capacidade Técnica
   - Contrato vinculado ao Atestado de Capacidade Técnica

#### Configurações → Usuários

Na ficha do procurador, disponibilizar os tipos Procuração, Documento de Identificação do Procurador e CPF do Procurador. Usar a ficha e os tipos pessoais existentes quando equivalentes.

#### Declarações

- Declaração Conjunta
- Declaração de Isenção Tributária
- Declaração de Atendimento aos Índices Econômico-Financeiros
- Declaração de Atendimento às Especificações Técnicas e Submissão à Prova de Conceito
- Declaração de Cumprimento dos Requisitos de Habilitação
- Declaração de Não Emprego de Menores
- Declaração de Indicação do Preposto ou Responsável Técnico

Cada declaração tem seu próprio tipo. A pessoa pode anexar o modelo que atende ao edital e informar a validade aplicável ao arquivo.

### Fora do escopo inicial

- Ficha Cadastral do Fornecedor. Retomar a discussão sobre onde e como oferecê-la em uma etapa futura.
- Revisão da finalidade e do funcionamento da aba Sanções. A certidão correcional entra como tipo de arquivo em habilitação.
- Fornecimento de modelos, criação de registros de documentos sem arquivo e anexação automática de arquivos.
- Emissão ou renovação automática de certidões e geração de PDFs.

## Impacto Previsto

### Frontend

- Ajustar controles de habilitação e apresentar o catálogo nos formulários e nas abas correspondentes.
- Disponibilizar o vínculo entre atestado e contrato e o acesso às versões da proposta de preço.

### Backend

- Atualizar o catálogo e as validações por tipo e titularidade. Conferir os consumidores que usam os tipos em prazos, leitura de certidões, declarações e seleção de documentos em propostas.
- Avaliar a persistência e as validações do vínculo entre documentos e entre versões de propostas.

### Banco de Dados

- O catálogo hoje é definido na aplicação. O planejamento deve verificar a compatibilidade dos identificadores gravados e se os vínculos entre atestado e contrato e entre versões de propostas exigem alteração de schema. A revisão atual de rascunho deve ser considerada nessa análise.
- Preservar os documentos e rascunhos existentes, incluindo datas, anexos, referências e vínculos. Definir o tratamento dos tipos antigos que hoje agrupam mais de um documento.

### Infra/Deploy

- Sem impacto de infra identificado inicialmente. A publicação no Render exige autorização explícita.

## Segurança e Dados

- Validar a conta autenticada e a permissão em operações sobre documentos, anexos pessoais, atestados e propostas. Os vínculos devem aceitar apenas registros da mesma conta.
- Proteger os arquivos de identificação e CPF e manter o padrão de acesso privado aos anexos.
- Solicitar confirmação explícita antes de executar migrations. Manter o `.env` intacto.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/screens/DocumentationScreen.tsx`
- `apps/tenders/web/src/components/DocumentationFilesTab.tsx`
- `apps/tenders/web/src/components/DocumentFormDialog.tsx`
- `apps/tenders/web/src/components/settings/PersonalDocuments.tsx`
- `apps/tenders/web/src/components/ProposalDraftsTab.tsx`
- `apps/tenders/api/src/domains.ts`
- `apps/tenders/api/src/services/vaultDocuments.ts`
- `apps/tenders/api/src/services/proposalDrafts.ts`
- `apps/tenders/api/src/db/schema.ts`, caso o planejamento identifique necessidade de persistência adicional.

## Critérios de Aceite

1. A aba Documentos de habilitação exibe busca, categoria, inclusão, situação e prazo. A fileira dos oito filtros por situação e o botão Continuar para declarações estão ausentes.
2. Cada tipo listado pode ser escolhido na área definida nesta task. Tipos equivalentes existentes são reaproveitados. Uma conta sem anexos começa com o catálogo disponível e zero documentos cadastrados.
3. Identificação e CPF do sócio e identificação do administrador aparecem na classificação societária da empresa. Os documentos do procurador são cadastrados em sua ficha de Usuários, conforme as permissões da conta.
4. É possível cadastrar dois ou mais atestados e consultar o contrato comprobatório vinculado a cada um.
5. As sete declarações estão disponíveis individualmente na aba Declarações. Arquivos de tipos diferentes podem ter datas de validade próprias.
6. A proposta original e a proposta readequada podem ser consultadas como versões da mesma proposta. A segunda versão preserva integralmente a primeira.
7. Os documentos e propostas já registrados continuam acessíveis e mantêm seus anexos, prazos e vínculos.

## Perguntas Para o Planejamento

1. Quais tipos existentes correspondem diretamente à lista e como manter pesquisáveis os documentos gravados com tipos que hoje agrupam vários itens?
2. Qual a forma mais simples de persistir e validar o vínculo entre um atestado e seu contrato comprobatório?
3. Como persistir a proposta original e a readequada considerando o controle atual de revisão do rascunho e os vínculos com edital, itens e documentos?

## Instruções Para /planejar

- Usar esta task como especificação de entrada e ler `AGENT.md` e `CLAUDE.md`.
- Inspecionar os arquivos citados antes de propor alterações e gerar o plano em `.plans/`.
- Reservar a alteração de código para `/implementar`, após a aprovação do plano. O fluxo do projeto segue sem staging ou PR.
