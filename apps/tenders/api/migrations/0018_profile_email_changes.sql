CREATE TABLE public.troca_email_perfil (
  usuario_id INTEGER PRIMARY KEY REFERENCES public.usuarios(id) ON DELETE CASCADE,
  conta_id INTEGER NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
  pedido_id UUID NOT NULL,
  email_atual VARCHAR(255) NOT NULL,
  novo_email VARCHAR(255) NOT NULL,
  versao_senha INTEGER NOT NULL,
  hash_codigo VARCHAR(64) NOT NULL,
  expira_em TIMESTAMP WITH TIME ZONE NOT NULL,
  tentativas INTEGER NOT NULL DEFAULT 0 CHECK (tentativas BETWEEN 0 AND 5)
);

REVOKE ALL ON TABLE public.troca_email_perfil FROM PUBLIC;
