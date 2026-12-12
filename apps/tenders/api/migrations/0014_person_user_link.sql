ALTER TABLE licitacoes.pessoa
    ADD COLUMN usuario_id integer REFERENCES public.usuarios(id) ON DELETE SET NULL,
    ADD CONSTRAINT pessoa_conta_usuario_key UNIQUE (conta_id, usuario_id);
