CREATE TABLE licitacoes.arquivo_comercial (
  conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
  id uuid NOT NULL, nome text NOT NULL, tipo text NOT NULL,
  tamanho integer NOT NULL CHECK (tamanho > 0),
  PRIMARY KEY (conta_id,id)
);
CREATE TABLE licitacoes.material_comercial (
  conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
  id uuid NOT NULL, nome text NOT NULL, tipo text NOT NULL,
  arquivo_id uuid NOT NULL, arquivado boolean NOT NULL DEFAULT false,
  revisao integer NOT NULL DEFAULT 1,
  PRIMARY KEY (conta_id,id),
  FOREIGN KEY (conta_id,arquivo_id) REFERENCES licitacoes.arquivo_comercial(conta_id,id)
);
CREATE INDEX ix_material_lista ON licitacoes.material_comercial(conta_id,arquivado,nome,id);
CREATE TABLE licitacoes.produto_comercial (
  conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
  id uuid NOT NULL, codigo text NOT NULL, nome text NOT NULL,
  ficha jsonb NOT NULL, arquivado boolean NOT NULL DEFAULT false,
  revisao integer NOT NULL DEFAULT 1,
  PRIMARY KEY (conta_id,id), UNIQUE (conta_id,codigo)
);
CREATE INDEX ix_produto_lista ON licitacoes.produto_comercial(conta_id,arquivado,nome,id);
CREATE TABLE licitacoes.produto_material (
  conta_id integer NOT NULL, produto_id uuid NOT NULL, material_id uuid NOT NULL,
  PRIMARY KEY (conta_id,produto_id,material_id),
  FOREIGN KEY (conta_id,produto_id) REFERENCES licitacoes.produto_comercial(conta_id,id) ON DELETE CASCADE,
  FOREIGN KEY (conta_id,material_id) REFERENCES licitacoes.material_comercial(conta_id,id) ON DELETE CASCADE
);
CREATE INDEX ix_material_produto ON licitacoes.produto_material(conta_id,material_id);
DO $$
DECLARE app_role text;
BEGIN
  FOREACH app_role IN ARRAY ARRAY['fingerence_tenders_local','licitacoes_app'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=app_role) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON licitacoes.produto_comercial, licitacoes.material_comercial TO %I',app_role);
      EXECUTE format('GRANT SELECT, INSERT ON licitacoes.arquivo_comercial TO %I',app_role);
      EXECUTE format('GRANT SELECT, INSERT, DELETE ON licitacoes.produto_material TO %I',app_role);
    END IF;
  END LOOP;
END $$;
