-- 0042: estado das fontes da fila para o supervisor (plano .plans/supervisor-com-autocorrecao.md).
--
-- NÃO DESTRUTIVA. Só cria licitacoes.coleta_fonte_estado, uma linha por fonte: quem pausou (supervisor ou manual) e
-- quando, a tarefa de teste (canário) que decide se a fonte voltou e quando ela foi retomada. Tabela global: dados
-- públicos de coleta, sem conta e sem dado pessoal. Os valores do CHECK seguem COLLECTION_SOURCE_PAUSE_ORIGINS em
-- src/domains.ts.
--
-- Ordem: aplicar ANTES de publicar no PC a versão do coletor deste plano. A versão anterior não lê a tabela; a nova,
-- sem ela, segue com as regras antigas (só pausa) e avisa.
--
-- Aplicar com o runner (o runner abre a transação; não colocar BEGIN/COMMIT aqui):
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0042 --banco local --projeto tenders
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0042 --banco producao --projeto tenders --confirmo
--
-- ATENCAO: nao executar sem confirmacao explicita do usuario. O ambiente pode estar apontando para producao.
-- Nao editar depois de aplicada: o runner guarda a assinatura do arquivo.

CREATE TABLE licitacoes.coleta_fonte_estado (
    fonte varchar(60) PRIMARY KEY CHECK (length(fonte) BETWEEN 1 AND 60),
    pausa_origem varchar(20) CHECK (pausa_origem IN ('supervisor', 'manual')),
    pausada_em timestamptz,
    retomada_em timestamptz,
    canario_tarefa_id bigint REFERENCES licitacoes.coleta_tarefa(id) ON DELETE SET NULL,
    canario_tentativas integer CHECK (canario_tentativas >= 0),
    canario_falhas integer NOT NULL DEFAULT 0 CHECK (canario_falhas >= 0),
    proximo_canario_em timestamptz,
    atualizada_em timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT coleta_fonte_estado_pausa CHECK ((pausa_origem IS NULL) = (pausada_em IS NULL))
);

DO $grant$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_coletor') THEN
        GRANT SELECT, INSERT, UPDATE ON licitacoes.coleta_fonte_estado TO licitacoes_coletor;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'licitacoes_app') THEN
        GRANT SELECT ON licitacoes.coleta_fonte_estado TO licitacoes_app;
    END IF;
END
$grant$;
