# Plano: Reorganizar o catálogo de documentos de Licitações

## Origem

- Task/arquivo de origem: `.plans/tasks/reorganizar-catalogo-de-documentos-de-licitacoes.md`
- Classificação: fullstack + database
- Escopo aprovado em 15/12/2026.

## Resumo

Aplicar as sete classificações da task, cadastrar os tipos que faltam e levar os documentos aos perfis e telas onde serão usados. Reutilizar o cofre de Licitações, os arquivos do R2 e o histórico existente. Acrescentar persistência para o exercício contábil e para o vínculo de atestados a contratos públicos. Ajustar o modal de anexos e usar 60 dias da emissão como sugestão de revisão interna para certidões sem validade expressa.

## Escopo

### Dentro do escopo

- Aplicar a lista e os nomes de documentos da task. Exibir as novas declarações de reserva de cargos e de inclusão dos custos trabalhistas na proposta como tipos individuais.
- Agrupar contrato social original, alterações e consolidado em uma linha. Colocar os dados societários e os documentos econômico-financeiros no perfil da empresa, com a subcategoria Ano para os arquivos contábeis.
- Exibir Documento Pessoal e Procuração no perfil do usuário, com validade da procuração e acesso pelas permissões atuais da conta.
- Centralizar contratos públicos, contratos próprios e atestados na tela Contratos e permitir vincular o atestado ao contrato já cadastrado.
- Oferecer a Ficha Cadastral do Fornecedor separadamente em Proposta de Preço, junto do fluxo atual de proposta original e readequada.
- Retirar a aba Sanções da Documentação, redirecionar seus endereços anteriores para Habilitação e apresentar a Certidão Negativa Correcional da CGU na categoria Cadastros, licenças e certidões. Preservar as consultas e o histórico registrados.
- Alinhar os campos de emissão e validade e colocar os ícones de calendário dentro deles. Reaproveitar a leitura de certidão federal, CNDT e FGTS, com conferência do usuário e preenchimento manual para os demais tipos.

### Fora do escopo

- Menu Serviços do site público, confirmação de troca de e-mail, geração de PDFs, emissão de certidões e envio a portais externos.
- Ampliação da leitura automática para outros emissores e modelos, incluindo alvarás, após validar amostras representativas.

## Leitura de Contexto

- `DOCUMENT_TYPES` em `domains.ts` define tipos, categorias, validade e agrupamento. A API usa esses códigos em documentos, propostas e nos avisos. Os arquivos da empresa e os pessoais compartilham a tabela `documento`, com o vínculo por pessoa e por conta.
- `DocumentationFilesTab` monta as linhas do catálogo e abre `DocumentFormDialog`. `CompanyProfileSection` já apresenta os dados societários da conta. `PersonFormDialog` já lista anexos pessoais e controla a validade das procurações.
- `documento_atestado_contrato` já relaciona dois documentos do cofre por chaves compostas da mesma conta. Os contratos públicos são lidos do armazém de contratos por chave estável e já têm rotas próprias de detalhes e arquivos publicados.
- O rascunho de proposta já guarda vínculo com o edital, data de conferência, exigências e versões dos documentos selecionados. A referência do arquivo é o ID do documento. A proposta readequada já se relaciona à original.
- A leitura existente acontece no navegador. O prazo interno usa `reviewOn`, e o vencimento do arquivo usa `validUntil`. O coletor já distingue os dois nos avisos.
- O modal de anexos usa um portal fora do contêiner `.tenders-controls`. O posicionamento do ícone depende de uma regra desse contêiner. O editor de dados da empresa já usa posicionamento explícito no botão de calendário.

## Impacto por Área

### Frontend

- Atualizar a navegação de Documentação e usar a mesma grade para listar os tipos em seus locais. Ordenar documentos pelo nome em português e apresentar a ação de anexar nos tipos disponíveis.
- Acrescentar as áreas de documentos no perfil da empresa e de Contratos. Reutilizar os componentes de lista e anexos no perfil do usuário.
- Disponibilizar a ficha cadastral na área de propostas e acomodar as datas no modal sem depender da posição do portal no DOM.

### Backend

- Atualizar catálogo, validação de exercício e consultas por conta. Usar as operações atuais de upload, abertura, substituição e histórico do cofre.
- Validar a chave do contrato público no fluxo atual de consulta ao armazém. Validar a associação de contratos próprios e atestados na mesma conta.
- Preservar a avaliação de exigências e antiguidade por edital e usar a nova sugestão de prazo na criação ou renovação aplicável.

### Banco de Dados

- Preparar uma migration aditiva. Persistir os exercícios explicitamente cadastrados, inclusive sem arquivo, com chave composta por conta e ano. Acrescentar o ano opcional de exercício ao documento contábil, referenciando a mesma conta. Criar índice para a listagem por conta e exercício se a consulta precisar dele.
- Preservar o vínculo entre atestado e contrato próprio existente. Acrescentar a referência ao contrato público por chave do armazém, com unicidade por conta, atestado e contrato e chave estrangeira composta para o atestado.
- Usar os identificadores atuais nos arquivos e referências já gravados. Os novos tipos do catálogo cabem no formato de código existente. Avaliar RLS nas tabelas novas a partir dos papéis da API e do coletor. O isolamento da aplicação continuará explícito nas consultas Drizzle.

### Infra/Deploy

- Usar o PostgreSQL e o R2 já configurados para Licitações. Verificar a sequência de aplicação do schema e da versão da API antes de disponibilizar a interface. Confirmar separadamente cada execução de migration e a publicação no Render.

## Arquivos Provavelmente Afetados

- `apps/tenders/api/src/domains.ts`
- `apps/tenders/api/src/db/schema.ts`
- `apps/tenders/api/migrations/`
- `apps/tenders/api/src/routes/vault.ts`
- `apps/tenders/api/src/services/vaultDocuments.ts`
- `apps/tenders/api/src/services/vaultInput.ts`
- `apps/tenders/api/src/services/proposalDrafts.ts`
- `apps/tenders/web/src/screens/DocumentationScreen.tsx`
- `apps/tenders/web/src/TendersApp.tsx`
- `apps/tenders/web/src/screens/ContractsScreen.tsx`
- `apps/tenders/web/src/components/DocumentationFilesTab.tsx`
- `apps/tenders/web/src/components/DocumentFormDialog.tsx`
- `apps/tenders/web/src/components/PersonFormDialog.tsx`
- `apps/tenders/web/src/components/settings/CompanyProfileSection.tsx`
- `apps/tenders/web/src/components/ProposalDraftsTab.tsx`
- `apps/tenders/web/src/services/vaultService.ts`
- `apps/tenders/web/src/utils/vault.ts`

## Estratégia de Implementação

1. Atualizar o catálogo em uma única mudança. Mapear categorias e locais de exibição aos códigos existentes e acrescentar os tipos novos. Agrupar por apresentação o contrato original, as alterações e o consolidado, incluindo o tipo legado que já podia guardar o conjunto. Manter cada arquivo identificável, com o histórico e a opção de anexar várias alterações.
2. Reusar a grade e o modal nos perfis. Mostrar os documentos societários no perfil da empresa. No bloco contábil, permitir Adicionar ano, listar anos em ordem decrescente e anexar por exercício. Exibir registros legados com exercício a informar e deixar a certidão de falência fora desse agrupamento. Mostrar Documento Pessoal e Procuração no cadastro do usuário. Reunir os arquivos de identificação já anexados na entrada de Documento Pessoal, mantendo suas referências.
3. Levar os contratos próprios e os atestados à tela principal Contratos. Preservar a busca pública e a consulta restrita por fornecedor no detalhe de Concorrentes. Oferecer a seleção de um contrato público existente ou de um contrato próprio anexado, com abertura pelo fluxo da fonte correspondente. Oferecer o upload de contrato próprio quando ele estiver ausente. Manter vínculos anteriores acessíveis ao atualizar ou substituir a via do atestado.
4. Adicionar a Ficha Cadastral do Fornecedor como anexo individual disponível na proposta, com acesso aos dados autorizados da empresa e do representante para preencher o modelo do órgão. Aproveitar as revisões e seleções já gravadas nas versões da proposta. Retirar a navegação da aba Sanções, ajustar os links antigos para Habilitação e manter a certidão da CGU na classificação aprovada.
5. Aplicar no modal de anexos o padrão de posicionamento já usado nas datas da empresa. Reaproveitar a leitura atual e as evidências exibidas. Se a certidão não trouxer validade, pedir a confirmação e sugerir a data de revisão 60 dias após a emissão confirmada. Solicitar a emissão manualmente quando estiver ausente ou ilegível. Preservar datas registradas e usar a data efetiva e a antiguidade definida pelo edital na proposta.

## Segurança, Dados e Multi-Tenant

- Derivar a conta da sessão autorizada em cada leitura e alteração. Filtrar por conta em anexos, exercícios, contratos próprios, atestados, pessoas e propostas. Validar os vínculos no servidor e usar sempre a chave composta nas relações privadas.
- Manter as regras de acesso da conta para titulares e dependentes. Validar a associação de uma ficha pessoal à conta antes de aceitar upload ou emitir um link assinado.
- Guardar arquivos privados no armazenamento atual e expor somente o link assinado de curta duração. Reclassificar o registro e reaproveitar o mesmo arquivo.
- Preservar IDs e versões citados em propostas. Manter as consultas de sanções já registradas e as permissões de acesso aos dados históricos.

## Validações Necessárias

- Rodar `npm run typecheck`, `npm --workspace @fingerence/tenders-web test`, `npm --prefix apps/tenders/api run build`, `npm --prefix apps/tenders/api test` e `npm run build:tenders`.
- Após autorização para migrations de teste, usar PostgreSQL descartável com registros fictícios de duas empresas e contratos de exemplo. Testar schema novo e upgrade a partir do schema anterior.
- Conferir no navegador, no desktop e no celular, o catálogo, os perfis, a área Contratos, a proposta e o modal de anexos. Validar resolução dos links atuais de Documentação e dos endereços anteriores de Sanções.

## Testes Recomendados

- Rótulos e categorias novos, tipo legado ainda acessível, três arquivos agrupados no contrato social e possibilidade de várias alterações.
- Exercício vazio persistido, ordenação dos anos, documento legado com ano a informar e certidão de falência com validade individual.
- Contrato público com e sem arquivo disponível, contrato próprio já anexado, vínculo preservado ao substituir o atestado e rejeição de vínculo com documento de outra conta.
- Ficha cadastral como anexo próprio, proposta readequada relacionada à original e acesso a vias históricas selecionadas antes da mudança.
- Leitura com validade expressa, certidão sem validade e com emissão confirmada, falta de emissão, sugestão de 60 dias e exigência específica do edital. Verificar posicionamento dos calendários com e sem mensagem de apoio nos campos.

## Riscos e Pontos de Atenção

- Alterar códigos de tipos existentes pode romper seleções antigas, avisos e agrupamento de vias. Usar os mesmos códigos para os mesmos documentos.
- A data de emissão de um arquivo contábil pode ser posterior ao exercício a que ele se refere. Solicitar confirmação do ano dos registros anteriores.
- A fonte do contrato público pode deixar um arquivo temporariamente indisponível. Manter o vínculo com o contrato e apresentar a disponibilidade pela consulta existente.
- A sugestão de revisão interna e a exigência de antiguidade do edital têm usos distintos. Manter os dois campos e seus efeitos identificáveis.

## Perguntas em Aberto

- Para ampliar a leitura além dos três tipos atuais, quais emissores e modelos de alvará serão disponibilizados para validar a extração de datas?
- Para evoluir a Ficha Cadastral depois do anexo inicial, quais campos adicionais e modelos de órgão serão usados?

## Critérios de Aceite

- As sete classificações e seus documentos aparecem conforme a task, com os tipos novos prontos para anexar.
- O contrato social original, as alterações e o consolidado aparecem em uma única entrada. Os documentos já anexados continuam disponíveis.
- O perfil da empresa permite adicionar anos, abrir os exercícios em ordem decrescente e registrar o ano de um arquivo contábil anterior. A certidão de falência mantém a validade própria.
- Documento Pessoal e Procuração aparecem no perfil do usuário, com a validade da procuração registrada e visível.
- Contratos permite consultar contratos públicos, anexar contratos próprios ausentes e vincular um deles ao atestado. Os vínculos existentes continuam acessíveis.
- A Ficha Cadastral é um item próprio em Proposta de Preço. A original e a readequada continuam relacionadas.
- A Certidão Negativa Correcional da CGU aparece em Cadastros, licenças e certidões. Os links legados da aba Sanções abrem Habilitação e o histórico permanece preservado.
- Os calendários aparecem dentro dos campos alinhados. A revisão de 60 dias se aplica à certidão sem validade expressa após a confirmação da emissão.

## Instruções Para /implementar

- Usar este plano e a task de origem como escopo aprovado. Ler `AGENT.md` e `CLAUDE.md` antes de alterar o código.
- Reutilizar os serviços e componentes do produto, validar os vínculos por conta e manter compatibilidade com os registros e arquivos existentes.
- Pedir autorização própria para executar migrations após identificar o banco de destino. Manter o `.env` intacto.
- Usar `/finalizar` após as validações. Publicar no Render após confirmação explícita.
