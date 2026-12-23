-- Tipos de documento cadastrados por conta. Substitui o catálogo fixo do código: documento.tipo passa a apontar para um
-- tipo da própria conta (FK composta), e a assinatura deixa de depender do prefixo DECLARACAO_ (o serviço confere a página).
CREATE TABLE licitacoes.tipo_documento (
  conta_id integer NOT NULL REFERENCES public.contas(id) ON DELETE CASCADE,
  codigo varchar(30) NOT NULL CHECK (codigo ~ '^[A-Z0-9_]{1,30}$'),
  nome varchar(120) NOT NULL CHECK (btrim(nome) <> ''),
  pagina varchar(12) NOT NULL,
  titular varchar(7) NOT NULL DEFAULT 'EMPRESA',
  exige_validade boolean NOT NULL DEFAULT false,
  validade_padrao_dias smallint,
  substitui_anterior boolean NOT NULL DEFAULT false,
  por_exercicio boolean NOT NULL DEFAULT false,
  vincula_contrato boolean NOT NULL DEFAULT false,
  link_emissor varchar(300),
  arquivado_em timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conta_id, codigo),
  CONSTRAINT tipo_documento_pagina CHECK (pagina IN ('proposta', 'habilitacao', 'declaracoes', 'orcamento')),
  CONSTRAINT tipo_documento_titular CHECK (titular IN ('EMPRESA', 'PESSOA')),
  CONSTRAINT tipo_documento_validade CHECK (validade_padrao_dias IS NULL OR validade_padrao_dias BETWEEN 1 AND 3650)
);
CREATE UNIQUE INDEX ux_tipo_documento_nome ON licitacoes.tipo_documento (conta_id, lower(nome));

-- Um exemplo por página para cada conta com o módulo.
INSERT INTO licitacoes.tipo_documento
  (conta_id, codigo, nome, pagina, exige_validade, validade_padrao_dias, substitui_anterior, link_emissor)
SELECT c.conta_id, t.codigo, t.nome, t.pagina, t.exige_validade, t.validade, t.substitui, t.link
FROM licitacoes.conta_habilitada c
CROSS JOIN (VALUES
  ('PROPOSTA_COMERCIAL', 'Proposta comercial', 'proposta', false, NULL::smallint, false, NULL),
  ('CERTIDAO_FEDERAL', 'Certidão Negativa de Débitos Federais', 'habilitacao', true, 180::smallint, true,
    'https://www.gov.br/pt-br/servicos/emitir-certidao-de-regularidade-fiscal'),
  ('DECLARACAO_ME_EPP', 'Declaração de ME/EPP', 'declaracoes', false, NULL::smallint, false, NULL),
  ('ORCAMENTO', 'Orçamento', 'orcamento', false, NULL::smallint, false, NULL)
) AS t(codigo, nome, pagina, exige_validade, validade, substitui, link)
ON CONFLICT DO NOTHING;

-- Códigos antigos ainda gravados (dados de teste não limpos) viram tipos da conta, para a FK não falhar. O nome é o código;
-- a conta renomeia, reclassifica ou arquiva depois.
INSERT INTO licitacoes.tipo_documento (conta_id, codigo, nome, pagina, titular)
SELECT DISTINCT d.conta_id, d.tipo, d.tipo,
  CASE WHEN d.tipo = 'DECLARACAO' OR d.tipo LIKE 'DECLARACAO\_%' THEN 'declaracoes'
       WHEN d.tipo = 'PROPOSTA_COMERCIAL' THEN 'proposta'
       ELSE 'habilitacao' END,
  CASE WHEN bool_or(d.pessoa_id IS NOT NULL) OVER (PARTITION BY d.conta_id, d.tipo) THEN 'PESSOA' ELSE 'EMPRESA' END
FROM licitacoes.documento d
ON CONFLICT DO NOTHING;

ALTER TABLE licitacoes.documento
  DROP CONSTRAINT documento_estado_declaracao,
  ADD CONSTRAINT documento_tipo_fkey FOREIGN KEY (conta_id, tipo) REFERENCES licitacoes.tipo_documento (conta_id, codigo);

DO $$
DECLARE app_role text;
BEGIN
  FOREACH app_role IN ARRAY ARRAY['fingerence_tenders_local','licitacoes_app'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=app_role) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON licitacoes.tipo_documento TO %I', app_role);
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='licitacoes_coletor') THEN
    GRANT SELECT ON licitacoes.tipo_documento TO licitacoes_coletor;
  END IF;
END $$;
