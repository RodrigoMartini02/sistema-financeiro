-- 0037: dependente e Representante (task E, plano .plans/documentos-E-pessoas-e-papeis.md).
--
-- - A view licitacoes.usuario_com_acesso passa a gravar o papel de quem não é titular como DEPENDENTE (antes, a palavra
--   antiga). Mesmas colunas e tipos; as permissões da view continuam. O coletor e o envio de avisos só comparam com
--   TITULAR, então a troca não depende da ordem do deploy.
-- - Os papéis da pessoa ficam SOCIO, SOCIO_ADMINISTRADOR, REPRESENTANTE e EQUIPE: Representante legal e Procurador viram
--   REPRESENTANTE (quem assinava continua assinando); Responsável técnico e Preposto saem; sem repetir; sem nenhum papel,
--   EQUIPE; EQUIPE sai quando a pessoa tem outro papel.
--
-- Ordem: aplicar LOGO DEPOIS do deploy da task E (o código novo só reconhece REPRESENTANTE como assinante).
--
-- Aplicar com o runner (o runner abre a transação; não colocar BEGIN/COMMIT aqui):
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0037 --banco local --projeto tenders
--   npm --prefix apps/tenders/api run migrations:aplicar -- 0037 --banco producao --projeto tenders --confirmo
--
-- ATENCAO: nao executar sem confirmacao explicita do usuario. O ambiente pode estar apontando para producao.
-- Nao editar depois de aplicada: o runner guarda a assinatura do arquivo.

CREATE OR REPLACE VIEW licitacoes.usuario_com_acesso AS
SELECT c.id AS conta_id, c.usuario_id AS usuario_id, 'TITULAR'::varchar(12) AS papel
  FROM public.contas c
  JOIN public.usuarios u ON u.id = c.usuario_id AND u.status = 'ativo'
 WHERE COALESCE(c.ativo, true)
UNION ALL
SELECT a.conta_id, a.usuario_id, 'DEPENDENTE'::varchar(12)
  FROM licitacoes.acesso_membro a
  JOIN public.conta_membros m ON m.conta_id = a.conta_id AND m.usuario_id = a.usuario_id AND m.status = 'ativo'
  JOIN public.usuarios u ON u.id = a.usuario_id AND u.status = 'ativo';

WITH convertidos AS (
  SELECT p.id,
    ARRAY(
      SELECT papel FROM (
        SELECT CASE WHEN r IN ('REPRESENTANTE_LEGAL', 'PROCURADOR') THEN 'REPRESENTANTE' ELSE r END AS papel, min(ordem) AS ordem
          FROM unnest(p.papeis) WITH ORDINALITY AS u(r, ordem)
         WHERE r NOT IN ('RESPONSAVEL_TECNICO', 'PREPOSTO')
         GROUP BY 1
      ) papeis
      ORDER BY ordem
    ) AS papeis
  FROM licitacoes.pessoa p
  WHERE p.papeis && ARRAY['REPRESENTANTE_LEGAL', 'PROCURADOR', 'RESPONSAVEL_TECNICO', 'PREPOSTO']::text[]
     OR (cardinality(p.papeis) > 1 AND 'EQUIPE' = ANY (p.papeis))
)
UPDATE licitacoes.pessoa p
   SET papeis = CASE WHEN cardinality(array_remove(c.papeis, 'EQUIPE')) > 0 THEN array_remove(c.papeis, 'EQUIPE')
                     ELSE ARRAY['EQUIPE']::text[] END
  FROM convertidos c
 WHERE c.id = p.id;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM licitacoes.pessoa
     WHERE NOT (papeis <@ ARRAY['SOCIO', 'SOCIO_ADMINISTRADOR', 'REPRESENTANTE', 'EQUIPE']::text[])
  ) THEN
    RAISE EXCEPTION 'Há pessoa com papel fora de SOCIO, SOCIO_ADMINISTRADOR, REPRESENTANTE e EQUIPE.';
  END IF;
END $$;
