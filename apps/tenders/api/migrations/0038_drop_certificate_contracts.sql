-- 0038: o atestado vira documento comum da empresa (task F, parte F1; plano .plans/documentos-F-cadastro-e-bloqueio.md).
--
-- Sai o vínculo atestado ↔ contrato: as tabelas da 0015 (contratos do acervo) e da 0019 (contratos públicos). Os atestados
-- e os contratos continuam no cofre como documentos; só os vínculos entre eles são apagados.
--
-- Ordem: aplicar DEPOIS do deploy da F1 (o código anterior ainda lê e grava nestas tabelas).
--
-- Aplicar com o runner (o runner abre a transação; não colocar BEGIN/COMMIT aqui):
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0038 --banco local --projeto tenders
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0038 --banco producao --projeto tenders --confirmo
--
-- ATENCAO: nao executar sem confirmacao explicita do usuario. O ambiente pode estar apontando para producao.
-- Nao editar depois de aplicada: o runner guarda a assinatura do arquivo.

DROP TABLE licitacoes.documento_atestado_contrato_publico;
DROP TABLE licitacoes.documento_atestado_contrato;
