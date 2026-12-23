-- 0036: tira os atributos antigos dos tipos de documento e torna as datas obrigatórias (plano
-- .plans/documentos-B-tipos-e-validade.md).
--
-- Segunda etapa da task B. É DESTRUTIVA:
--   - tipo_documento perde titular, exige_validade, validade_padrao_dias, substitui_anterior, por_exercicio,
--     vincula_contrato e link_emissor (o tipo fica com nome, página, grupo e a marca de tipo padrão);
--   - documento perde revisar_em (e o CHECK da 0013 que a usa); emitido_em e valido_ate passam a ser obrigatórios (a
--     emissão até o vencimento já é garantida por documento_datas_check, da 0006);
--   - os avisos DOCUMENTO_VENCE_30D e DOCUMENTO_VENCE_7D são apagados e deixam de ser aceitos (o aviso agora é um só,
--     DOCUMENTO_VENCE_5D).
-- A guarda aborta se algum documento estiver sem emissão, sem vencimento ou com a emissão depois do vencimento.
--
-- Ordem: aplicar DEPOIS do deploy da task B na Render E da publicação do coletor novo no PC. O código anterior (API e
-- rotina diária de avisos do coletor) lê as colunas apagadas aqui.
--
-- Aplicar com o runner (o runner abre a transação; não colocar BEGIN/COMMIT aqui):
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0036 --banco local --projeto tenders
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0036 --banco producao --projeto tenders --confirmo
--
-- ATENCAO: nao executar sem confirmacao explicita do usuario. O ambiente pode estar apontando para producao.
-- Nao editar depois de aplicada: o runner guarda a assinatura do arquivo.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM licitacoes.documento
    WHERE emitido_em IS NULL OR valido_ate IS NULL OR emitido_em > valido_ate
  ) THEN
    RAISE EXCEPTION 'Há documento sem emissão, sem vencimento ou com a emissão depois do vencimento: revise antes da 0036';
  END IF;
END
$$;

ALTER TABLE licitacoes.tipo_documento
  DROP CONSTRAINT tipo_documento_titular,
  DROP CONSTRAINT tipo_documento_validade,
  DROP COLUMN titular,
  DROP COLUMN exige_validade,
  DROP COLUMN validade_padrao_dias,
  DROP COLUMN substitui_anterior,
  DROP COLUMN por_exercicio,
  DROP COLUMN vincula_contrato,
  DROP COLUMN link_emissor;

ALTER TABLE licitacoes.documento
  DROP COLUMN revisar_em,
  ALTER COLUMN emitido_em SET NOT NULL,
  ALTER COLUMN valido_ate SET NOT NULL;

DELETE FROM licitacoes.notificacao WHERE tipo IN ('DOCUMENTO_VENCE_30D', 'DOCUMENTO_VENCE_7D');

ALTER TABLE licitacoes.notificacao DROP CONSTRAINT notificacao_tipo_check;

ALTER TABLE licitacoes.notificacao
  ADD CONSTRAINT notificacao_tipo_check CHECK (
    tipo IN (
      'NOVO_EDITAL',
      'EDITAL_ALTERADO',
      'PRAZO_3D',
      'PRAZO_1D',
      'CONTRATO_VENCE_90D',
      'CONTRATO_VENCE_30D',
      'CONTRATO_ALTERADO',
      'CONTRATO_NOVO_CONCORRENTE',
      'DOCUMENTO_VENCE_5D'
    )
  );
