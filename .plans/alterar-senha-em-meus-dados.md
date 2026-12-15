# Alterar senha em Meus dados

Plano aprovado para atualização do frontend e da API de Licitações, com uma migration aditiva na tabela de usuários.

## Comportamento

- Abrir a troca de senha dentro de Meus dados, pelos dois pontos de acesso ao modal do titular.
- Usar senha atual, nova senha e confirmação em um formulário próprio, com mensagens de erro e confirmação de sucesso.
- Verificar a senha atual na API, aplicar limite de tentativas por usuário e autenticar a alteração com a sessão do próprio titular.
- Usar o bcrypt que já valida o login. A mesma transação troca a senha, invalida códigos de recuperação antigos e incrementa a versão das sessões.
- Devolver um token novo ao navegador que confirmou a senha. Os tokens anteriores desse usuário são recusados no próximo pedido. Tokens legados correspondem à versão inicial, para as contas cuja senha ainda não mudou.
- A recuperação de senha e a alteração de senha de um dependente também incrementam a versão quando gravam uma nova senha.
- Exibir a opção quando o perfil informar que a API já aceita a troca de senha, para manter o modal utilizável durante a publicação.

## Validação

- Conferir confirmação divergente, senha atual incorreta, entradas acima do limite do bcrypt e limitação de tentativas.
- Validar a troca com dados fictícios em PostgreSQL descartável, incluindo a sessão renovada, a recusa dos tokens anteriores e a entrada com a nova senha.
- Rodar testes e build da API e da interface. A publicação depende da aprovação para aplicar a migration em produção antes de iniciar a nova API.
