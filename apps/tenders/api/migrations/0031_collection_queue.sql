-- Fila única da coleta e mapa de cobertura por município (plano .plans/coleta-estruturada-licitacoes.md).
-- Tabelas globais: dados públicos de coleta, sem conta e sem dado pessoal.
-- Os valores dos CHECK seguem COLLECTION_JOB_KINDS, COLLECTION_JOB_STATES e COVERAGE_STATUSES em src/domains.ts.

CREATE TABLE licitacoes.coleta_tarefa (
    id bigserial PRIMARY KEY,
    chave text NOT NULL UNIQUE CHECK (length(chave) BETWEEN 1 AND 200),
    tipo varchar(30) NOT NULL CHECK (tipo IN ('PNCP_DIARIA', 'DIARIO_COLETA', 'DIARIO_PUBLICACAO', 'FONTE_MUNICIPAL')),
    fonte varchar(60) NOT NULL CHECK (length(fonte) BETWEEN 1 AND 60),
    recorte jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(recorte) = 'object'),
    prioridade smallint NOT NULL CHECK (prioridade BETWEEN 0 AND 1000),
    estado varchar(20) NOT NULL DEFAULT 'PENDENTE'
        CHECK (estado IN ('PENDENTE', 'EXECUTANDO', 'AGUARDANDO', 'CONCLUIDA', 'FALHOU', 'PAUSADA')),
    tentativas integer NOT NULL DEFAULT 0 CHECK (tentativas >= 0),
    max_tentativas integer NOT NULL DEFAULT 5 CHECK (max_tentativas BETWEEN 1 AND 100),
    proxima_tentativa_em timestamptz NOT NULL DEFAULT now(),
    iniciada_em timestamptz,
    batimento_em timestamptz,
    concluida_em timestamptz,
    executor text,
    execucao_id bigint REFERENCES licitacoes.coleta_execucao(id) ON DELETE SET NULL,
    erro text,
    detalhes jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detalhes) = 'object'),
    criada_em timestamptz NOT NULL DEFAULT now(),
    atualizada_em timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT coleta_tarefa_executando CHECK (estado <> 'EXECUTANDO' OR (iniciada_em IS NOT NULL AND batimento_em IS NOT NULL))
);

-- A próxima tarefa: menor prioridade primeiro, depois a que espera há mais tempo.
CREATE INDEX coleta_tarefa_proxima ON licitacoes.coleta_tarefa (prioridade, proxima_tentativa_em, id)
    WHERE estado IN ('PENDENTE', 'AGUARDANDO');
-- O supervisor procura tarefas em execução sem batimento recente.
CREATE INDEX coleta_tarefa_batimento ON licitacoes.coleta_tarefa (batimento_em) WHERE estado = 'EXECUTANDO';
CREATE INDEX coleta_tarefa_fonte ON licitacoes.coleta_tarefa (fonte, estado);

CREATE TABLE licitacoes.coleta_cobertura (
    municipio_ibge char(7) NOT NULL CHECK (municipio_ibge ~ '^[1-5][0-9]{6}$'),
    fonte varchar(60) NOT NULL CHECK (length(fonte) BETWEEN 1 AND 60),
    situacao varchar(20) NOT NULL DEFAULT 'PENDENTE'
        CHECK (situacao IN ('EM_DIA', 'ATRASADA', 'PENDENTE', 'SEM_FONTE', 'BLOQUEADA')),
    coletado_ate date,
    ultima_coleta_em timestamptz,
    detalhes jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detalhes) = 'object'),
    atualizada_em timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (municipio_ibge, fonte)
);

CREATE INDEX coleta_cobertura_fonte ON licitacoes.coleta_cobertura (fonte, situacao);

DO $grant$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_coletor') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON licitacoes.coleta_tarefa TO licitacoes_coletor;
        GRANT USAGE, SELECT ON SEQUENCE licitacoes.coleta_tarefa_id_seq TO licitacoes_coletor;
        GRANT SELECT, INSERT, UPDATE ON licitacoes.coleta_cobertura TO licitacoes_coletor;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_app') THEN
        GRANT SELECT ON licitacoes.coleta_tarefa, licitacoes.coleta_cobertura TO licitacoes_app;
    END IF;
END
$grant$;
