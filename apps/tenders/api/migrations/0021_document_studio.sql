-- Uma revisão vigente por item da biblioteca de cada conta.
CREATE TABLE licitacoes.documento_editor (
    conta_id integer NOT NULL REFERENCES public.contas (id) ON DELETE CASCADE,
    id uuid NOT NULL,
    revisao integer NOT NULL CHECK (revisao > 0),
    tipo varchar(16) NOT NULL CHECK (tipo IN ('document', 'template', 'letterhead', 'settings')),
    titulo varchar(150) NOT NULL,
    conteudo jsonb NOT NULL,
    edital_id bigint REFERENCES licitacoes.edital (id) ON DELETE SET NULL,
    arquivo_pdf uuid,
    vigente boolean NOT NULL DEFAULT true,
    atualizado_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (conta_id, id, revisao)
);
CREATE UNIQUE INDEX ux_documento_editor_vigente ON licitacoes.documento_editor (conta_id, id) WHERE vigente;
CREATE INDEX ix_documento_editor_lista ON licitacoes.documento_editor (conta_id, tipo, atualizado_em DESC, id) WHERE vigente;
CREATE INDEX ix_documento_editor_edital ON licitacoes.documento_editor (edital_id) WHERE edital_id IS NOT NULL;

-- O app insere revisões e só altera o indicador da revisão anterior.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fingerence_tenders_local') THEN
        GRANT SELECT, INSERT, UPDATE (vigente) ON licitacoes.documento_editor TO fingerence_tenders_local;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_app') THEN
        GRANT SELECT, INSERT, UPDATE (vigente) ON licitacoes.documento_editor TO licitacoes_app;
    END IF;
END $$;
