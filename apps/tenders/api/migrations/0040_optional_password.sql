-- 0040: senha opcional no login de Licitações (plano .plans/entrada-em-licitacoes.md, entrega C).
--
-- NÃO DESTRUTIVA. A coluna senha de public.usuarios passa a aceitar NULL: quem cria a conta pelo Google não tem senha
-- até criar uma em Meus dados ou em "Esqueci a senha". Nenhum usuário existente muda (todos têm senha).
--
-- Ordem: aplicar ANTES do deploy deste plano. O código novo grava usuário sem senha no cadastro pelo Google; o código
-- anterior convive com a coluna que aceita NULL, porque nunca grava NULL.
--
-- Aplicar com o runner (o runner abre a transação; não colocar BEGIN/COMMIT aqui):
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0040 --banco local --projeto tenders
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0040 --banco producao --projeto tenders --confirmo
--
-- ATENCAO: nao executar sem confirmacao explicita do usuario. O ambiente pode estar apontando para producao.
-- Nao editar depois de aplicada: o runner guarda a assinatura do arquivo.

ALTER TABLE public.usuarios ALTER COLUMN senha DROP NOT NULL;
