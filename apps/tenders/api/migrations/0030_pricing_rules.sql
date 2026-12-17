-- Preserva as revisões já vinculadas e a FK composta da 0026.
ALTER TABLE licitacoes.orcamento_revisao
  ALTER COLUMN tabela_id DROP NOT NULL,
  ALTER COLUMN versao DROP NOT NULL,
  ADD CONSTRAINT orcamento_tabela_par CHECK ((tabela_id IS NULL) = (versao IS NULL));

CREATE TABLE licitacoes.regra_preco (
  conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
  id uuid NOT NULL, versao integer NOT NULL CHECK (versao > 0),
  atual boolean NOT NULL, ativa boolean NOT NULL,
  nome text NOT NULL, criterio text NOT NULL CHECK (criterio IN ('population','revenueCents','fleetSize','employees')),
  faixas jsonb NOT NULL CHECK (jsonb_typeof(faixas) = 'array' AND jsonb_array_length(faixas) BETWEEN 1 AND 100),
  PRIMARY KEY (conta_id, id, versao)
);
CREATE UNIQUE INDEX regra_preco_atual ON licitacoes.regra_preco(conta_id, id) WHERE atual;
CREATE INDEX regra_preco_lista ON licitacoes.regra_preco(conta_id, ativa, nome, id) WHERE atual;

CREATE TABLE licitacoes.regra_preco_produto (
  conta_id integer NOT NULL, regra_id uuid NOT NULL, versao integer NOT NULL,
  produto_id uuid NOT NULL, base_centavos bigint NOT NULL CHECK (base_centavos BETWEEN 1 AND 99999999999),
  vigente boolean NOT NULL,
  PRIMARY KEY (conta_id, regra_id, versao, produto_id),
  FOREIGN KEY (conta_id, regra_id, versao) REFERENCES licitacoes.regra_preco(conta_id, id, versao) ON DELETE CASCADE,
  FOREIGN KEY (conta_id, produto_id) REFERENCES licitacoes.produto_comercial(conta_id, id)
);
CREATE UNIQUE INDEX regra_produto_vigente ON licitacoes.regra_preco_produto(conta_id, produto_id) WHERE vigente;

DO $$
DECLARE app_role text;
BEGIN
  FOREACH app_role IN ARRAY ARRAY['fingerence_tenders_local','licitacoes_app'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=app_role) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE (atual) ON licitacoes.regra_preco TO %I',app_role);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE (vigente) ON licitacoes.regra_preco_produto TO %I',app_role);
    END IF;
  END LOOP;
END $$;
