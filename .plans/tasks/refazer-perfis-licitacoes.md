# Reconstruir Dados da empresa e Dependentes em Licitações

## Contexto e objetivo

O HTML `dados-da-empresa-e-dependentes-v1.2.html` define a referência para substituir as interfaces de Perfil e Usuários em Configurações. O titular deve conseguir consultar e editar os dados da empresa, gerenciar o quadro societário e administrar dependentes, vínculos, acessos e documentos.

## Escopo

- Criar um cabeçalho da empresa e abas para Dados da empresa e Dependentes.
- Organizar cadastro, contato, endereço, quadro societário e documentos em seções. Abrir a edição em modais centralizados.
- Oferecer busca por nome ou e-mail e filtros por papel e acesso acima da grade de dependentes. Usar a linha inteira para abrir a ficha.
- Exibir os documentos da empresa no perfil dela e os documentos pessoais na ficha correspondente. Reaproveitar o cofre de documentos e seus vínculos.
- Consultar o CNPJ da própria empresa e permitir a revisão dos dados retornados antes de atualizar o cadastro.
- Guardar o logotipo em armazenamento privado por conta.
- Reaproveitar o fluxo existente de criação e suspensão de acesso. Convite por e-mail e histórico de login são ilustrativos no protótipo e exigem um fluxo próprio.

## Segurança e dados

As permissões do titular regem tanto a interface quanto o acesso à API. Arquivos e CPFs não devem aparecer em áreas públicas. A mudança preserva dados e vínculos existentes e dispensa migrations.

## Aceite

- Dados alterados permanecem disponíveis após recarregar a tela.
- Uma ficha de sócio pode aparecer nas duas abas, com os mesmos anexos e vínculos.
- A busca e os filtros permanecem disponíveis enquanto a grade rola.
- Os modais permitem editar e salvar em telas estreitas.
- O novo frontend está ativo no Render após as validações.
