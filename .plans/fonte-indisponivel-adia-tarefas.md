# Plano de Implementação: fonte fora do ar adia as tarefas sem gastar tentativas

## Origem

- Arquivo de especificação: diagnóstico da conversa de 2026-12-20 (TCE-PE respondendo HTTP 503)
- Data do planejamento: 2026-12-20
- Classificação: `backend-only`

## Resumo

Quando um TCE responde 503, o erro vira falha comum: a tarefa gasta uma tentativa e a fila pega o próximo município da mesma fonte, que também falha (41 municípios de PE em 15 minutos). Com isso as tentativas se esgotam numa queda de algumas horas, o servidor fora do ar recebe insistência e as tarefas municipais dos outros TCEs ficam paradas atrás. A indisponibilidade da fonte passa a adiar a tarefa sem gastar tentativa e a pôr a fonte inteira em espera crescente.

## Escopo

### Dentro do escopo

- Erro "fonte indisponível" para HTTP 408, 429, 500, 502, 503 e 504, timeout e quedas de rede nas fontes municipais.
- `municipal-history` sai com o código 69 (EX_UNAVAILABLE) quando a fonte está indisponível.
- O executor da fila trata o código 69: adia a tarefa sem gastar tentativa e adia todas as tarefas reserváveis da mesma fonte. A espera cresce assim: 15 min, 30 min, 1 h, 2 h, até no máximo 6 h. Ela volta a 15 min quando uma tarefa da fonte é concluída.
- Mensagens de log, mensagem do código 75 e README.

### Fora do escopo

- Diários e PNCP, que já têm controle próprio de novas tentativas.
- Alerta do supervisor para fonte em espera prolongada.
- Alterar as tarefas que já existem no banco.

## Impacto por área

### Frontend

Sem impacto esperado.

### Backend

- `src/collector/sourceErrors.ts` (novo): `SourceUnavailableError`, `sourceHttpError(fonte, status)` e `isSourceUnavailable(error)`, que reconhece timeout e erros de rede.
- `tcePeSource.ts`, `tceRnSource.ts`, `municipalSources.ts` (`fetchSource`) e `municipalSourceIo.ts`: passam a usar `sourceHttpError` e a converter timeout e erros de rede.
- `runs.ts`: a falha fatal causada por indisponibilidade marca `details.sourceUnavailable = true`.
- `cli.ts`: `municipal-history` com `sourceUnavailable` sai com o código 69. Um erro não tratado de indisponibilidade também sai com 69.
- `jobRunner.ts`: `SOURCE_UNAVAILABLE_EXIT_CODE = 69`, `SourceUnavailableJobError` (subclasse de `DeferredJobError`), `sourceCooldownMs(seguidas)` e um contador por fonte durante a rodada.
- `jobCommands.ts`: mapear o código 69.
- `jobQueue.ts`: `deferCollectionSource(db, fonte, ate)` define `greatest(proxima_tentativa_em, ate)` para as tarefas reserváveis da fonte.

### Banco de dados

Sem migration. Só atualiza `proxima_tentativa_em` das tarefas da fonte.

### Infra/Deploy

Nova versão do coletor no PC e reinício da fila, como de costume.

## Testes necessários

- Classificação: 503, 429 e timeout contam como indisponibilidade; 404 e formato inválido não contam.
- Código de saída do `municipal-history`.
- Executor: o código 69 adia sem gastar tentativa, adia a fonte, faz a espera crescer e zerar, e não afeta as outras fontes.
- Teste de banco de `deferCollectionSource` (pulado sem Postgres local).

## Riscos e pontos de atenção

- Um 503 permanente nunca vira falha definitiva. A espera chega a 6 h e a indisponibilidade aparece no log da fila.
- O adiamento atualiza cerca de 1.100 linhas da fonte num único UPDATE.

## Critérios de aceite do plano

- Um TCE fora do ar não gasta tentativas nem segura a fila. As outras fontes continuam trabalhando.
- Os testes e o build passam.

## Observações para a skill implementar

- Não executar migrations. Não alterar `.env`.
