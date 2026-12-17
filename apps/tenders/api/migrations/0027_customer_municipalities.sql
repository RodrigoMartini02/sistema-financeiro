-- Cada ficha pertence ao destinatário. Várias secretarias podem usar o mesmo
-- contratante e uma ficha em prospecção ainda pode não ter CNPJ.
-- A chave antiga de 0023 continua protegendo os dados até criar os índices.
CREATE UNIQUE INDEX uq_cliente_destinatario ON licitacoes.cliente (
  conta_id, (coalesce(cnpj, '')),
  (lower(btrim(coalesce(perfil->>'displayName', razao_social)))),
  (lower(btrim(coalesce(perfil->>'city', '')))), (upper(btrim(coalesce(perfil->>'state', ''))))
);
CREATE INDEX ix_cliente_cnpj ON licitacoes.cliente (conta_id, cnpj, arquivado);
ALTER TABLE licitacoes.cliente
  ALTER COLUMN cnpj DROP NOT NULL,
  DROP CONSTRAINT cliente_conta_id_cnpj_key;
