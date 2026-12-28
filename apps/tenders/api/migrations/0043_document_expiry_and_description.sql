-- 0043: documento sem vencimento e fim da descrição (plano .plans/documentos-tipos-padrao.md).
--
-- DESTRUTIVA, sem volta: documento.descricao é apagada com o conteúdo. A tela mostra o nome do arquivo no lugar dela.
-- documento.valido_ate passa a aceitar nulo: contrato social, balanço e outros não vencem (documentExpiryRule, em
-- src/domains.ts).
--
-- Os 33 tipos padrão não entram aqui: a API os grava na conta quando a lista de tipos é lida (listDocumentTypes).
--
-- Ordem: aplicar DEPOIS do deploy da API e da publicação do coletor novo no PC. O código anterior lê a coluna apagada.
-- Entre o deploy e a migration, só salvar um documento sem vencimento falha.
--
-- Aplicar com o runner (o runner abre a transação; não colocar BEGIN/COMMIT aqui):
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0043 --banco local --projeto tenders
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0043 --banco producao --projeto tenders --confirmo
--
-- ATENCAO: nao executar sem confirmacao explicita do usuario. O ambiente pode estar apontando para producao.
-- Nao editar depois de aplicada: o runner guarda a assinatura do arquivo.

ALTER TABLE licitacoes.documento ALTER COLUMN valido_ate DROP NOT NULL;

ALTER TABLE licitacoes.documento DROP COLUMN descricao;
