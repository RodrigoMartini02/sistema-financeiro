-- Os produtos novos usam a chave interna. Códigos anteriores continuam únicos por conta.
ALTER TABLE licitacoes.produto_comercial ALTER COLUMN codigo DROP NOT NULL;
