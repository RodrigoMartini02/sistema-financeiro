-- Dados da nova área de Documentação. As linhas e os arquivos existentes são preservados.
CREATE TABLE licitacoes.proposta_rascunho (
    conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
    id uuid NOT NULL,
    nome varchar(120) NOT NULL,
    revisao integer NOT NULL DEFAULT 1 CHECK (revisao > 0),
    atualizado_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (conta_id, id)
);

CREATE INDEX ix_proposta_rascunho_conta_atualizado
    ON licitacoes.proposta_rascunho (conta_id, atualizado_em DESC, id);

CREATE TABLE licitacoes.proposta_rascunho_item (
    conta_id integer NOT NULL,
    proposta_id uuid NOT NULL,
    posicao integer NOT NULL CHECK (posicao >= 0),
    numero varchar(20) NOT NULL,
    descricao varchar(1200) NOT NULL,
    unidade varchar(32) NOT NULL,
    quantidade numeric(18, 6) CHECK (quantidade > 0),
    valor_unitario numeric(18, 6) CHECK (valor_unitario >= 0),
    desconto numeric(9, 6) CHECK (desconto BETWEEN 0 AND 100),
    valor_total numeric(14, 2) CHECK (valor_total >= 0),
    base varchar(5) NOT NULL CHECK (base IN ('price', 'total')),
    PRIMARY KEY (conta_id, proposta_id, posicao),
    FOREIGN KEY (conta_id, proposta_id)
        REFERENCES licitacoes.proposta_rascunho (conta_id, id) ON DELETE CASCADE
);

ALTER TABLE licitacoes.documento
    ADD COLUMN assinatura_confirmada_em timestamptz,
    ADD COLUMN substituido_em timestamptz,
    ADD CONSTRAINT documento_estado_declaracao
        CHECK (tipo = 'DECLARACAO' OR (assinatura_confirmada_em IS NULL AND substituido_em IS NULL));

-- A autorização por conta segue a API do produto. O coletor não acessa rascunhos.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fingerence_tenders_local') THEN
        GRANT SELECT, INSERT, UPDATE ON licitacoes.proposta_rascunho TO fingerence_tenders_local;
        GRANT SELECT, INSERT, DELETE ON licitacoes.proposta_rascunho_item TO fingerence_tenders_local;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_app') THEN
        GRANT SELECT, INSERT, UPDATE ON licitacoes.proposta_rascunho TO licitacoes_app;
        GRANT SELECT, INSERT, DELETE ON licitacoes.proposta_rascunho_item TO licitacoes_app;
    END IF;
END $$;
