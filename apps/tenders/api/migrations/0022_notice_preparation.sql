-- Uma linha imutável por revisão. A chave também impede duas gravações da mesma revisão.
CREATE TABLE licitacoes.preparacao (
  conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
  edital_id bigint NOT NULL REFERENCES licitacoes.edital(id),
  revisao integer NOT NULL CHECK (revisao > 0),
  conteudo jsonb NOT NULL,
  responsavel_id integer NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conta_id, edital_id, revisao)
);
CREATE INDEX ix_preparacao_edital ON licitacoes.preparacao(edital_id);
CREATE TABLE licitacoes.preparacao_documento (
  conta_id integer NOT NULL,
  edital_id bigint NOT NULL,
  revisao integer NOT NULL,
  exigencia uuid NOT NULL,
  documento_id bigint NOT NULL,
  PRIMARY KEY(conta_id, edital_id, revisao, exigencia, documento_id),
  FOREIGN KEY(conta_id,edital_id,revisao) REFERENCES licitacoes.preparacao(conta_id,edital_id,revisao) ON DELETE CASCADE,
  CONSTRAINT preparacao_documento_fkey FOREIGN KEY(conta_id,documento_id) REFERENCES licitacoes.documento(conta_id,id)
);
CREATE INDEX ix_preparacao_documento ON licitacoes.preparacao_documento(conta_id,documento_id);
ALTER TABLE licitacoes.documento ADD COLUMN edital_origem_id bigint REFERENCES licitacoes.edital(id);
CREATE INDEX ix_documento_origem ON licitacoes.documento(conta_id,edital_origem_id) WHERE edital_origem_id IS NOT NULL;
ALTER TABLE licitacoes.documento_editor ADD COLUMN documento_id bigint,
  ADD CONSTRAINT editor_documento_fkey FOREIGN KEY(conta_id,documento_id) REFERENCES licitacoes.documento(conta_id,id);
CREATE UNIQUE INDEX ux_editor_documento ON licitacoes.documento_editor(conta_id,documento_id) WHERE documento_id IS NOT NULL;

DO $$
DECLARE app_role text;
BEGIN
  FOREACH app_role IN ARRAY ARRAY['fingerence_tenders_local','licitacoes_app'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=app_role) THEN
      EXECUTE format('GRANT SELECT, INSERT ON licitacoes.preparacao, licitacoes.preparacao_documento TO %I',app_role);
      EXECUTE format('GRANT UPDATE (edital_id) ON licitacoes.proposta_rascunho TO %I',app_role);
    END IF;
  END LOOP;
END $$;
