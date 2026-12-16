ALTER TABLE licitacoes.proposta_rascunho
    ADD COLUMN representante_id bigint,
    ADD CONSTRAINT proposta_rascunho_representante_fkey
        FOREIGN KEY (representante_id, conta_id)
        REFERENCES licitacoes.pessoa (id, conta_id) ON DELETE SET NULL (representante_id);

CREATE INDEX ix_proposta_rascunho_representante ON licitacoes.proposta_rascunho (conta_id, representante_id)
    WHERE representante_id IS NOT NULL;

CREATE TABLE licitacoes.proposta_integracao_ia (
    conta_id integer PRIMARY KEY REFERENCES public.contas (id) ON DELETE CASCADE,
    chave_openai text,
    chave_anthropic text,
    provedor_preferido varchar(12) CHECK (provedor_preferido IN ('openai', 'anthropic'))
);

CREATE TABLE licitacoes.proposta_analise (
    conta_id integer NOT NULL REFERENCES public.contas (id) ON DELETE CASCADE,
    edital_id bigint NOT NULL REFERENCES licitacoes.edital (id) ON DELETE CASCADE,
    provedor varchar(12) NOT NULL CHECK (provedor IN ('openai', 'anthropic')),
    execucao_id uuid,
    execucao_expira_em timestamptz,
    versao_edital text,
    versao_fontes char(64),
    resultado jsonb,
    erro varchar(240),
    atualizado_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (conta_id, edital_id, provedor)
);

DO $$
DECLARE
    app_role text;
BEGIN
    FOREACH app_role IN ARRAY ARRAY['fingerence_tenders_local', 'licitacoes_app']
    LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = app_role) THEN
            EXECUTE format('GRANT SELECT, INSERT, UPDATE ON licitacoes.proposta_integracao_ia, licitacoes.proposta_analise TO %I', app_role);
        END IF;
    END LOOP;
END $$;
