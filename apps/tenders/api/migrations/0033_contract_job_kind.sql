-- Contratos do PNCP numa tarefa própria da fila (plano .plans/separar-contratos-pncp-e-log-das-tarefas.md).
-- Só amplia a lista de tipos aceitos: o código anterior continua funcionando com ela, e ela precisa estar aplicada
-- antes da versão que planeja PNCP_CONTRATOS. Os valores seguem COLLECTION_JOB_KINDS em src/domains.ts.

ALTER TABLE licitacoes.coleta_tarefa
    DROP CONSTRAINT coleta_tarefa_tipo_check,
    ADD CONSTRAINT coleta_tarefa_tipo_check
        CHECK (tipo IN ('PNCP_DIARIA', 'PNCP_CONTRATOS', 'DIARIO_COLETA', 'DIARIO_PUBLICACAO', 'FONTE_MUNICIPAL'));
