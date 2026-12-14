ALTER TABLE licitacoes.documento
    DROP CONSTRAINT documento_estado_declaracao,
    ADD CONSTRAINT documento_estado_declaracao CHECK (
        assinatura_confirmada_em IS NULL OR tipo = 'DECLARACAO' OR left(tipo, 11) = 'DECLARACAO_'
    );

CREATE TABLE licitacoes.documento_atestado_contrato (
    conta_id integer NOT NULL,
    atestado_id bigint NOT NULL,
    contrato_id bigint NOT NULL,
    PRIMARY KEY (conta_id, atestado_id, contrato_id),
    CONSTRAINT documento_atestado_contrato_atestado_fkey
        FOREIGN KEY (conta_id, atestado_id) REFERENCES licitacoes.documento (conta_id, id) ON DELETE CASCADE,
    CONSTRAINT documento_atestado_contrato_contrato_fkey
        FOREIGN KEY (conta_id, contrato_id) REFERENCES licitacoes.documento (conta_id, id) ON DELETE CASCADE,
    CONSTRAINT documento_atestado_contrato_distintos CHECK (atestado_id <> contrato_id)
);

CREATE INDEX ix_documento_atestado_contrato_contrato
    ON licitacoes.documento_atestado_contrato (conta_id, contrato_id);

ALTER TABLE licitacoes.proposta_rascunho
    ADD COLUMN proposta_original_id uuid,
    ADD CONSTRAINT proposta_rascunho_original_fkey
        FOREIGN KEY (conta_id, proposta_original_id) REFERENCES licitacoes.proposta_rascunho (conta_id, id) ON DELETE CASCADE,
    ADD CONSTRAINT proposta_rascunho_original_key UNIQUE (conta_id, proposta_original_id),
    ADD CONSTRAINT proposta_rascunho_original_distinta CHECK (proposta_original_id <> id);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fingerence_tenders_local') THEN
        GRANT SELECT, INSERT, DELETE ON licitacoes.documento_atestado_contrato TO fingerence_tenders_local;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_app') THEN
        GRANT SELECT, INSERT, DELETE ON licitacoes.documento_atestado_contrato TO licitacoes_app;
    END IF;
END $$;
