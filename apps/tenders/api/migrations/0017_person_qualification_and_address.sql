ALTER TABLE licitacoes.pessoa
    ADD COLUMN rg varchar(30),
    ADD COLUMN orgao_expedidor varchar(40),
    ADD COLUMN uf_emissao_rg varchar(2),
    ADD COLUMN nacionalidade varchar(80),
    ADD COLUMN estado_civil varchar(60),
    ADD COLUMN profissao varchar(120),
    ADD COLUMN cep varchar(8),
    ADD COLUMN logradouro varchar(200),
    ADD COLUMN numero varchar(20),
    ADD COLUMN complemento varchar(200),
    ADD COLUMN bairro varchar(100),
    ADD COLUMN municipio varchar(100),
    ADD COLUMN uf varchar(2);
