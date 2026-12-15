# Task: Reorganizar o catálogo de documentos de Licitações

## Contexto

Licitações já tem um catálogo de tipos, uma grade de documentos, arquivos nos perfis de dependentes, propostas com versão readequada e vínculos entre atestados e contratos anexados ao cofre. O catálogo atual distribui esses documentos de forma diferente da organização definida com o usuário. O item sobre a Ficha Cadastral do Fornecedor, adiado na task anterior, agora tem destino definido na seção Proposta de Preço.

## Problema

O usuário precisa localizar cada documento pela sua finalidade, pelo perfil a que pertence ou pelo exercício contábil. Documentos relacionados, como o contrato social e suas alterações, aparecem como entradas avulsas. Um contrato usado em um atestado deve poder ser selecionado no cadastro de contratos. O modal de anexos também tem ícones de calendário fora dos campos, e a leitura automática de datas cobre apenas alguns tipos de certidão.

## Objetivo

Reorganizar o catálogo em uma única revisão de classificações e tipos, preservar os arquivos existentes e adequar os fluxos de cadastro, vínculo e controle de prazos aos locais definidos abaixo.

## Escopo

### Dentro do escopo

- Atualizar e ordenar os tipos conforme o catálogo desta task. Reaproveitar os tipos equivalentes e incluir as duas novas declarações e a Ficha Cadastral do Fornecedor.
- Mostrar Contrato Social e Alterações em uma única entrada. Identificar os arquivos como contrato original, alteração ou consolidado e permitir várias alterações na mesma entrada.
- Mover os dados societários e a habilitação econômico-financeira para o perfil da empresa. Na habilitação econômico-financeira, oferecer a subcategoria Ano e a ação Adicionar ano. Organizar os arquivos contábeis por exercício, do mais recente ao mais antigo, com controle do ano vigente. A Certidão Negativa de Falência fica no bloco principal com validade própria.
- Disponibilizar Documento Pessoal e Procuração no perfil do usuário, com campo de validade para a procuração.
- Unificar contratos e habilitação técnica na tela Contratos. Aproveitar os contratos públicos da base, permitir o anexo de contratos próprios ausentes e vincular um contrato cadastrado a um atestado. Preservar os contratos e vínculos existentes no cofre.
- Disponibilizar a Ficha Cadastral do Fornecedor como item próprio em Proposta de Preço. Apresentar a proposta original e a readequada como versões relacionadas.
- Retirar Sanções do catálogo de classificações e apresentar a Certidão Negativa Correcional da CGU em Cadastros, licenças e certidões.
- Alinhar os campos de emissão e validade no modal de anexar documentos, com os calendários dentro dos campos, à direita.
- Sugerir as datas lidas no arquivo nos tipos suportados e permitir conferência manual. Usar a validade expressa quando houver. Para uma certidão sem validade expressa, sugerir a revisão interna em 60 dias a partir da emissão confirmada. Quando a emissão estiver ausente ou ilegível, pedir o preenchimento antes de calcular. Na proposta, considerar a antiguidade exigida pelo edital.

### Catálogo definido

#### 1. Dados societários — perfil da empresa

- A. Contrato Social e Alterações
- B. CPF do Sócio
- C. Documento de Identificação do Administrador
- D. Documento de Identificação do Sócio

#### 2. Cadastros, licenças e certidões

- A. Alvará de Funcionamento ou Autorização para Exercício da Atividade
- B. Cartão CNPJ
- C. Certidão de Regularidade Fiscal Estadual
- D. Certidão de Regularidade Fiscal Federal
- E. Certidão de Regularidade Fiscal Municipal
- F. Certidão Específica da Junta Comercial
- G. Certidão Negativa Correcional da CGU
- H. Certidão Negativa de Débitos Trabalhistas
- I. Certidão Simplificada da Junta Comercial
- J. Certificado de Registro de Programa de Computador no INPI
- K. Certificado de Regularidade do FGTS
- L. Inscrição Estadual
- M. Inscrição Municipal

#### 3. Habilitação econômico-financeira — perfil da empresa

- A. Balanço Patrimonial
- B. Certidão Negativa de Falência
- C. Demais Demonstrações Contábeis
- D. Demonstração do Resultado do Exercício
- E. Demonstrativo de Coeficientes e Índices Econômico-Financeiros
- F. Escrituração Contábil Digital
- G. Recibo de Entrega da ECD
- H. Termos de Abertura e Encerramento da ECD

#### 4. Contratos e habilitação técnica — tela Contratos

- A. Atestado de Capacidade Técnica
- B. Contratos da Própria Empresa
- C. Contratos Públicos

#### 5. Documentos pessoais — perfil do usuário

- A. Documento Pessoal
- B. Procuração

#### 6. Declarações

- A. Declaração Conjunta
- B. Declaração de Atendimento aos Índices Econômico-Financeiros
- C. Declaração de Atendimento às Especificações Técnicas e Submissão à Prova de Conceito
- D. Declaração de Cumprimento da Reserva de Cargos para Pessoas com Deficiência e Reabilitados da Previdência Social
- E. Declaração de Cumprimento dos Requisitos de Habilitação
- F. Declaração de Inclusão dos Custos Trabalhistas na Proposta
- G. Declaração de Indicação do Preposto ou Responsável Técnico
- H. Declaração de Isenção Tributária
- I. Declaração de Não Emprego de Menores

#### 7. Proposta de Preço

- A. Ficha Cadastral do Fornecedor
- B. Proposta de Preço
- C. Proposta de Preço Readequada

### Fora do escopo inicial

- Ajuste da largura do menu Serviços no site público e configuração do código de confirmação de troca de e-mail. São pendências independentes da Documentação.
- Geração de fichas ou modelos em PDF, emissão automática de certidões e envio de documentos ao portal do órgão.

## Impacto Previsto

### Frontend

- Atualizar grades, filtros por categoria, tipos disponíveis para anexar, modal de arquivos, Dados da empresa, perfil do usuário, Contratos e Proposta de Preço.

### Backend

- Atualizar a definição de tipos e validar a vinculação de documentos aos perfis, aos exercícios, a contratos e a propostas. Reusar armazenamento, histórico e notificações de prazo.

### Banco de Dados

- Avaliar a necessidade de guardar o exercício e de vincular atestados a contratos públicos ou próprios. Verificar a compatibilidade dos identificadores existentes, dos anexos anteriores e das versões já selecionadas em propostas.

### Infra/Deploy

- Sem impacto de infra/deploy identificado inicialmente. Os arquivos privados usam o armazenamento existente da API de Licitações.

## Segurança e Dados

- Validar o acesso por conta no backend para arquivos privados, perfis e vínculos. Preservar o acesso autorizado dos dependentes e a abertura de arquivos por links assinados de curta duração.
- Preservar metadados, versões, prazos já registrados e vínculos existentes. Evitar reenvio ou duplicação do arquivo ao mudar sua classificação.
- Migrations exigem confirmação explícita. Manter o `.env` intacto.

## Arquivos Provavelmente Afetados

- `apps/tenders/api/src/domains.ts`
- `apps/tenders/api/src/db/schema.ts`
- `apps/tenders/api/src/services/vaultDocuments.ts`
- `apps/tenders/api/src/routes/vault.ts`
- `apps/tenders/web/src/screens/DocumentationScreen.tsx`
- `apps/tenders/web/src/screens/ContractsScreen.tsx`
- `apps/tenders/web/src/components/DocumentationFilesTab.tsx`
- `apps/tenders/web/src/components/DocumentFormDialog.tsx`
- `apps/tenders/web/src/components/PersonFormDialog.tsx`
- `apps/tenders/web/src/components/settings/CompanyProfileSection.tsx`
- `apps/tenders/web/src/components/ProposalDraftsTab.tsx`
- `apps/tenders/web/src/utils/certificateDates.ts`

## Critérios de Aceite

- Todas as classificações e os tipos listados aparecem nos locais definidos. Arquivos existentes continuam acessíveis na nova organização.
- Contrato Social e Alterações abre uma única entrada com o contrato original, as alterações e o consolidado identificados.
- O usuário consegue adicionar dois exercícios no perfil da empresa, anexar documentos em cada ano e visualizá-los do mais recente ao mais antigo. A Certidão Negativa de Falência mantém seu prazo individual.
- Documento Pessoal e Procuração ficam acessíveis no perfil do usuário, com a validade da procuração visível.
- Um atestado pode ser vinculado a um contrato público da base ou a um contrato próprio já anexado. O arquivo fica acessível pelo vínculo.
- A seção Proposta de Preço exibe a Ficha Cadastral do Fornecedor separadamente e permite identificar a proposta original e sua versão readequada.
- Os ícones de calendário ficam dentro dos campos alinhados de emissão e validade. Uma certidão com validade expressa mantém essa data. Uma certidão sem validade expressa e com emissão confirmada recebe a sugestão de revisão de 60 dias.

## Perguntas Para o Planejamento

- Quais tipos adicionais terão leitura automática inicial, incluindo a viabilidade para Alvará de Funcionamento? Hoje a leitura cobre certidão federal, CNDT e FGTS.
- Qual apresentação da Ficha Cadastral do Fornecedor atende ao fluxo inicial com os dados da empresa e do representante? Onde anexar o modelo próprio do órgão?
- A retirada de Sanções do catálogo também deve retirar a aba e a consulta atuais? Qual é o destino dos links e do histórico se a aba sair?
- Como apresentar registros contábeis anteriores que ainda não têm exercício informado e contratos já vinculados no cofre?

## Instruções Para /planejar

- Usar esta task como especificação de entrada.
- Ler `AGENT.md` e `CLAUDE.md`.
- Inspecionar os arquivos citados antes de propor alterações.
- Gerar plano em `.plans/`.
- Reservar as alterações de código para `/implementar` após a aprovação do plano.
- Usar o fluxo local do projeto com publicação no Render após autorização explícita.
