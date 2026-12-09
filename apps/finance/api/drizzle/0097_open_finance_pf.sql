CREATE TABLE conexoes_bancarias (
  id SERIAL PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  conta_id INTEGER NOT NULL REFERENCES contas(id) ON DELETE CASCADE,
  item_externo UUID NOT NULL,
  conta_externa UUID NOT NULL,
  identificador_conta TEXT,
  nome VARCHAR(120) NOT NULL,
  data_inicial DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting',
  conciliacao_automatica BOOLEAN NOT NULL DEFAULT FALSE,
  consentimento_expira_em TIMESTAMPTZ,
  ultima_sincronizacao TIMESTAMPTZ,
  CONSTRAINT conexoes_bancarias_item_conta_unique UNIQUE (item_externo, conta_externa),
  CONSTRAINT conexoes_bancarias_carteira_identificador_unique UNIQUE (conta_id, identificador_conta)
);
CREATE INDEX conexoes_bancarias_usuario_conta_idx ON conexoes_bancarias(usuario_id, conta_id);

CREATE TABLE movimentacoes_bancarias (
  id SERIAL PRIMARY KEY,
  conexao_id INTEGER NOT NULL REFERENCES conexoes_bancarias(id) ON DELETE CASCADE,
  transacao_externa UUID NOT NULL,
  id_instituicao TEXT,
  item_externo UUID NOT NULL,
  descricao VARCHAR(255) NOT NULL,
  descricao_normalizada TEXT NOT NULL,
  valor NUMERIC(10, 2) NOT NULL,
  data_movimentacao DATE NOT NULL,
  direcao TEXT NOT NULL,
  metodo TEXT,
  tipo TEXT NOT NULL,
  status_banco TEXT NOT NULL,
  conciliacao TEXT NOT NULL DEFAULT 'review',
  requer_revisao BOOLEAN NOT NULL DEFAULT FALSE,
  despesa_id INTEGER REFERENCES despesas(id) ON DELETE SET NULL,
  receita_id INTEGER REFERENCES receitas(id) ON DELETE SET NULL,
  CONSTRAINT movimentacoes_bancarias_conexao_transacao_unique UNIQUE (conexao_id, transacao_externa),
  CONSTRAINT movimentacoes_bancarias_despesa_unique UNIQUE (despesa_id),
  CONSTRAINT movimentacoes_bancarias_receita_unique UNIQUE (receita_id),
  CONSTRAINT movimentacoes_bancarias_um_lancamento CHECK (despesa_id IS NULL OR receita_id IS NULL)
);
CREATE INDEX movimentacoes_bancarias_conexao_data_idx ON movimentacoes_bancarias(conexao_id, data_movimentacao, id);
CREATE INDEX movimentacoes_bancarias_provedor_idx ON movimentacoes_bancarias(conexao_id, id_instituicao);

CREATE TABLE regras_conciliacao_bancaria (
  id SERIAL PRIMARY KEY,
  conexao_id INTEGER NOT NULL REFERENCES conexoes_bancarias(id) ON DELETE CASCADE,
  descricao_normalizada TEXT NOT NULL,
  direcao TEXT NOT NULL,
  metodo TEXT NOT NULL,
  categoria_id INTEGER REFERENCES categorias(id) ON DELETE CASCADE,
  classificacao_id INTEGER REFERENCES classificacoes_receita(id) ON DELETE CASCADE,
  CONSTRAINT regras_conciliacao_bancaria_match_unique UNIQUE (conexao_id, direcao, descricao_normalizada, metodo),
  CONSTRAINT regras_conciliacao_bancaria_categoria CHECK (
    (direcao = 'credit' AND classificacao_id IS NOT NULL AND categoria_id IS NULL)
    OR (direcao = 'debit' AND categoria_id IS NOT NULL AND classificacao_id IS NULL)
  )
);

CREATE TABLE eventos_sincronizacao_bancaria (
  conexao_id INTEGER NOT NULL REFERENCES conexoes_bancarias(id) ON DELETE CASCADE,
  evento_id TEXT NOT NULL,
  tipo TEXT NOT NULL,
  item_externo UUID NOT NULL,
  ids_transacoes JSONB,
  transacoes_desde TIMESTAMPTZ,
  tentativas INTEGER NOT NULL DEFAULT 0,
  executar_apos TIMESTAMPTZ NOT NULL DEFAULT now(),
  concluido_em TIMESTAMPTZ,
  CONSTRAINT eventos_sincronizacao_bancaria_unique UNIQUE (conexao_id, evento_id)
);
CREATE INDEX eventos_sincronizacao_bancaria_pendentes_idx ON eventos_sincronizacao_bancaria(executar_apos) WHERE concluido_em IS NULL;
