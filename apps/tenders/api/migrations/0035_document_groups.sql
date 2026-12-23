-- 0035: grupo e tipos padrão do sistema nos tipos de documento (plano .plans/documentos-B-tipos-e-validade.md).
--
-- Primeira das duas etapas da task B. É ADITIVA e compatível com o código anterior:
--   - tipo_documento ganha `grupo` (EMPRESA, CERTIDOES, CONTABEIS, PESSOAIS; só habilitação usa outro que não EMPRESA) e
--     `sistema` (tipos padrão, fixos e iguais em toda conta). O grupo é preenchido pelos atributos atuais.
--   - Os 9 tipos padrão são gravados em cada conta (cópia por conta: a FK documento (conta_id, tipo) continua valendo).
--     As colunas antigas recebem valores compatíveis, para o código anterior tratá-los como hoje.
--   - Tipo livre com o mesmo nome de um tipo padrão é renomeado para "<nome> — da conta".
--   - Documentos sem emissão ou sem vencimento recebem as datas: emissão = dia em que foi enviado (Brasília); vencimento =
--     revisão gravada ou emissão + 60 dias.
--   - notificacao.tipo passa a aceitar DOCUMENTO_VENCE_5D (os antigos continuam aceitos até a 0036).
-- A 0036 apaga as colunas antigas e torna as datas obrigatórias, DEPOIS do deploy da task B e do coletor do PC.
--
-- Ordem: aplicar ANTES do deploy da task B (o código novo lê `grupo` e `sistema`).
--
-- Aplicar com o runner (o runner abre a transação; não colocar BEGIN/COMMIT aqui):
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0035 --banco local --projeto tenders
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0035 --banco producao --projeto tenders --confirmo
--
-- ATENCAO: nao executar sem confirmacao explicita do usuario. O ambiente pode estar apontando para producao.
-- Nao editar depois de aplicada: o runner guarda a assinatura do arquivo.

ALTER TABLE licitacoes.tipo_documento
  ADD COLUMN grupo varchar(10) NOT NULL DEFAULT 'EMPRESA',
  ADD COLUMN sistema boolean NOT NULL DEFAULT false;

UPDATE licitacoes.tipo_documento
SET grupo = CASE
  WHEN pagina <> 'habilitacao' THEN 'EMPRESA'
  WHEN titular = 'PESSOA' THEN 'PESSOAIS'
  WHEN por_exercicio THEN 'CONTABEIS'
  WHEN exige_validade THEN 'CERTIDOES'
  ELSE 'EMPRESA'
END;

ALTER TABLE licitacoes.tipo_documento
  ADD CONSTRAINT tipo_documento_grupo CHECK (grupo IN ('EMPRESA', 'CERTIDOES', 'CONTABEIS', 'PESSOAIS')),
  ADD CONSTRAINT tipo_documento_grupo_pagina CHECK (pagina = 'habilitacao' OR grupo = 'EMPRESA');

-- Os 9 tipos padrão (mesma lista de SYSTEM_DOCUMENT_TYPES em src/domains.ts).
-- Tipo livre com o nome de um tipo padrão: o nome é único por conta (ux_tipo_documento_nome).
UPDATE licitacoes.tipo_documento t
SET nome = left(t.nome, 106) || ' — da conta', atualizado_em = now()
FROM (VALUES
  ('CARTAO_CNPJ', 'Cartão CNPJ', 'EMPRESA'),
  ('CONTRATO_SOCIAL', 'Contrato Social', 'EMPRESA'),
  ('ALTERACAO_CONTRATUAL', 'Alteração contratual', 'EMPRESA'),
  ('BALANCO', 'Balanço patrimonial', 'CONTABEIS'),
  ('ATESTADO_CAPACIDADE', 'Atestado de capacidade técnica', 'EMPRESA'),
  ('DOCUMENTO_PESSOAL', 'Documento pessoal', 'PESSOAIS'),
  ('VINCULO_EMPRESA', 'Vínculo com a empresa', 'PESSOAIS'),
  ('CERTIFICACAO', 'Certificação', 'PESSOAIS'),
  ('PROCURACAO', 'Procuração', 'PESSOAIS')
) AS p(codigo, nome, grupo)
WHERE lower(t.nome) = lower(p.nome) AND t.codigo <> p.codigo;

INSERT INTO licitacoes.tipo_documento
  (conta_id, codigo, nome, pagina, grupo, sistema, titular, por_exercicio, vincula_contrato)
SELECT c.conta_id, p.codigo, p.nome, 'habilitacao', p.grupo, true,
  CASE WHEN p.grupo = 'PESSOAIS' THEN 'PESSOA' ELSE 'EMPRESA' END,
  p.codigo = 'BALANCO',
  p.codigo = 'ATESTADO_CAPACIDADE'
FROM (
  SELECT conta_id FROM licitacoes.conta_habilitada
  UNION
  SELECT conta_id FROM licitacoes.tipo_documento
) c
CROSS JOIN (VALUES
  ('CARTAO_CNPJ', 'Cartão CNPJ', 'EMPRESA'),
  ('CONTRATO_SOCIAL', 'Contrato Social', 'EMPRESA'),
  ('ALTERACAO_CONTRATUAL', 'Alteração contratual', 'EMPRESA'),
  ('BALANCO', 'Balanço patrimonial', 'CONTABEIS'),
  ('ATESTADO_CAPACIDADE', 'Atestado de capacidade técnica', 'EMPRESA'),
  ('DOCUMENTO_PESSOAL', 'Documento pessoal', 'PESSOAIS'),
  ('VINCULO_EMPRESA', 'Vínculo com a empresa', 'PESSOAIS'),
  ('CERTIFICACAO', 'Certificação', 'PESSOAIS'),
  ('PROCURACAO', 'Procuração', 'PESSOAIS')
) AS p(codigo, nome, grupo)
ON CONFLICT (conta_id, codigo) DO UPDATE
SET nome = EXCLUDED.nome, pagina = 'habilitacao', grupo = EXCLUDED.grupo, sistema = true, titular = EXCLUDED.titular,
  por_exercicio = EXCLUDED.por_exercicio, vincula_contrato = EXCLUDED.vincula_contrato, arquivado_em = NULL,
  atualizado_em = now();

UPDATE licitacoes.documento
SET emitido_em = (criado_em AT TIME ZONE 'America/Sao_Paulo')::date
WHERE emitido_em IS NULL;

UPDATE licitacoes.documento
SET valido_ate = coalesce(revisar_em, emitido_em + 60), revisar_em = NULL
WHERE valido_ate IS NULL;

ALTER TABLE licitacoes.notificacao DROP CONSTRAINT notificacao_tipo_check;

ALTER TABLE licitacoes.notificacao
  ADD CONSTRAINT notificacao_tipo_check CHECK (
    tipo IN (
      'NOVO_EDITAL',
      'EDITAL_ALTERADO',
      'PRAZO_3D',
      'PRAZO_1D',
      'CONTRATO_VENCE_90D',
      'CONTRATO_VENCE_30D',
      'CONTRATO_ALTERADO',
      'CONTRATO_NOVO_CONCORRENTE',
      'DOCUMENTO_VENCE_30D',
      'DOCUMENTO_VENCE_7D',
      'DOCUMENTO_VENCE_5D'
    )
  );
