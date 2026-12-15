# Plano de acesso à empresa e aos dependentes em Licitações

## Origem

- Solicitação no chat para dar a titulares e dependentes o mesmo acesso aos cadastros e documentos da própria empresa.
- Classificação fullstack. Implementação solicitada após a apresentação do plano preliminar.

## Resumo

Compartilhar os cadastros e documentos da empresa e permitir que o dependente use os anexos nas propostas. Colocar o e-mail de login no formulário de Meus dados, com o mesmo botão Salvar.

## Escopo

### Dentro do escopo

- Dados da empresa editáveis para os membros com acesso ao módulo, incluindo logo, consulta cadastral, quadro societário e documentos.
- A mesma grade de dependentes para todos da conta. Cadastro e edição pelo modal atual, com os dados pessoais, papéis e anexos da ficha. Reutilizar a validade de procuração na grade e no documento.
- Seleção dos documentos da conta no fluxo atual de propostas.
- Campo de e-mail editável junto de Nova senha. Iniciar a troca com Salvar e concluir a confirmação no mesmo modal.

### Fora do escopo

- Assinatura, administração global e credenciais de terceiros seguem as autorizações de administração de acesso.
- A área pública, os catálogos de editais e contratos e os demais produtos ficam fora deste ajuste.

## Leitura de contexto

A interface e a API restringem Dados da empresa, a grade de dependentes, os anexos pessoais e sua seleção em propostas por papel. A grade atual pressupõe que o usuário da sessão é o titular. A ficha vincula dados pessoais, documentos e credenciais. A API deve identificar o titular real da conta e aplicar a autorização das credenciais sem bloquear o cadastro pessoal.

## Impacto por área

### Frontend

Reaproveitar Configurações, o modal de dependentes e os controles de anexos. Dar acesso às duas abas pela autorização da conta. O e-mail aparece como campo editável na seção Acesso de Meus dados.

### Backend

Usar o vínculo de conta autenticado para liberar cadastro, edição e anexos. Preservar a proteção de credenciais de terceiros e a assinatura. Fazer com que a seleção e a leitura na proposta usem a mesma regra de acesso aos anexos.

### Banco de dados

Reaproveitar os registros, vínculos, chaves de arquivos e a tabela de pedidos de troca de e-mail já aplicada. O isolamento usa `conta_id` nas operações da API.

### Infraestrutura e publicação

O envio de confirmação depende da configuração do modelo de troca de e-mail. Qualquer configuração e publicação no Render exige autorização.

## Arquivos provavelmente afetados

- `apps/tenders/web/src/components/settings/{SettingsModal,CompanyWorkspace,CompanyProfileSection,DependentsSection,OwnerProfileDialog}.tsx`
- `apps/tenders/web/src/components/{PersonFormDialog,DocumentationFilesTab,ProposalDocumentsPanel}.tsx`
- `apps/tenders/api/src/routes/{company,overview,team,vault,proposalDrafts}.ts`
- `apps/tenders/api/src/services/{team,dependents,vaultDocuments,proposalDrafts}.ts`

## Estratégia de implementação

1. Liberar os cadastros e a leitura de pessoas e documentos na própria conta.
2. Reutilizar a grade e o modal com a identidade correta de titular, usuário da sessão e demais dependentes.
3. Permitir o uso dos documentos nas propostas e colocar o campo de e-mail no formulário existente.
4. Rodar as validações de tipos, builds, testes e fluxos de navegador.

## Segurança, dados e isolamento

Conferir a conta em todas as operações com fichas, anexos e propostas. Usar URLs assinadas para arquivos e preservar autorizações para mudar a senha, o e-mail e o acesso de terceiros. Confirmar o novo endereço de login no fluxo existente.

## Validações e testes

Usar titular e dependente da mesma empresa e um usuário de outra empresa. Cobrir edição, arquivos pessoais, seleção em proposta, acesso cruzado, credenciais de terceiros e formulário de e-mail. Verificar fichas sem login e dados existentes.

## Riscos e pontos de atenção

Um dependente ganha acesso aos documentos pessoais cadastrados na própria empresa. O fluxo de proposta precisa preservar o vínculo e as versões dos arquivos. A configuração do EmailJS é uma dependência operacional do envio real do código.

A Política de Privacidade publicada descreve a visualização das fichas e dos anexos pessoais como exclusiva do titular. Revisar esse texto antes da publicação da permissão compartilhada.

## Critérios de aceite

- As duas abas e o modal de fichas funcionam para ambos os papéis da empresa.
- Um dependente edita fichas, gerencia anexos e usa os documentos nas propostas da conta.
- O e-mail de login aparece como campo editável e usa Salvar no mesmo modal.
- A API rejeita acesso a outras contas e alteração de credenciais sem autorização.

## Instruções para implementação

Reutilizar as rotas e componentes existentes quando preservarem o comportamento. Conferir os testes e o isolamento antes de finalizar.
