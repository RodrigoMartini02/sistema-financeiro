# Plano de Implementação: Coleta de editais sem falhar pelo dia corrente

## Origem

- Arquivo de especificação: investigação de 22/12/2026 sobre "Paginação incompleta ou total alterado no PNCP" e "Registro repetido na paginação do PNCP"
- Data do planejamento: `2026-12-22`
- Classificação: `backend-only`

## Resumo

A coleta diária de editais (`tenders-incremental`) falha quando a janela do dia corrente, no endpoint `atualizacao` das modalidades de maior volume, não fica consistente durante a leitura. A falha torna a etapa incompleta e faz a tarefa da fila gastar tentativas. Exemplos: a 9228 e a 83132 chegaram a 5 tentativas e terminaram em FALHOU. As páginas lidas já são gravadas, e o dia corrente e o anterior são sempre relidos na rodada seguinte (sobreposição da rotina diária). Por isso a confirmação do dia corrente não protege dado nenhum.

Com o plano, a janela do dia corrente que falhar por paginação fica provisória e não falha a etapa. Os demais dias ganham até 2 novas tentativas sequenciais antes de ficarem pendentes.

### Evidência (produção, `coleta_execucao`, tipo INCREMENTAL)

- 20/12 15:05 → 21/12 06:21: 8 execuções SUCESSO, todas as janelas confirmadas.
- 21/12 11:29, 13:47, 16:51 e 19:20: PARCIAL, com 1 ou 2 janelas pendentes de 30–34. As pendentes foram sempre `atualizacao` do dia 21/12, modalidades 8, 9 e 6, com `stoppedBy: pagination`, depois de 3 a 7 divisões (`paginationSplits`).
- A execução das 19:20 leu 17.094 registros em 43 min.

## Escopo

### Dentro do escopo

- Janela do dia corrente provisória na operação `daily` quando a falha é de paginação.
- Até 2 novas tentativas sequenciais (sem leitura antecipada) para janelas de um dia com falha de paginação, no dia anterior ou antes.
- Contadores nos detalhes da execução e no log.
- README e testes.

### Fora do escopo

- Dividir janelas por UF.
- O plano `pncp-no-render-e-acervo-na-fila.md`.
- Contratos do PNCP, queda nativa 0xC0000409, TCEs.
- Recolocar as tarefas 9228 e 83132 na fila: a próxima coleta relê as janelas pendentes pelo histórico de `coleta_execucao`.

## Leitura de contexto

- `CLAUDE.md`
- `apps/tenders/api/src/collector/runs.ts` (`runIncremental`, `collectQuery`, `noticeDailyWindowCompleted`)
- `apps/tenders/api/src/collector/pncpClient.ts` (`pages`, `verifyComplete`, `pncpQueryIssue`)
- `apps/tenders/api/src/collector/queryWindows.ts` (`splitQueryWindow`, `nextDailyQueryWindow`, `pendingQueryWindows`)
- `apps/tenders/api/src/collector/dailyRoutine.ts` (falha da etapa quando `noticeDailyWindowCompleted` é falso)

## Impacto por área

### Frontend

Sem impacto esperado.

### Backend

- `runs.ts`, `runIncremental`:
  - Quando `issue === 'pagination'` e a janela tem um dia só:
    - se `operation === 'daily'` e `detail.from === today`, marcar `detail.provisional = true` e `detail.stoppedBy = 'pagination'`. Não marcar como `completed`. Contar em `provisionalWindows`.
    - senão, reler até 2 vezes com `concurrency` 1 (sem prefetch), contando em `paginationRetries`. Se der certo, segue o fluxo normal (`eligible`). Se não, fica pendente como hoje.
  - `tally.incomplete` ignora as janelas provisórias.
- `noticeDailyWindowCompleted`: considera concluídas as janelas `completed` ou `provisional`. Só a operação `daily` gera provisórias.
- `RecordedQueryWindow` / `recordedQueryWindows` (`queryWindows.ts`): campo opcional `provisional`. A janela provisória nunca entra em `confirmed` e por isso não conta como cobertura. O dia corrente continua no intervalo da rodada seguinte.
- `pncpClient.ts`: só se for preciso, uma opção para desligar o prefetch na releitura. Com `concurrency` diferente de 2 ele já fica desligado.
- Carga retroativa (`operation === 'history'`) e varredura: sem mudança.

### Banco de dados

Sem impacto esperado (os campos novos ficam no JSON `detalhes` da execução).

Atenção: migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

Sem mudança de configuração. Para valer no PC: nova versão publicada, tarefas registradas e fila reiniciada, cada passo com o OK do usuário. Um push pode acionar autodeploy na Render, mas o código é compatível.

## Arquivos provavelmente afetados

- `apps/tenders/api/src/collector/runs.ts`
- `apps/tenders/api/src/collector/queryWindows.ts`
- `apps/tenders/api/src/collector/pncpClient.ts` (se necessário)
- testes de `runs` / `queryWindows` / `pncpClient`
- `apps/tenders/api/README.md`

## Estratégia de implementação

1. Campo `provisional` em `RecordedQueryWindow` e leitura em `recordedQueryWindows`, com testes.
2. Regra do dia corrente em `runIncremental`, mais `noticeDailyWindowCompleted` e `tally.incomplete`.
3. Novas tentativas sequenciais para janelas de um dia anteriores ao dia corrente.
4. Contadores `provisionalWindows` e `paginationRetries`, e linha de log.
5. README (seção de editais / retomada).
6. `tsc --noEmit` e suíte completa.
7. Commit local; push e merge só com confirmação.

## Regras de negócio identificadas

- O dia corrente e o anterior são sempre relidos na rodada diária seguinte.
- Só a coleta diária usa janela provisória. A carga histórica continua rígida.
- O dia anterior e os mais antigos só contam como cobertos com a leitura consistente.

## Regras multi-tenant e segurança

Dados públicos do acervo, sem `conta_id`. Sem segredos nem `.env`.

## Validações necessárias

- O limite de novas tentativas é uma constante (2), sem variável de ambiente nova.

## Testes necessários

### Backend

- Dia corrente com paginação persistente: a etapa conclui; a janela fica `provisional` e fora de `confirmed`.
- Dia anterior com paginação persistente: 2 releituras e janela pendente; `noticeDailyWindowCompleted` falso.
- Dia anterior que dá certo na releitura: janela confirmada; `paginationRetries` = 1.
- A rodada seguinte relê o dia que ficou provisório.
- `operation === 'history'` sem janela provisória.

### E2E

Sem impacto esperado.

## Comandos de validação sugeridos

```bash
npm --prefix apps/tenders/api run build
npm --prefix apps/tenders/api test
```

## Riscos e pontos de atenção

- Um registro que pule de página no dia corrente só entra na rodada seguinte, algumas horas depois.
- Se o dia anterior continuar falhando de manhã, a etapa falha, como deve. A divisão por UF fica para um plano futuro.
- As releituras aumentam um pouco as requisições ao PNCP, no máximo 2 por janela problemática.

## Perguntas em aberto

Nenhuma pergunta em aberto identificada.

## Critérios de aceite do plano

- Uma rodada em que só o dia corrente fica sem confirmar termina com sucesso, e a tarefa `PNCP_DIARIA` conclui.
- O dia anterior continua sendo confirmado de forma rígida.
- Build e testes passando.

## Decisões aplicadas

- Dia corrente provisório e até 2 novas tentativas para os outros dias (sem divisão por UF).

## Observações para a skill implementar

- Usar este plano como fonte principal.
- Editar com o helper que preserva CRLF; commit com `git commit -F`; nunca `git add .`.
- Fetch/merge antes de qualquer push. Publicar versão, registrar tarefas e reiniciar a fila só com confirmação.
