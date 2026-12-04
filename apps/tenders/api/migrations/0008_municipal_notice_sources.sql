ALTER TABLE licitacoes.edital ALTER COLUMN numero_controle_pncp DROP NOT NULL;

CREATE TABLE licitacoes.edital_fonte (
    fonte text NOT NULL,
    id_origem text NOT NULL,
    data_fonte date,
    edital_id bigint NOT NULL REFERENCES licitacoes.edital(id) ON DELETE CASCADE,
    PRIMARY KEY (fonte, id_origem)
);

CREATE INDEX ix_edital_fonte_edital ON licitacoes.edital_fonte (edital_id);

DO $grant$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_coletor') THEN
        GRANT SELECT, INSERT, UPDATE ON licitacoes.edital_fonte TO licitacoes_coletor;
    END IF;
END
$grant$;
