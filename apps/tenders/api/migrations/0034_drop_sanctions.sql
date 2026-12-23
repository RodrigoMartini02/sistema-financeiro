-- 0034: apaga licitacoes.consulta_sancao (plano .plans/documentos-A-remocoes.md).
--
-- A consulta de sanções do Portal da Transparência saiu do módulo: o código não lê nem grava mais esta tabela. Ela estava
-- vazia em produção em 23/12/2026; a guarda abaixo aborta a migration se houver alguma linha, para nada ser apagado sem
-- revisão. Índices, constraints e a chave estrangeira para licitacoes.pessoa saem junto com a tabela. A 0007 fica no
-- histórico (não editar migration aplicada).
--
-- Ordem: aplicar DEPOIS do deploy da API sem sanções. O código anterior apaga linhas desta tabela ao trocar o CPF de uma
-- pessoa e lê a tabela em /sanctions: com a tabela apagada antes do deploy, a edição de pessoas falharia.
--
-- Aplicar com o runner (o runner abre a transação; não colocar BEGIN/COMMIT aqui):
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0034 --banco local --projeto tenders
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0034 --banco producao --projeto tenders --confirmo
--
-- ATENCAO: nao executar sem confirmacao explicita do usuario. O ambiente pode estar apontando para producao.
-- Nao editar depois de aplicada: o runner guarda a assinatura do arquivo.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM licitacoes.consulta_sancao) THEN
    RAISE EXCEPTION 'licitacoes.consulta_sancao tem linhas: revise antes de apagar a tabela';
  END IF;
END
$$;

DROP TABLE licitacoes.consulta_sancao;
