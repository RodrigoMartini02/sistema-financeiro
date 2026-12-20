# Plano de Implementação: aviso do PNCP e travas órfãs dos coletores de diários

## Origem

- Contexto: primeira execução da fila única da coleta no PC, em 20/12/2026 (plano `.plans/coleta-estruturada-licitacoes.md`).
- Data do planejamento: 2026-12-20
- Classificação: `backend-only` (sem banco)

## Resumo

1. O supervisor da fila acusa "PNCP atrasado" sempre que o PNCP nunca terminou pela fila. Com isso a fila nova já nasce atrasada e o aviso falso se repete a cada 10 minutos, no painel e no Windows.
2. Os coletores de diários criam uma trava `.pid` e só a apagam quando saem normalmente. Se um processo morre, a trava fica para trás, a próxima execução falha com `EEXIST` e a fila esgota as tentativas da tarefa.

## Escopo

### Dentro do escopo

- O prazo de 36 h do PNCP passa a contar a partir da última conclusão. Sem conclusão, conta a partir da primeira tarefa do PNCP na fila.
- Uma trava comum (`scripts/diaries/pidLock.cjs`) para `arquivar-diarios-r2.cjs`, `coletar-sigpub.cjs` e `coletar-diarios-regionais.cjs`. Ela assume a trava cujo processo não existe mais e recusa quando o processo ainda está vivo.
- Testes das duas regras.

### Fora do escopo

- Evitar notificações repetidas do mesmo aviso.
- A trava `fila-uf-ano\execucao.pid`, do orquestrador antigo, que a fila não usa.
- Mudanças de banco ou de tarefas agendadas, além de reapontá-las para a nova versão.

## Estratégia de implementação

1. Em `queueSupervisor.ts`:
   - Mudar a assinatura para `pncpIsLate(lastCompletedAt, firstQueuedAt, now, lateAfterMs)`. A referência é `lastCompletedAt ?? firstQueuedAt`; sem nenhuma das duas, não há atraso.
   - Consultar `min(criada_em)` das tarefas `PNCP_DIARIA`.
   - A mensagem sem conclusão passa a informar a data de referência.
2. Criar `pidLock.cjs`, com `acquirePidLock(file)` e `releasePidLock(lock, file)`:
   - Cria o arquivo com `wx`.
   - Se der `EEXIST`, lê o número do processo e verifica-o com `process.kill(pid, 0)`; `EPERM` conta como vivo.
   - Se o processo está morto ou o conteúdo é inválido, remove a trava e tenta mais uma vez.
3. Os três coletores passam a usar `pidLock.cjs`, com os mesmos nomes de arquivo.
4. Testes: `queueSupervisor.test.ts` e o novo `pidLock.test.ts`.
5. Validação: typecheck, testes da API e build.
6. Envio: commit, pull, push na branch e no `main`, publicação da versão e reapontamento das tarefas com os mesmos limites (2560 MB e 6000 MB). A execução em andamento não é interrompida.

## Riscos e pontos de atenção

- Se o Windows reaproveitar o número de um processo morto, a trava parece viva e a execução é recusada, como hoje. O erro fica do lado seguro.
- Se dois processos removerem a mesma trava morta ao mesmo tempo, a criação com `wx` garante que só um a assume.
- O aviso do painel usa a mesma regra e também deixa de mostrar o atraso falso.

## Critérios de aceite

- Com o PNCP na fila há menos de 36 h e sem conclusão, não há aviso. Passadas 36 h, o aviso aparece.
- Com trava de processo morto, o coletor roda. Com processo vivo, recusa com mensagem clara.
- Typecheck, testes e build passam. A nova versão é publicada e as tarefas apontam para ela.
