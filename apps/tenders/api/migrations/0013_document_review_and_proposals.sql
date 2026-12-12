ALTER TABLE licitacoes.documento
    ADD COLUMN revisar_em date,
    ADD CONSTRAINT documento_conta_id_key UNIQUE (conta_id, id),
    ADD CONSTRAINT documento_data_revisao_check CHECK (
        revisar_em IS NULL OR (emitido_em IS NOT NULL AND revisar_em >= emitido_em AND valido_ate IS NULL)
    ),
    DROP CONSTRAINT documento_estado_declaracao,
    ADD CONSTRAINT documento_estado_declaracao CHECK (tipo = 'DECLARACAO' OR assinatura_confirmada_em IS NULL);

ALTER TABLE licitacoes.proposta_rascunho
    ADD COLUMN edital_id bigint REFERENCES licitacoes.edital(id) ON DELETE SET NULL,
    ADD COLUMN data_conferencia date,
    ADD COLUMN prazo_edital_conferido timestamptz,
    ADD COLUMN exigencias jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX ix_proposta_rascunho_conta_edital ON licitacoes.proposta_rascunho (conta_id, edital_id);

CREATE TABLE licitacoes.proposta_rascunho_documento (
    conta_id integer NOT NULL,
    proposta_id uuid NOT NULL,
    documento_id bigint NOT NULL,
    PRIMARY KEY (conta_id, proposta_id, documento_id),
    CONSTRAINT proposta_rascunho_documento_proposta_fkey
        FOREIGN KEY (conta_id, proposta_id) REFERENCES licitacoes.proposta_rascunho (conta_id, id) ON DELETE CASCADE,
    CONSTRAINT proposta_rascunho_documento_documento_fkey
        FOREIGN KEY (conta_id, documento_id) REFERENCES licitacoes.documento (conta_id, id)
);

CREATE INDEX ix_proposta_rascunho_documento_conta_documento
    ON licitacoes.proposta_rascunho_documento (conta_id, documento_id);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fingerence_tenders_local') THEN
        GRANT SELECT, INSERT, DELETE ON licitacoes.proposta_rascunho_documento TO fingerence_tenders_local;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_app') THEN
        GRANT SELECT, INSERT, DELETE ON licitacoes.proposta_rascunho_documento TO licitacoes_app;
    END IF;
END $$;
