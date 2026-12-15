# Plano: Organizar Meus dados, a barra superior e o cadastro de Licitações

## Origem

- Solicitação aprovada no chat após conferir o acesso de um dependente, a ordem dos nomes na barra superior e o cadastro externo da empresa.
- Classificação `fullstack` e `database`.

## Resumo

Permitir que titulares e dependentes editem seus próprios dados em Meus dados, exibir a razão social acima do nome do usuário na barra e identificar o responsável pela empresa no cadastro externo.

## Escopo

### Dentro do escopo

- Reusar o modal Meus dados para titular e dependente autorizados. Permitir edição de nome, sobrenome, telefone e foto do próprio perfil.
- Agrupar e-mail de login e senha na seção Acesso do mesmo modal. Manter um campo Nova senha. Pedir a senha atual para solicitar a troca de e-mail e confirmar o novo endereço por código antes de modificar o login.
- Na barra de Licitações, mostrar a razão social na primeira linha e o nome do usuário conectado na segunda. Retirar o nome fantasia da barra. Usar a área do logo e do menu já ampliadas na versão local.
- No formulário público de Licitações, incluir o campo obrigatório Nome completo do responsável pela conta. Usar o e-mail e a senha informados para criar o acesso pessoal desse titular. Titulares de contas existentes podem atualizar seu nome em Meus dados.

### Fora do escopo

- Transferência de titularidade e atribuição do papel de representante legal são operações independentes.
- Fluxos de cadastro e perfis dos demais produtos têm escopo próprio.

## Leitura de Contexto

- O menu só consulta o perfil quando `manageTeam` é verdadeira. Para o dependente, o modal usa nome e e-mail da sessão em modo de consulta. A API `/profile` também exige titular, embora o perfil já seja resolvido pela identidade autenticada.
- O modal do titular já edita nome, sobrenome, telefone, foto e senha. A API de senha exige autenticação recente e renova o token com a nova versão de sessão. O e-mail de login é apresentado como texto.
- O login por e-mail, a recuperação de senha e o login por Google consultam o e-mail do usuário. A tabela de usuários já exige que esse endereço seja único. O e-mail de contato da empresa fica na conta e tem finalidade própria.
- A barra usa o nome genérico de exibição da conta, que pode ser o nome fantasia. A razão social já existe na tabela de contas e pode ser retornada na consulta de acesso.
- O cadastro público já cria o titular e a empresa em uma transação, usando o nome de exibição da empresa como nome inicial do usuário titular.

## Impacto por Área

### Frontend

- Abrir o formulário editável de Meus dados para os dois perfis. Atualizar o nome no cabeçalho e os dados da sessão após o salvamento confirmado. Conservar o acesso direto à troca de senha a partir de Dados da empresa.
- Mostrar no mesmo modal o endereço atual, o campo para solicitar a troca e o campo temporário de confirmação enquanto o pedido estiver pendente. A edição de dados básicos e a alteração de senha usam o fluxo de salvamento já existente.
- Exibir a razão social acima do nome do usuário. Usar Empresa como rótulo quando a razão social estiver vazia em um cadastro antigo. Preservar o layout responsivo local da faixa do menu e do logo.
- Acrescentar o nome completo do responsável apenas ao formulário de Licitações e enviá-lo no corpo do cadastro. Reusar os campos existentes de acesso para o novo titular.

### Backend

- Permitir ler e editar o próprio perfil aos usuários autorizados no módulo. Derivar o alvo sempre da sessão autenticada. Manter as regras atuais das rotas de administração da empresa e da equipe.
- Reutilizar a troca de senha existente. Implementar solicitação e confirmação de e-mail com validação da senha atual, limitação de tentativas, código expirável e uma confirmação válida por pedido. Enviar o código ao novo endereço e avisar o endereço anterior quando o provedor puder entregar a mensagem.
- Só alterar o e-mail do usuário na confirmação. Revalidar a disponibilidade do novo endereço, consumir o pedido e atualizar a versão das sessões em uma transação. Revisar o vínculo com Google e os códigos de recuperação ao concluir a troca.
- Adicionar a razão social à resposta de acesso usando a conta já resolvida. No cadastro externo, validar o nome do responsável e usá-lo no registro de usuário criado pela transação existente.

### Banco de Dados

- Criar migration aditiva de Licitações para pedidos pendentes de troca de e-mail, vinculados ao usuário e ao contexto de acesso autorizado. Guardar o novo endereço, o código protegido, a validade, o controle de tentativas e os dados necessários para validar que a credencial original continua vigente.
- Usar Drizzle para as operações novas e a restrição única já existente para o e-mail final. Reter os pedidos apenas pelo tempo necessário ao fluxo de confirmação.
- O nome do responsável e a razão social usam os campos atuais. O isolamento segue os controles por conta e identidade da aplicação. Avaliar a proteção da nova tabela com RLS no desenho da migration e verificar as permissões reais do papel usado pela API.

### Infra/Deploy

- Reusar a integração de entrega de e-mail. Validar o modelo de confirmação e o envio com dados fictícios antes de habilitar o fluxo em produção. Qualquer configuração do provedor segue autorização própria.
- Coordenar a migration aditiva, a API e as duas interfaces no Render. Manter o fluxo de cadastro anterior compatível durante a transição, usar o nome do responsável assim que o formulário novo for publicado e exigir o campo na API após a ativação da interface correspondente.
- A aplicação da migration e a publicação exigem autorização explícita para o ambiente e a etapa.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/components/settings/OwnerProfileDialog.tsx`
- `apps/tenders/web/src/layout/TendersUserMenu.tsx`
- `apps/tenders/web/src/hooks/useOwnerProfile.ts`
- `apps/tenders/web/src/hooks/useTenderAccess.ts`
- `apps/tenders/web/src/services/settingsService.ts`
- `apps/site/src/screens/public/TendersRegistrationForm.tsx`
- `apps/site/src/services/authService.ts`
- `apps/tenders/api/src/routes/profile.ts`
- `apps/tenders/api/src/services/profile.ts`
- `apps/tenders/api/src/services/memberInput.ts`
- `apps/tenders/api/src/services/access.ts`
- `apps/tenders/api/src/routes/auth.ts`
- `apps/tenders/api/src/services/registration.ts`
- `apps/tenders/api/src/services/login.ts`
- `apps/tenders/api/src/services/passwordRecovery.ts`
- `apps/tenders/api/src/services/recoveryEmail.ts`
- `apps/tenders/api/src/routes/deps.ts`
- `apps/tenders/api/src/db/identity.ts` e uma nova migration no diretório `apps/tenders/api/migrations/`

## Estratégia de Implementação

1. Liberar Meus dados para a própria sessão de titular e dependente, incluindo o fluxo já existente de senha. Ajustar a hierarquia dos nomes na barra.
2. Acrescentar o nome completo do responsável ao cadastro externo e usá-lo no usuário titular, mantendo a criação do usuário e da empresa na mesma transação.
3. Implementar a confirmação de e-mail, integrar o envio de código e validar a troca junto do login com senha, da recuperação e do acesso via Google.
4. Validar os fluxos com duas contas fictícias e preparar a ordem de publicação da migration, da API e das interfaces.

## Segurança, Dados e Multi-Tenant

- A identidade da sessão determina o perfil editado. A autorização da conta de Licitações continua sendo validada pela API antes de acessar dados.
- A confirmação de e-mail deve expirar, ser de uso único e vincular o pedido ao usuário, ao endereço solicitado e à credencial vigente. A troca aplica o mesmo controle de unicidade do cadastro e revoga sessões antigas.
- Guardar código protegido e evitar credenciais, códigos e dados pessoais nos logs de falha. Validar a entrega com caixas de teste e separar o código de troca de e-mail do código de recuperação de senha.

## Validações Necessárias

- Rodar checagem de tipos, builds de Licitações e do site público e os testes de autenticação e cadastro relevantes.
- Testar titular e dependente editando o próprio nome, telefone, foto e senha. Conferir que o nome salvo aparece na barra e que a edição de outro usuário ou da empresa continua restrita conforme o papel.
- Testar um login com e-mail atual enquanto a troca estiver pendente. Depois da confirmação, conferir o login, a recuperação de senha e o acesso Google conforme o vínculo do novo endereço.
- Testar cadastro público com nome do responsável, cadastro válido vindo do formulário legado durante a transição e exibição dos nomes em desktop e celular.
- Validar a migration com autorização em banco descartável antes do envio ao Render.

## Testes Recomendados

- Cobrir código ausente, errado, expirado ou já usado, pedidos substituídos, e-mail já cadastrado, falha na entrega e tentativas concorrentes de confirmar a mesma troca.
- Cobrir atualização de sessão, revogação de sessões antigas, alteração de senha durante um pedido pendente e preservação de cadastros existentes.
- Cobrir o cadastro de titular com nome completo e a resposta de acesso contendo a razão social da conta autenticada.

## Riscos e Pontos de Atenção

- Uma alteração prematura do e-mail pode interromper login e recuperação. A confirmação válida conclui a atualização e uma falha de envio mantém o endereço atual.
- O formulário externo e a API são publicados separadamente. Verificar a compatibilidade durante a atualização para manter o cadastro disponível.
- A versão local já inclui o logo ampliado e a faixa clicável. Preservar esse ajuste ao alterar a hierarquia dos nomes.

## Perguntas em Aberto

- Nenhuma decisão funcional pendente. A entrega do código pelo provedor e a sequência de produção serão verificadas na validação.

## Critérios de Aceite

- Titular e dependente autorizados conseguem editar somente seus próprios dados em Meus dados. E-mail e Nova senha ficam na seção Acesso do mesmo modal.
- O e-mail do login passa a ser o novo endereço depois da confirmação e as sessões anteriores perdem a validade.
- A barra exibe a razão social acima do nome de quem está conectado. O nome fantasia fica fora da barra e o logo maior permanece visível.
- No cadastro externo, o primeiro acesso da empresa é criado com o nome completo do responsável e os dados de acesso informados no formulário.

## Instruções Para /implementar

- Usar as rotas, os componentes e o armazenamento existentes de Licitações quando atenderem ao escopo. Preservar as alterações locais da barra ao editar seus arquivos.
- Usar contas fictícias e provedor de e-mail simulado para a validação local. Aguardar autorização para executar migrations em qualquer ambiente e usar `/finalizar` antes da publicação.
