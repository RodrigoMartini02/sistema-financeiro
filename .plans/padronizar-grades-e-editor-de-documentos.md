# Plano de padronização das grades e do editor de documentos

## Origem

- Proposta aprovada no chat sobre Documentação, empresa, sócios e dependentes.
- Classificação frontend.

## Resumo

Usar a grade de Documentos de habilitação nos perfis e abrir o mesmo editor de documentos pelo clique na linha. Organizar os documentos contábeis por exercício no modal econômico-financeiro.

## Escopo

### Dentro do escopo

- Reutilizar a grade nas telas de origem dos documentos e na visão consolidada.
- Abrir o formulário de cadastro ou edição pela linha. Usar apenas o olho, com tooltip, na coluna Arquivo quando houver um anexo.
- Editar descrição, emissão e validade no formulário comum. Manter a leitura de datas, a substituição do arquivo e a confirmação de exclusão.
- Exibir os tipos contábeis do catálogo para cada exercício. Permitir criar ano e atribuir ano a documentos antigos. Exibir a certidão de falência com validade independente do exercício.

### Fora do escopo

- Alterações no catálogo, na API, nas permissões, no banco e na infraestrutura.
- Publicação em produção.

## Leitura de Contexto

A visão consolidada já usa a tabela compartilhada. Empresa, sócios e dependentes têm fluxos próprios de anexos. O editor comum já permite informar datas e executar a leitura de documentos. O cadastro de dependente novo precisa manter anexos em memória até obter o identificador da ficha.

## Impacto por Área

### Frontend

Reaproveitar coluna, linha e ações de uma única grade. Manter as classificações e a busca na visão consolidada. Exibir grades de perfil no próprio cadastro, com uma exceção para o modal econômico-financeiro.

### Backend

Usar os serviços existentes de documentos, prévia, leitura e exercícios.

### Banco de Dados

Usar os registros e vínculos atuais.

### Infra/Deploy

Validar no workspace local.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/components/DocumentationFilesTab.tsx`
- `apps/tenders/web/src/components/DocumentFormDialog.tsx`
- `apps/tenders/web/src/components/AttachmentPreviewDialog.tsx`
- `apps/tenders/web/src/components/PersonFormDialog.tsx`
- `apps/tenders/web/src/components/settings/CompanyProfileSection.tsx`
- `apps/tenders/web/src/components/settings/CompanyPartners.tsx`

## Estratégia de Implementação

1. Compartilhar a renderização da grade e preservar seus estados de carregamento e erro.
2. Usar o editor comum para anexar e editar, preservando histórico, assinatura e vínculos técnicos. Manter o agrupamento do contrato social.
3. Exibir a grade nos perfis. Usar o editor comum também para preparar os anexos de uma ficha nova e enviá-los após salvar a pessoa.
4. Exibir os tipos contábeis do exercício selecionado e a certidão de falência na grade do modal. Manter acesso aos registros sem exercício para regularização.

## Segurança, Dados e Multi-Tenant

Preservar a autorização de arquivos, o vínculo ao titular e o isolamento de conta das rotas existentes. Manter os anexos cadastrados em um único registro, compartilhado com Documentação.

## Validações Necessárias

- Executar checagem de tipos, testes e build do frontend de Licitações.
- Conferir o uso da grade, do editor e da prévia em desktop e celular.

## Testes Recomendados

- Abrir linha vazia e preenchida. Acessar pelo teclado e usar o olho sem abrir o editor.
- Editar datas, trocar arquivo, consultar histórico e conferir exclusão.
- Cadastrar dependente com anexo. Conferir o vínculo e a atualização da visão consolidada.
- Adicionar exercício, conferir todos os tipos e atribuir ano a arquivo legado. Conferir que a certidão permanece disponível.

## Riscos e Pontos de Atenção

Preservar as ações de assinatura, vínculos técnicos e vias anteriores. Evitar upload duplicado se o cadastro da ficha for salvo e o envio de um arquivo falhar. Integrar o olho compacto do ajuste local e retirar os ícones de anexar da grade.

## Perguntas em Aberto

Nenhuma.

## Critérios de Aceite

- A linha abre o mesmo formulário em Documentação, na empresa, nos sócios e nos dependentes.
- A prévia é a única ação de arquivo na grade e funciona independentemente da linha.
- O modal contábil exibe todos os tipos por exercício, a certidão em linha própria e permite regularizar documentos antigos.
- Documentação e perfis refletem o mesmo arquivo e as mesmas datas.

## Instruções Para /implementar

Manter a implementação no frontend, reaproveitar os componentes existentes e validar com dados fictícios.
