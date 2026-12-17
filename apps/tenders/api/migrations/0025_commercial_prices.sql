CREATE TABLE licitacoes.tabela_comercial (
  conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
  id uuid NOT NULL, versao integer NOT NULL CHECK (versao > 0), nome text NOT NULL,
  inicio date NOT NULL, fim date, regras jsonb NOT NULL, produtos jsonb NOT NULL,
  PRIMARY KEY (conta_id,id,versao), CHECK (fim IS NULL OR fim >= inicio)
);
CREATE INDEX ix_tabela_comercial_vigencia ON licitacoes.tabela_comercial(conta_id,inicio,fim,id,versao);
DO $$
DECLARE app_role text;
BEGIN
  FOREACH app_role IN ARRAY ARRAY['fingerence_tenders_local','licitacoes_app'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=app_role) THEN
      EXECUTE format('GRANT SELECT, INSERT ON licitacoes.tabela_comercial TO %I',app_role);
    END IF;
  END LOOP;
END $$;
