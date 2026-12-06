ALTER TABLE licitacoes.acompanhamento
    DROP CONSTRAINT acompanhamento_status_check,
    ADD CONSTRAINT acompanhamento_status_check
    CHECK (status IN ('INTERESSE', 'ANALISAR', 'PARTICIPAR', 'PARTICIPEI', 'DESCARTADO'));
