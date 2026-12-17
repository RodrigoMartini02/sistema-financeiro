-- A 0026 criou a restrição sem nome explícito. Identifique somente a regra do par PDF/Word.
-- Os arquivos antigos continuam vinculados. Uma nova emissão pode conter apenas o PDF.
DO $$
DECLARE
  pair_constraint name;
BEGIN
  SELECT conname INTO STRICT pair_constraint
  FROM pg_constraint
  WHERE conrelid = 'licitacoes.orcamento_revisao'::regclass
    AND contype = 'c'
    AND pg_get_expr(conbin, conrelid) = '((pdf_id IS NULL) = (word_id IS NULL))';

  EXECUTE format(
    'ALTER TABLE licitacoes.orcamento_revisao
       DROP CONSTRAINT %I,
       ADD CONSTRAINT orcamento_revisao_word_requer_pdf CHECK (word_id IS NULL OR pdf_id IS NOT NULL)',
    pair_constraint
  );
END $$;
