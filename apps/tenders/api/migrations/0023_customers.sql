CREATE TABLE licitacoes.cliente (
  conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
  id uuid NOT NULL,
  cnpj varchar(14) NOT NULL,
  razao_social text NOT NULL,
  perfil jsonb NOT NULL,
  principal_id uuid,
  arquivado boolean NOT NULL DEFAULT false,
  revisao integer NOT NULL DEFAULT 1,
  PRIMARY KEY(conta_id,id),
  UNIQUE(conta_id,cnpj),
  FOREIGN KEY(conta_id,principal_id) REFERENCES licitacoes.cliente(conta_id,id),
  CONSTRAINT cliente_principal CHECK(principal_id IS DISTINCT FROM id)
);
CREATE INDEX ix_cliente_lista ON licitacoes.cliente(conta_id,arquivado,razao_social,id);

-- Um vínculo nulo registra a opção de não associar automaticamente pelo CNPJ.
CREATE TABLE licitacoes.cliente_edital (
  conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
  edital_id bigint NOT NULL REFERENCES licitacoes.edital(id) ON DELETE CASCADE,
  cliente_id uuid,
  PRIMARY KEY(conta_id,edital_id),
  FOREIGN KEY(conta_id,cliente_id) REFERENCES licitacoes.cliente(conta_id,id)
);
CREATE INDEX ix_cliente_edital ON licitacoes.cliente_edital(conta_id,cliente_id);
CREATE INDEX ix_cliente_documento ON licitacoes.documento_editor(conta_id,(conteudo->>'customerId')) WHERE vigente AND tipo='document';

DO $$
DECLARE app_role text;
BEGIN
  FOREACH app_role IN ARRAY ARRAY['fingerence_tenders_local','licitacoes_app'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=app_role) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON licitacoes.cliente, licitacoes.cliente_edital TO %I',app_role);
    END IF;
  END LOOP;
END $$;
