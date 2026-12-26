# Plano de Implementação: envio dos diários ao R2 no ritmo dos downloads

## Origem

- Arquivo de especificação: diagnóstico da sessão de 25 e 26/12/2026.
  - Logs das tarefas `diario-arquivo-r2` de 22 a 25/12.
  - Inventário da pilha local em 26/12.
- Data do planejamento: `2026-12-26`
- Classificação: `backend-only` (coletor da fila no PC)

## Resumo

A publicação dos diários no sistema ficou parada de 23/12 17:10 a 26/12. Ela só começa com pelo menos 6,7 GB livres no disco, e o C: chegou a 5,3 GB. Quase todo o espaço estava na pasta de trabalho dos diários (`C:\tmp\coletor\levantamentos\cobertura-brasil-20261215`): em 26/12 eram 5.749 PDFs e ZIPs, com 25,2 GB, esperando envio ao R2.

O arquivador nunca falhou. Ele envia cerca de 1,5 arquivo por segundo, mas a fila o roda uma vez por dia com teto de 500 arquivos, começando pelos menores. Isso libera cerca de 0,25 GB por dia. Em dias de busca do acervo, os coletores baixaram até 11 GB.

O plano troca o teto de arquivos por um prazo por rodada, com a fila religando o arquivador até a pilha zerar. Também acrescenta um freio: abaixo de 10 GB livres, a fila deixa de iniciar downloads de diários.

## Escopo

### Dentro do escopo

- `arquivar-diarios-r2.cjs`: opção `--max-minutes N`. Sai com 75 quando o tempo acaba e ainda há arquivos prontos, e com 0 quando a pilha esvazia ou só restam arquivos em espera depois de falha.
- `jobCommands.ts`: a tarefa do arquivador passa a usar `--max-minutes 50` no lugar de `--max-files 500`.
- `jobRunner.ts`: freio de disco. Abaixo de 10 GB livres, as fontes de coleta de diários entram em `busySources` e não são reservadas. O arquivador e as demais fontes seguem.
- Testes e README.

### Fora do escopo

- Apagar arquivo local sem envio confirmado. O arquivador só apaga depois de confirmar, como hoje.
- Mudar a ordem de envio. Os menores continuam primeiro dentro de cada rodada.
- Os limites da publicação dos diários (6,7 GB de disco e 1.050 MB de memória livres em `diaryArchiveRuns.ts`).
- Banco de dados, migrations, `.env`, Render e frontend.
- Commit, push, release, registro de tarefas e reinício da fila: cada um com OK próprio do usuário.

## Leitura de contexto

- `/CLAUDE.md`
- `apps/tenders/api/scripts/diaries/arquivar-diarios-r2.cjs`: `options`, `inventory`, `available`, `main` e `archiverExitCode`.
- `apps/tenders/api/src/collector/jobCommands.ts`: `DIARY_ARCHIVE_FILES_PER_JOB`, `diaryCollectionCommand`, `DIARY_COLLECTION_SOURCES`, `REGIONAL_DIARY_SOURCES`, `childExitError` e o código 75.
- `apps/tenders/api/src/collector/jobPlanner.ts`: tarefa diária `diario-arquivo-r2` (recorte `{ day }`).
- `apps/tenders/api/src/collector/jobRunner.ts`: `RunnerOptions`, `saturatedSources`, a reserva com `busySources` e `freeMemory`.
- `apps/tenders/api/src/collector/jobQueue.ts`: `ReserveOptions.busySources`.
- `apps/tenders/api/src/collector/diaryArchiveRuns.ts`: limite de 6,7 GB da publicação.
- Testes existentes: `diaryArchiverUpload.test.ts`, `jobRunner.test.ts` e `jobQueue.db.test.ts`.

## Impacto por área

### Frontend

Sem impacto esperado.

### Backend

- `arquivar-diarios-r2.cjs`:
  - `--max-minutes N` (inteiro positivo, aceito com `--apply`). O prazo é contado a partir do início, inventário incluído. Nenhum envio novo começa depois do prazo; os que estão em andamento terminam.
  - `--max-files` continua aceito, e os dois podem ser usados juntos.
  - O código de saída vem de `archiverExitCode`, estendido. Continua 1 quando nada foi confirmado e houve 3 falhas seguidas. Passa a ser 75 quando o prazo acabou e restam arquivos prontos, sem espera por falha. Nos demais casos, 0.
  - O resumo final em JSON passa a ter `event: 'fim'`, com confirmados, restantes prontos, bytes restantes e motivo (`prazo`, `vazio` ou `limite-de-arquivos`).
- `jobCommands.ts`:
  - `DIARY_ARCHIVE_MINUTES_PER_JOB = 50` substitui `DIARY_ARCHIVE_FILES_PER_JOB`.
  - Argumentos: `--apply --delete-local --smallest --workers 3 --max-minutes 50`.
  - O código 75 já vira `DeferredJobError` (volta em 15 min, sem gastar tentativa).
- `jobRunner.ts`:
  - `RunnerOptions.freeDisk?: () => Promise<number>`, que mede a pasta de trabalho dos diários ou o disco temporário com `statfs`, como em `diaryArchiveRuns.ts`.
  - `RunnerLimits.minFreeDiskForDiaryDownloadsBytes`, com padrão de 10 GB.
  - A cada reserva, se o disco livre estiver abaixo do limite, as fontes de coleta de diários (SIGPub, regionais e DOM/SC, exceto `diario-arquivo-r2`) entram em `busySources`.
  - O executor emite um evento `disk-low` uma vez por mudança de estado, para o log.
  - Uma falha ao medir o disco não bloqueia a fila: o executor segue sem o freio e registra o erro.
- `queueCli.ts`: passa `freeDisk` com `statfs` sobre `DIARY_WORK_DIR`, ou sobre o diretório temporário quando ela não existir.

### Banco de dados

Sem impacto esperado.

Atenção: migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

- Sem env vars novas.
- Para entrar em uso, a mudança precisa de release no PC, registro das tarefas e reinício da fila, cada passo com OK do usuário.

## Arquivos provavelmente afetados

- `apps/tenders/api/scripts/diaries/arquivar-diarios-r2.cjs`
- `apps/tenders/api/src/collector/jobCommands.ts`
- `apps/tenders/api/src/collector/jobRunner.ts`
- `apps/tenders/api/src/collector/queueCli.ts`
- `apps/tenders/api/src/collector/diaryArchiverUpload.test.ts`
- `apps/tenders/api/src/collector/jobRunner.test.ts`
- `apps/tenders/api/src/collector/jobQueue.db.test.ts` (teste de banco, pulado sem banco local)
- `apps/tenders/api/README.md`

## Estratégia de implementação

1. Arquivador: `--max-minutes`, o prazo no laço de envio, o `archiverExitCode` estendido e o resumo `fim`. Testes de opção e de código de saída.
2. `jobCommands.ts`: argumentos novos da tarefa, com o teste do comando atualizado.
3. `jobRunner.ts`: `freeDisk`, o limite, as fontes de download em `busySources` abaixo do limite e o evento `disk-low`. Teste puro da função que decide quais fontes entram (`diaryDownloadSourcesBlocked(freeBytes, limits)` ou similar). Teste de banco com o executor e um disco simulado.
4. `queueCli.ts`: medir o disco com `statfs`.
5. README.
6. Validação: `tsc --noEmit` e a suíte completa da API de Licitações.

## Regras de negócio identificadas

- Um diário só sai do disco local depois de confirmado no R2.
- A rodada do arquivador termina no prazo. Se restarem arquivos prontos, ela volta em 15 min sem gastar tentativa.
- Arquivos em espera depois de falha (backoff de 30 min a 24 h) não fazem o arquivador voltar mais cedo.
- Abaixo de 10 GB livres, nenhuma coleta de diário começa. As que já estão rodando terminam.
- O arquivador, o PNCP, os TCEs e a publicação dos diários não são afetados pelo freio.

## Regras multi-tenant e segurança

- Sem dado de conta. Os diários são públicos.
- Chaves do R2 e credenciais não aparecem nos logs novos.

## Validações necessárias

- `--max-minutes`: inteiro positivo, só com `--apply`.
- Limite de disco: número positivo. Se a medição falhar, a fila segue sem o freio.

## Testes necessários

### Frontend

- Nenhum.

### Backend

- Arquivador:
  - `--max-minutes` aceito e recusado conforme a validação;
  - código 75 com prazo esgotado e arquivos prontos;
  - código 0 com a pilha vazia ou só com arquivos em espera;
  - código 1 mantido para 3 falhas sem confirmação.
- Comando da tarefa do arquivador com `--max-minutes 50`.
- Executor: abaixo do limite de disco, as fontes de download de diários ficam fora da reserva, e o arquivador e as demais fontes não; acima do limite, nada muda.
- Executor: uma falha ao medir o disco não bloqueia nenhuma fonte.

### E2E

- Não aplicável.

## Comandos de validação sugeridos

```bash
# em apps/tenders/api, com o Node 22 na frente do PATH
node ./node_modules/typescript/bin/tsc --noEmit -p .
node --import tsx --test src/collector/diaryArchiverUpload.test.ts src/collector/jobRunner.test.ts
node ./node_modules/tsx/dist/cli.mjs --test 'src/*.test.ts' 'src/**/*.test.ts'
```

## Riscos e pontos de atenção

- Rede: com o arquivador rodando quase sempre, parte da banda de envio fica com ele. Continuam 3 envios simultâneos.
- Primeiro dia: esvaziar os cerca de 25 GB deve levar de 3 a 9 horas, conforme a velocidade com arquivos grandes, que ainda não foi medida.
- Enquanto o disco estiver abaixo de 10 GB, os downloads de diários ficam parados. Hoje são 7,2 GB livres, então ficarão parados até o arquivador liberar cerca de 3 GB.
- O inventário do arquivador leva de 1,5 a 10 min em cada rodada. Com rodadas de 50 min, isso ainda compensa.

## Perguntas em aberto

Nenhuma pergunta em aberto identificada.

## Critérios de aceite do plano

- Os testes e `tsc --noEmit` passam.
- Em produção, a pilha local cai de cerca de 25 GB para perto de zero em menos de um dia.
- O disco fica bem acima de 10 GB, e a publicação dos diários não volta a ser adiada por falta de disco.

## Observações para a skill implementar

- Usar este plano como fonte principal de contexto.
- Trabalhar no worktree `C:\tmp\coletor\worktrees\repo-coleta-estruturada`, branch `feat/R/coleta-estruturada`, atualizada com o `origin/main` antes de começar.
- Não executar migrations nem alterar `.env`.
- Não fazer commit, push, release, registro de tarefas ou reinício da fila sem OK explícito.
