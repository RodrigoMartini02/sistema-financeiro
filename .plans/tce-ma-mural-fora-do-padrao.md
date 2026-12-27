# Plano de Implementação: TCE-MA aceita o mural fora do padrão

## Origem

- Arquivo de especificação: conversa de 27/12/2026, com a investigação feita só por leitura dos logs, do banco e do mural público `sinc-contrata-api.apps.tcema.tc.br`.
- Data do planejamento: `2026-12-27`
- Classificação: `backend-only`. O coletor de Licitações muda e é publicado como uma versão nova no PC.

## Resumo

Dos 412 municípios do TCE-MA concluídos até 27/12, 7 falharam depois de esgotar as 5 tentativas, e 15 aguardavam nova tentativa. Tentar de novo não resolve, porque o mural do TCE-MA devolve sempre os mesmos dados. Três situações fazem um município inteiro falhar:

1. **Envio por outro município** (2103604, 2111029 e 2112605). O filtro `enteId` devolve um registro cujo `enteIdEnvio` é outro município. O registro é do município pedido: o `nomeEnteProcedimento` é Coroatá, e quem enviou foi Timon. Ele não aparece na lista do município que o enviou. `tceMaSource.ts:126` recusa a leitura inteira.
2. **Paginação instável** (2112209, 264 editais). O mural ignora `sort`, e as páginas de 100 sempre repetem os mesmos 2 ids e deixam outros 2 de fora. Com `size` entre 300 e 2.000, os 264 registros vêm numa página só, sem repetição.
3. **Edital enviado duas vezes** (2104909 e 2105427). São duas entradas com a mesma chave `entidadeId|ano|idProcedimento`, considerando o código sem espaços nas pontas: num dos casos, o primeiro envio tinha um TAB no fim. Mudam o `id` (UUID), o `dataEnvio` e, às vezes, o objeto, a finalidade e o link. `municipalRuns.ts` conta a segunda entrada como `rejected` e marca a leitura como incompleta (`completed: false`).

O plano ajusta só a leitura do TCE-MA para aceitar as três situações com segurança. As proteções contra dado de fato errado continuam valendo.

## Escopo

### Dentro do escopo

- Em `readTceMaSource`:
  - aceitar o registro quando `enteIdEnvio` é o município pedido ou quando o ente do registro é o município pedido. Nos editais, o ente vem em `nomeEnteProcedimento`; nos contratos, em `nomeEnteContratante`;
  - comparar os nomes sem acentos, sem diferença de maiúsculas e sem espaços extras;
  - se nada conferir, continuar falhando como hoje.
- `PAGE_SIZE` de 100 para 2.000. Continuam valendo as checagens de total, `number`, `size`, `totalPages`, UUID e id repetido, e o limite `MAX_BYTES` de 8 MB.
- Ler todas as páginas do município antes de entregar os registros, em blocos de até 2.000, para comparar duplicatas entre páginas.
- Dedupe dos editais:
  - chave: `entidadeId|ano|idProcedimento.trim()`, a mesma do `tceMaNoticeId`;
  - fica a entrada de `dataEnvio` mais recente;
  - sem `dataEnvio` válido, a entrada conta como a mais antiga;
  - no empate, fica a de maior UUID.
- Contratos sem dedupe: a chave deles já é o UUID (`nativeId = id`).
- Log por município com os registros aceitos por envio de outro município e as duplicatas descartadas.
- Testes e README.

### Fora do escopo

- Outras fontes municipais.
- A regra geral de `rejected` e `duplicates` em `municipalRuns.ts`.
- A falha do diário do Acre e a queda nativa 0xC0000409.
- Municípios com mais de 2.000 registros por ano. A proteção de id repetido continua barrando esses casos. Em 2026, o maior município, São Luís, tem 605 editais e 1.525 contratos.

## Leitura de contexto

- `/AGENT.md`
- `CLAUDE.md`
- `apps/tenders/api/src/collector/tceMaSource.ts`, com `readTceMaSource`, `tceMaNoticeId`, `ENDPOINTS`, `PAGE_SIZE`, `MAX_BYTES` e a checagem da linha 126.
- `apps/tenders/api/src/collector/municipalSources.ts`, com `mapMunicipalNotice` e `mapMunicipalContract` para o TCE-MA.
- `apps/tenders/api/src/collector/municipalRuns.ts`, com `accept()`: `rejected` vem de chave sem valor ou de chave repetida com payload diferente, e `complete()` grava `completed = rejected == 0`.
- `apps/tenders/api/src/collector/municipalBatch.ts`, com `classifyMunicipalOutcome`.
- `apps/tenders/api/src/collector/municipalComplementarySources.test.ts`, com o teste atual do TCE-MA na linha 108.
- Logs: `C:\tmp\coletor\logs\tarefas\20261226-210511-15191-*`, `20261226-211902-15473-*` e `20261226-215539-88541-*`. Execuções 19029, 19030 e 19094.

## Impacto por área

### Frontend

Sem impacto esperado.

### Backend

- `tceMaSource.ts`: a leitura muda como descrito no escopo. A interface do gerador continua a mesma: `AsyncGenerator<SourceRow[]>`.
- Não há rota, permissão ou regra de conta envolvida. São dados públicos de editais e contratos.

### Banco de dados

Sem impacto esperado: não há migration. Os editais que estavam faltando entram pela gravação normal.

Atenção: migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

- Versão nova do coletor no PC, publicada a partir da `main`: pasta de release, tarefas registradas nela e fila reiniciada.
- Nada muda na Render. A API web não roda a coleta municipal.

## Arquivos provavelmente afetados

- `apps/tenders/api/src/collector/tceMaSource.ts`
- `apps/tenders/api/src/collector/municipalComplementarySources.test.ts`
- `apps/tenders/api/README.md`

## Estratégia de implementação

1. `tceMaSource.ts`:
   - `PAGE_SIZE = 2000`;
   - o laço de páginas acumula os registros já validados;
   - a checagem de município aceita `enteIdEnvio === code` ou o ente normalizado igual ao nome normalizado do município (`window.municipality.name`). O campo do ente vem de `ENDPOINTS` (`entityName: 'nomeEnteProcedimento' | 'nomeEnteContratante'`);
   - continuam as checagens de ano, UUID e id repetido;
   - depois da última página, dedupe dos editais e entrega em blocos de até `PAGE_SIZE`;
   - os campos `dataEnvio` e `nomeEnte*` servem só para a decisão. Eles não entram no `data` gravado, a menos que já estejam em `fields`.
2. Log `info` por município com `acceptedByEntity` e `duplicatesDiscarded`, sem dados pessoais e sem o CNPJ de fornecedor.
3. Testes, com fetch falso, em `municipalComplementarySources.test.ts`:
   - a requisição pede `size=2000`;
   - envio de outro município com o ente certo é aceito;
   - quando nem o envio nem o ente conferem, falha com "divergente";
   - nome com acento ou maiúsculas diferentes é aceito;
   - duplicata fica com o `dataEnvio` mais recente, inclusive com TAB no fim de `idProcedimento`;
   - no empate, fica o maior UUID;
   - sem `dataEnvio`, a entrada perde;
   - duplicata em páginas diferentes;
   - id repetido continua falhando;
   - o mapeamento do edital mantido gera um único `nativeId`;
   - o teste atual do TCE-MA continua passando.
4. Verificação local só da fonte, sem banco: um script descartável lê os 5 municípios (2103604, 2104909, 2111029, 2112209, 2112605) e o 2105427 com `readTceMaSource` e `mapMunicipalNotice`. Nenhum pode falhar, e as chaves não podem se repetir.
5. README: o comportamento do TCE-MA na seção da coleta municipal.
6. Validações: typecheck e suíte da API.
7. Depois do `/finalizar`, cada passo com o seu OK:
   1. fetch, merge e push;
   2. publicar a versão do coletor no PC e registrar as tarefas nela;
   3. reiniciar a fila;
   4. devolver à fila as tarefas `FALHOU` com fonte `tce-ma`, por um UPDATE protegido só nos ids listados antes.

## Regras de negócio identificadas

- Um registro pertence ao município pedido quando quem enviou é o município ou quando o procedimento ou o contrato é dele.
- O reenvio de um edital substitui o primeiro envio.
- Dado de fato divergente continua falhando a leitura, para não gravar edital de um município em outro.

## Regras multi-tenant e segurança

- Sem impacto em contas: os dados são públicos e de coleta.
- O risco é gravar o edital de um município em outro. Ele é contido porque o registro só é aceito quando o envio ou o ente confere com o município pedido.
- O log não leva CNPJ de fornecedor nem dados pessoais.

## Validações necessárias

- `enteIdEnvio` ou o nome normalizado do ente igual ao município.
- Ano igual ao do recorte.
- `id` em formato UUID e sem repetição.
- `dataEnvio` no formato ISO; inválido conta como ausente.

## Testes necessários

### Frontend

- Nenhum.

### Backend

- Os casos listados no passo 3 da estratégia.

### E2E

- A verificação local só da fonte nos 6 municípios. Depois do deploy, as tarefas devolvidas à fila devem concluir.

## Comandos de validação sugeridos

```bash
cd apps/tenders/api
node ./node_modules/typescript/bin/tsc --noEmit -p .
node ./node_modules/tsx/dist/cli.mjs --test 'src/*.test.ts' 'src/**/*.test.ts'
```

## Riscos e pontos de atenção

- **Grafia do nome:** se o nome não bater, o comportamento é o de hoje (falha), então não piora.
- **Tamanho da resposta:** uma página de 2.000 registros dá uns 3 MB, abaixo do limite de 8 MB.
- **Memória:** a leitura inteira fica na memória, uns 3 MB no maior município.
- **Acervo bruto no R2:** deixa de guardar a entrada duplicada descartada, que é só um reenvio.
- **Registros no limite:** municípios com mais de 2.000 registros por ano voltariam a depender da paginação. A proteção continua barrando.

## Perguntas em aberto

Nenhuma pergunta em aberto identificada.

## Decisões aplicadas

- Decisão 1: aceitar o registro quando o ente do procedimento ou contratante for o município pedido; continuar falhando quando nem o envio nem o ente conferem.
- Decisão 2: fica a entrada com `dataEnvio` mais recente; no empate, a de maior UUID; a descartada não marca a leitura como incompleta.

## Critérios de aceite do plano

- Os 6 municípios investigados passam na leitura local só da fonte, sem falha e sem chave repetida.
- A suíte da API passa sem falhas.
- Nenhuma outra fonte é alterada.

## Observações para a skill implementar

- Usar este plano como fonte principal.
- Editar no worktree `C:\tmp\coletor\worktrees\repo-coleta-estruturada` com o helper que preserva CRLF. Fazer commit com `git commit -F`; nunca usar `git add .`.
- Não publicar versão, não reiniciar a fila e não gravar no banco sem confirmação explícita.
- Fazer fetch e merge antes de qualquer push.
