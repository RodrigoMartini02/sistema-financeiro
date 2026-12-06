ALTER TABLE licitacoes.notificacao ADD COLUMN contexto jsonb;
ALTER TABLE licitacoes.notificacao ADD COLUMN email_enviado_em timestamptz;
ALTER TABLE licitacoes.notificacao ADD COLUMN resumo_enviado_em timestamptz;
ALTER TABLE licitacoes.busca_salva_contrato ADD COLUMN total_novos integer;

CREATE TABLE licitacoes.notificacao_preferencia (
    conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
    usuario_id integer NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    categoria varchar(20) NOT NULL CHECK (categoria IN ('notices', 'competitors', 'deadlines', 'documents')),
    sino boolean NOT NULL DEFAULT true,
    email boolean NOT NULL DEFAULT false,
    resumo boolean NOT NULL DEFAULT false,
    atualizado_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (conta_id, usuario_id, categoria)
);

CREATE INDEX ix_notificacao_conta_pessoa_data ON licitacoes.notificacao (conta_id, usuario_id, criada_em DESC);
