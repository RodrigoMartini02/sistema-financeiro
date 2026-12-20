# Plano de Implementação: Coleta estruturada de Licitações

## Origem

- Arquivo de especificação: levantamento `C:\tmp\coletor\levantamentos\fontes-por-estado-20261220.md` e diagnóstico da sessão de 20/12/2026
- Data do planejamento: `2026-12-20`
- Classificação: `backend + database` (com impacto em infra/operação do coletor)

## Resumo

Hoje a coleta roda em quatro cópias de código diferentes, sem monitoramento, e a publicação no sistema para no meio. Em 20/12/2026: PNCP parado desde 19/12 (certificado novo só vale para `www.pncp.gov.br`), incorporação dos diários parada desde 18/12, vigia DOM/SC obsoleto falhando 6.600 vezes, rotina diária rodando da pasta de trabalho numa branch 69 commits atrás do `main`, scripts de diários soltos fora do repositório.

Este plano coloca toda a coleta sob uma estrutura única em `apps/tenders/api`: endereço do PNCP configurável, fila única de tarefas no banco, mapa de cobertura por município, executor com prioridade e limites, supervisor que detecta travas e avisa, conectores de diários dentro do repositório, conectores novos de TCE-SP, TCE-RN e TCE-PB, e execução a partir de uma versão publicada do `main`.

## Escopo

### Dentro do escopo

- Endereços do PNCP (consulta e API principal) configuráveis num só lugar.
- `run-collector-on-pc.ps1` repassando `PNCP_BASE_URL` e `PNCP_API_BASE_URL`.
- Migration `0031` com tabela de tarefas e tabela de cobertura (escrita e testada, **não aplicada**).
- Executor da fila com prioridade (PNCP diário > diários recentes > histórico), limites por portal e por memória/CPU.
- Caminho completo por tarefa: coletar → R2 → publicar no sistema.
- Supervisor com detecção de travas, correções automáticas conhecidas e alertas (painel do admin + notificação do Windows).
- Conectores de diários (SIGPub, regionais, DOM/SC, arquivador R2) trazidos de `C:\tmp\coletor\levantamentos` para TypeScript no repositório.
- Conectores TCE-SP (Audesp), TCE-RN (API) e TCE-PB (dados abertos).
- Script de montagem de versão publicada em `C:\tmp\coletor\releases\<commit>` e definição de tarefa agendada única.
- README de Licitações com a operação nova e os passos de ativação.

### Fora do escopo

- Fontes bloqueadas: TCE-SC, TCM-SP, Querido Diário.
- Fontes "a validar": TCM-BA, TCE-MG, TCE-PI, TCE-ES, TCE-TO, TCM-PA.
- Portais de compras privados.
- Aplicar a migration, commit, push, deploy, alterar `.env` e trocar as tarefas agendadas existentes (ficam para a ativação, com o usuário presente).
- Telas novas no frontend.

## Leitura de contexto

- `/AGENT.md` (versão do `origin/main`)
- `/CLAUDE.md`
- `apps/tenders/api/README.md`
- `C:\tmp\coletor\levantamentos\fontes-por-estado-20261220.md`
- `C:\tmp\coletor\levantamentos\cobertura-brasil-20261215\fontes-por-uf.json`, `fila-uf-ano\status.json`, `coletar-*.cjs`, `arquivar-diarios-r2.cjs`
- `apps/tenders/api/src/collector/{config,pncpClient,runs,repository,dailyRoutine*,sweepSupervisor,resourceBudget,municipalSources,municipalProgress,diaryArchiveRuns}.ts`
- `apps/tenders/api/src/services/{pncpDetails,pncpLiveClient,pncpLiveSearch,collectionOverview}.ts`
- `apps/tenders/api/src/routes/overview.ts` (`/collection/alert`)
- `apps/tenders/api/src/db/schema.ts` (`coleta_execucao`), `apps/tenders/api/migrations/`
- `apps/tenders/api/src/data/ibge-municipalities.json`

## Impacto por área

### Frontend

Sem impacto esperado. O painel de coleta do administrador já consome `/collection/alert`; os alertas novos entram nesse contrato existente.

### Backend

- `collector/config.ts`: `PNCP_BASE_URL` (consulta) e `PNCP_API_BASE_URL` (API principal), com padrão `https://www.pncp.gov.br/...`.
- `services/pncpDetails.ts`, `services/pncpLiveClient.ts` e geradores de links: ler os endereços da configuração em vez de constante fixa.
- `collector/jobQueue*.ts`: enfileirar, reservar (com `FOR UPDATE SKIP LOCKED`), registrar batimento, concluir, falhar com retentativa e espera.
- `collector/coverageMap*.ts`: municípios do IBGE × fontes, data coletada até, situação.
- `collector/jobRunner*.ts`: executor único com prioridades, limite por portal e orçamento de memória/CPU (`resourceBudget`).
- `collector/supervisor*.ts`: regras de trava, correções automáticas, alertas.
- `collector/diary*`: conectores SIGPub, regionais, DOM/SC e arquivador R2 portados dos `.cjs`.
- `collector/tceSpSource.ts`, `tceRnSource.ts`, `tcePbSource.ts`: no padrão de `municipalSources.ts`.
- `services/collectionOverview.ts`: incluir alertas do supervisor.

### Banco de dados

- Migration `0031_collection_queue.sql` com duas tabelas globais no schema `licitacoes`:
  - `coleta_tarefa`: id, tipo, fonte, recorte (UF/ano/mês/município), prioridade, estado, tentativas, próxima tentativa, último batimento, erro, criado/atualizado.
  - `coleta_cobertura`: código IBGE, fonte, coletado até, última coleta, situação.
- Índices por estado + prioridade + próxima tentativa, e por fonte + município.
- Tabelas globais (sem `conta_id`): dados públicos de coleta, sem dado de conta.

Atenção: migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

- Env vars novas: `PNCP_BASE_URL`, `PNCP_API_BASE_URL` (opcionais, com padrão).
- `scripts/run-collector-on-pc.ps1`: repassar as variáveis do PNCP.
- Script novo para montar a versão publicada e definição da tarefa agendada única.
- Render: depois do deploy, a busca ao vivo e os documentos passam a usar o endereço configurado.

## Arquivos provavelmente afetados

- `apps/tenders/api/src/collector/config.ts`
- `apps/tenders/api/src/collector/pncpClient.ts`
- `apps/tenders/api/src/services/pncpDetails.ts`
- `apps/tenders/api/src/services/pncpLiveClient.ts`
- `apps/tenders/api/src/services/collectionOverview.ts`
- `apps/tenders/api/src/collector/municipalSources.ts`
- `apps/tenders/api/src/collector/` (novos: `jobQueue*`, `coverageMap*`, `jobRunner*`, `supervisor*`, conectores de diários, `tceSpSource.ts`, `tceRnSource.ts`, `tcePbSource.ts`)
- `apps/tenders/api/src/db/schema.ts`
- `apps/tenders/api/migrations/0031_collection_queue.sql`
- `apps/tenders/api/scripts/run-collector-on-pc.ps1`
- `apps/tenders/api/scripts/` (novo script de versão publicada)
- `apps/tenders/api/package.json` (scripts npm)
- `apps/tenders/api/README.md`

## Estratégia de implementação

Trabalhar numa branch nova a partir do `origin/main`, num worktree separado, para não alterar a pasta usada pela rotina das 19h.

1. PNCP configurável: config, `pncpDetails`, `pncpLiveClient`, links e script `.ps1`. Testes da troca de domínio.
2. Migration `0031` + schema Drizzle + testes do schema (sem aplicar).
3. Fila (`jobQueue`) e mapa de cobertura (`coverageMap`), com testes de banco no padrão `*.db.test.ts`.
4. Executor (`jobRunner`): prioridades, limites por portal e memória, caminho coletar → R2 → publicar. Testes.
5. Supervisor: regras de trava, correções e alertas (painel + Windows). Testes.
6. Conectores de diários portados dos `.cjs`, com amostras gravadas para teste.
7. Conectores TCE-SP, TCE-RN, TCE-PB, com amostras gravadas para teste.
8. Script de versão publicada + definição de tarefa agendada + README.

Cada etapa termina com `typecheck` e testes da API de Licitações verdes.

## Regras de negócio identificadas

- Prioridade: PNCP diário > diários recentes > histórico.
- Um portal não recebe mais requisições paralelas que o seu limite (SIGPub: 1).
- Tarefa só inicia com memória livre acima do mínimo configurado.
- Toda publicação coletada segue até o sistema; nada fica só no R2.
- O mesmo arquivo é identificado pelo SHA-256 e não é arquivado duas vezes.
- Um alerta é emitido quando: sem batimento por X minutos, mesmo erro N vezes, fonte sem dado novo há X dias, tarefa agendada sem próxima execução, memória insuficiente por tempo prolongado.

## Regras multi-tenant e segurança

- As tabelas novas são globais (dados públicos de coleta) e não guardam dado de conta.
- O aviso de coleta continua restrito ao administrador da plataforma (`requireTenderPlatformAdmin`).
- Chaves do R2 e credenciais nunca aparecem em log nem em alerta.
- Endereços configuráveis do PNCP aceitam só `https`.

## Validações necessárias

- Variáveis de ambiente dos endereços do PNCP: URL `https` válida.
- Recortes das tarefas: UF válida, ano/mês no formato esperado, código IBGE existente.
- Respostas das fontes externas validadas por schema antes de gravar.

## Testes necessários

### Frontend

- Nenhum.

### Backend

- Troca de domínio do PNCP refletida em coleta, detalhes, busca ao vivo e links.
- Fila: reserva concorrente sem duplicidade, retentativa com espera, conclusão e falha.
- Executor: ordem de prioridade, limite por portal, bloqueio por memória.
- Supervisor: detecção de cada tipo de trava e emissão de alerta.
- Conectores: parsing das amostras gravadas de SIGPub, regionais, DOM/SC, TCE-SP, TCE-RN, TCE-PB.
- Mapa de cobertura: atualização por município × fonte.

### E2E

- Não aplicável nesta etapa.

## Comandos de validação sugeridos

```bash
npm --prefix apps/tenders/api run typecheck
npm --prefix apps/tenders/api test
```

## Riscos e pontos de atenção

- Tamanho: vários dias de trabalho; pode não terminar numa sessão.
- Migration em banco de produção: aplicar só com confirmação.
- Dois modelos em paralelo até a ativação; não pode haver dois executores na mesma fonte.
- Fontes externas instáveis (PNCP, SIGPub, Audesp); o supervisor precisa distinguir fonte fora do ar de defeito nosso.
- A pasta de trabalho usada pela rotina das 19h não pode receber código pela metade.

## Perguntas em aberto

Nenhuma pergunta em aberto identificada.

## Critérios de aceite do plano

- Endereço do PNCP troca por variável em todos os pontos, sem endereço fixo restante no código.
- Migration `0031` escrita e testada; schema Drizzle coerente.
- Executor e supervisor cobertos por testes de prioridade, limite de memória, retentativa, detecção de trava e alerta.
- Conectores de diários e de TCE-SP, RN e PB com testes usando amostras reais gravadas.
- `typecheck` e testes da API de Licitações passando.
- README atualizado com a operação nova e os passos de ativação.

## Observações para a skill implementar

- Usar este plano como fonte principal de contexto.
- Trabalhar em worktree separado, branch nova a partir do `origin/main`.
- Não executar migrations sem confirmação explícita.
- Não fazer commit, push, deploy, nem alterar `.env` ou tarefas agendadas.
- Seguir `/AGENT.md` e `/CLAUDE.md`.
- Manter alterações pequenas e focadas, etapa por etapa, com testes.

## Decisões aplicadas

- Decisão 1: migration escrita e testada, sem aplicar.
- Decisão 2: alertas no painel do administrador e notificação do Windows.
- Decisão 3: começar pelo PNCP configurável.
