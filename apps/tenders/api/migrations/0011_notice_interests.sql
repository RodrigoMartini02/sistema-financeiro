CREATE TABLE licitacoes.edital_preferencia (
    conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
    usuario_id integer NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    termos text[] NOT NULL DEFAULT '{}',
    atualizado_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (conta_id, usuario_id)
);

-- A API pode usar um papel diferente do dono do esquema.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fingerence_tenders_local') THEN
        GRANT SELECT, INSERT, UPDATE ON licitacoes.edital_preferencia TO fingerence_tenders_local;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_app') THEN
        GRANT SELECT, INSERT, UPDATE ON licitacoes.edital_preferencia TO licitacoes_app;
    END IF;
END $$;
