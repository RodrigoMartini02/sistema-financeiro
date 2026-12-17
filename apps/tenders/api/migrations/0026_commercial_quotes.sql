CREATE TABLE licitacoes.orcamento_sequencia (
  conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
  ano integer NOT NULL, ultimo integer NOT NULL CHECK (ultimo > 0),
  PRIMARY KEY (conta_id, ano)
);
CREATE TABLE licitacoes.orcamento (
  conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
  id uuid NOT NULL, ano integer NOT NULL, numero integer NOT NULL CHECK (numero > 0),
  revisao integer NOT NULL CHECK (revisao > 0), alteracao integer NOT NULL CHECK (alteracao >= revisao),
  PRIMARY KEY (conta_id, id), UNIQUE (conta_id, ano, numero)
);
CREATE TABLE licitacoes.orcamento_revisao (
  conta_id integer NOT NULL, id uuid NOT NULL, revisao integer NOT NULL,
  cliente_id uuid NOT NULL, unidade_id uuid, tabela_id uuid NOT NULL, versao integer NOT NULL,
  data date NOT NULL, vencimento date NOT NULL CHECK (vencimento > data),
  titulo text NOT NULL, cliente text NOT NULL, total bigint CHECK (total >= 0),
  situacao text NOT NULL CHECK (situacao IN ('draft','sent','negotiation','approved','rejected')),
  conteudo jsonb NOT NULL, pdf_id uuid, word_id uuid,
  PRIMARY KEY (conta_id,id,revisao),
  FOREIGN KEY (conta_id,id) REFERENCES licitacoes.orcamento(conta_id,id) ON DELETE CASCADE,
  FOREIGN KEY (conta_id,cliente_id) REFERENCES licitacoes.cliente(conta_id,id),
  FOREIGN KEY (conta_id,unidade_id) REFERENCES licitacoes.cliente(conta_id,id),
  FOREIGN KEY (conta_id,tabela_id,versao) REFERENCES licitacoes.tabela_comercial(conta_id,id,versao),
  FOREIGN KEY (conta_id,pdf_id) REFERENCES licitacoes.arquivo_comercial(conta_id,id),
  FOREIGN KEY (conta_id,word_id) REFERENCES licitacoes.arquivo_comercial(conta_id,id),
  CHECK ((pdf_id IS NULL) = (word_id IS NULL)),
  CHECK (situacao = 'draft' OR pdf_id IS NOT NULL)
);
CREATE INDEX ix_orcamento_cliente ON licitacoes.orcamento_revisao(conta_id,cliente_id,data);
CREATE INDEX ix_orcamento_unidade ON licitacoes.orcamento_revisao(conta_id,unidade_id,data);
CREATE INDEX ix_orcamento_situacao ON licitacoes.orcamento_revisao(conta_id,situacao,vencimento);
CREATE TABLE licitacoes.orcamento_evento (
  conta_id integer NOT NULL, id uuid NOT NULL, revisao integer NOT NULL, alteracao integer NOT NULL,
  usuario_id integer REFERENCES public.usuarios(id) ON DELETE SET NULL,
  acao text NOT NULL, instante timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conta_id,id,alteracao),
  FOREIGN KEY (conta_id,id,revisao) REFERENCES licitacoes.orcamento_revisao(conta_id,id,revisao) ON DELETE CASCADE
);
DO $$
DECLARE app_role text;
BEGIN
  FOREACH app_role IN ARRAY ARRAY['fingerence_tenders_local','licitacoes_app'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=app_role) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON licitacoes.orcamento_sequencia, licitacoes.orcamento TO %I',app_role);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE (situacao, pdf_id, word_id) ON licitacoes.orcamento_revisao TO %I',app_role);
      EXECUTE format('GRANT SELECT, INSERT ON licitacoes.orcamento_evento TO %I',app_role);
    END IF;
  END LOOP;
END $$;
