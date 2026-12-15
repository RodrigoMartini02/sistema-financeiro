# Alterar senha em Meus dados

A versão inicial da troca de senha foi publicada com a migration `0016`. O ajuste aprovado reaproveita essa coluna de controle das sessões.

## Comportamento

- Usar um campo opcional “Nova senha” no formulário Meus dados e o botão Salvar existente. O formulário está disponível pelos dois pontos de acesso ao modal do titular.
- Salvar os dados e a senha na mesma transação quando o campo tiver valor. A API exige um login dos últimos 15 minutos para essa alteração e aplica limite de tentativas por usuário.
- Usar bcrypt, invalidar os códigos antigos de recuperação e incrementar a versão das sessões na troca. O navegador recebe um token novo com o horário original de autenticação.
- Exibir o campo quando o perfil informar que a API aceita a nova senha junto dos demais dados.
- A recuperação de senha e a alteração de senha de um dependente também incrementam a versão quando gravam uma nova senha.

## Validação

- Conferir a edição sem senha, a troca com login recente, o pedido de novo login para uma sessão antiga e os limites da senha.
- Validar a troca com dados fictícios em PostgreSQL descartável, incluindo a sessão renovada, a recusa dos tokens anteriores e a entrada com a nova senha.
- Rodar testes e build da API e da interface. A publicação depende de autorização para envio ao Render.
