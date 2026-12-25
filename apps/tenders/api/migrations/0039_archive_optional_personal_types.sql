-- 0039: Vínculo com a empresa e Certificação deixam de ser tipos padrão (plano .plans/ficha-so-documentos-principais.md).
--
-- NÃO DESTRUTIVA. Em todas as contas, VINCULO_EMPRESA e CERTIFICACAO viram tipos comuns arquivados (sistema = false):
-- deixam de ser oferecidos para anexos novos e o titular pode reativá-los como tipo da conta. Nenhum tipo ou documento é
-- apagado: os arquivos já anexados continuam abrindo (a FK documento (conta_id, tipo) segue valendo).
--
-- Ordem: aplicar DEPOIS do deploy deste plano. O código anterior, ao ver menos de 9 tipos padrão numa conta, regrava os
-- 9 com sistema = true e sem arquivamento (seedDocumentTypes), o que desfaria esta migration.
--
-- Aplicar com o runner (o runner abre a transação; não colocar BEGIN/COMMIT aqui):
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0039 --banco local --projeto tenders
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0039 --banco producao --projeto tenders --confirmo
--
-- ATENCAO: nao executar sem confirmacao explicita do usuario. O ambiente pode estar apontando para producao.
-- Nao editar depois de aplicada: o runner guarda a assinatura do arquivo.

UPDATE licitacoes.tipo_documento
SET sistema = false,
  arquivado_em = COALESCE(arquivado_em, now()),
  atualizado_em = now()
WHERE codigo IN ('VINCULO_EMPRESA', 'CERTIFICACAO');
