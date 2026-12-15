CREATE TABLE licitacoes.exercicio_contabil (
    conta_id integer NOT NULL REFERENCES public.contas (id) ON DELETE CASCADE,
    ano smallint NOT NULL,
    PRIMARY KEY (conta_id, ano),
    CONSTRAINT exercicio_contabil_ano_valido CHECK (ano BETWEEN 1900 AND 2100)
);

ALTER TABLE licitacoes.documento
    ADD COLUMN exercicio_ano smallint,
    ADD CONSTRAINT documento_exercicio_fkey
        FOREIGN KEY (conta_id, exercicio_ano)
        REFERENCES licitacoes.exercicio_contabil (conta_id, ano);

CREATE INDEX ix_documento_conta_exercicio
    ON licitacoes.documento (conta_id, exercicio_ano) WHERE exercicio_ano IS NOT NULL;

CREATE TABLE licitacoes.documento_atestado_contrato_publico (
    conta_id integer NOT NULL,
    atestado_id bigint NOT NULL,
    contrato_chave varchar(60) NOT NULL,
    PRIMARY KEY (conta_id, atestado_id, contrato_chave),
    CONSTRAINT documento_atestado_contrato_publico_atestado_fkey
        FOREIGN KEY (conta_id, atestado_id)
        REFERENCES licitacoes.documento (conta_id, id) ON DELETE CASCADE
);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fingerence_tenders_local') THEN
        GRANT SELECT, INSERT ON licitacoes.exercicio_contabil TO fingerence_tenders_local;
        GRANT SELECT, INSERT, DELETE ON licitacoes.documento_atestado_contrato_publico TO fingerence_tenders_local;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_app') THEN
        GRANT SELECT, INSERT ON licitacoes.exercicio_contabil TO licitacoes_app;
        GRANT SELECT, INSERT, DELETE ON licitacoes.documento_atestado_contrato_publico TO licitacoes_app;
    END IF;
END $$;
