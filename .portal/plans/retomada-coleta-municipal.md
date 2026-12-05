# Plano de implementação — Retomada da coleta municipal

## Origem

- Especificação de referência em [Cobertura histórica de editais e contratos municipais](cobertura-historica-licitacoes.md) e aprovação da opção 1 na conversa de 05/12/2026.
- Data do planejamento em 05/12/2026.
- Classificação `backend-only`. A mudança está na seleção, na execução e na confirmação das consultas do coletor de Licitações. A validação operacional usa o cron existente e o R2.

## Resumo

Consolidar as confirmações já gravadas para que a rotina recupere dias perdidos consultando apenas as lacunas de cada fonte, recorte e tipo de dado. Registrar janelas parciais de forma explícita e evitar novas tentativas em sequência quando a fonte estiver indisponível. Usar a mesma lógica no PC e no Render.

## Escopo

### Dentro do escopo

- Coleta municipal de editais e contratos do PNCP, incluindo rotina diária, histórico delimitado e comandos de reparo existentes.
- Reutilização do progresso em `licitacoes.coleta_execucao` e, para a carga inicial de publicação de contratos, em `licitacoes.contrato_carga_dia`.
- Identificação de intervalos pendentes, tentativas limitadas, confirmação após persistência e diagnóstico de falhas por consulta.
- Validação com PostgreSQL e armazenamento isolados, seguida de dois ciclos no cron do Render quando houver autorização e acesso operacional.

### Fora do escopo

- Alterações de interface, busca, documentos, alertas, integrações com novas fontes e expansão da cobertura estadual ou federal.
- Varredura ampla do acervo em produção, contratação de infraestrutura e mudanças de configuração ou de credenciais.

## Leitura de contexto

- `AGENT.md`, `AGENTS.md` e `CLAUDE.md`.
- `.portal/plans/cobertura-historica-licitacoes.md` e `apps/tenders/api/README.md`.
- `apps/tenders/api/src/collector/runs.ts`, `queryWindows.ts`, `contractProgress.ts`, `contractRuns.ts`, `dailyRoutine.ts` e `pncpClient.ts`.
- Testes de janelas, cliente PNCP, rotina diária e coleta de contratos no diretório do coletor.

## Linha de base

- Em 04/12/2026, a auditoria encontrou 19 de 26 consultas de editais confirmadas e 69 registros municipais com data de publicação no dia. As sete pendentes são referência para um teste de regressão.
- A auditoria encontrou 13 datas sem confirmação completa de contratos entre o fim da carga inicial e 04/12/2026. A retomada encontrou 46 respostas HTTP 503 na primeira página e casos de total inconsistente entre páginas. Consultar novamente o progresso antes de executar reparos reais.
- O histórico diário e o histórico manual de editais são consultados separadamente. O progresso diário de contratos exclui os reparos, e o comando de reparo consulta os dois tipos de mudança. Um lote que atinge o prazo pode ser registrado como `SUCESSO` mesmo com consultas pendentes.

## Impacto por área

### Frontend

Sem impacto esperado.

### Backend

- Compartilhar a leitura do progresso entre rotina diária e reparos para janelas equivalentes. Preservar a semântica dos comandos, incluindo a sobreposição intencional da coleta recente e as regras de notificação da rotina diária e histórica.
- Deduzir as lacunas por tipo de consulta e plano de execução. Persistir conclusão, motivo de interrupção e informações suficientes para escolher a próxima tentativa.

### Banco de dados

- Reaproveitar as tabelas e o JSON de progresso existentes, incluindo registros anteriores à mudança. Usar Drizzle nas consultas novas e restringir a leitura aos recortes necessários para o lote. O desenho proposto cabe no schema atual.
- A execução de migrations exige confirmação explícita do usuário, pois o ambiente atual pode apontar para produção.

### Infra e deploy

- Reutilizar o comando `daily-jobs`, o cron do Render e o R2 existentes, com os locks do coletor e a margem de publicação. Dar prioridade à atualização diária e limitar o histórico ao orçamento disponível por ciclo.
- No piloto autorizado, medir duração, pico de disco, memória, operações e bytes transferidos no R2. Comparar o pico com o limite configurado de 1,6 GB e estimar o custo mensal em reais com as tarifas, franquias e câmbio vigentes na data da medição.

## Arquivos provavelmente afetados

- `apps/tenders/api/src/collector/queryWindows.ts` e `runs.ts`, para evidências de cobertura e retomada de editais.
- `apps/tenders/api/src/collector/contractProgress.ts` e `contractRuns.ts`, para calcular lacunas e consultar apenas o tipo de mudança pendente.
- `apps/tenders/api/src/collector/dailyRoutine.ts` e `pncpClient.ts`, onde necessário para aplicar o orçamento de execução e o tratamento de indisponibilidade.
- Testes existentes dos módulos afetados em `apps/tenders/api/src/collector/`.

## Estratégia de implementação

1. Reaproveitar `recordedQueryWindows` e `firstMissingDay` para calcular a cobertura e os intervalos pendentes. Validar origem, modalidade, tipo de consulta, UF ou outro filtro, cobertura municipal e datas. Aproveitar apenas confirmações equivalentes. Tratar evidência ausente como período a verificar.
2. No fluxo de editais, compartilhar as confirmações equivalentes entre a coleta diária e o histórico na seleção de lacunas. Preservar a sobreposição diária deliberada para mudanças recentes. Consultar as partes pendentes da janela de reparo e confirmar depois da persistência e do arquivamento.
3. No fluxo de contratos, compor os intervalos confirmados das execuções diárias e dos reparos para publicação e atualização. Usar a carga inicial como evidência para publicação dentro das datas concluídas. Manter visíveis lacunas internas e recentes. Executar apenas os tipos de consulta pendentes e confirmar cada um após a publicação bem-sucedida do armazém.
4. Quando houver resposta HTTP 503 repetida, limitar tentativas e adiar o trabalho afetado. Quando houver paginação inconsistente, reduzir o intervalo ao menor recorte seguro e manter pendentes as consultas que continuarem inconsistentes. Tratar expiração de prazo como resultado parcial quando restarem consultas planejadas. Uma resposta vazia válida pode confirmar a janela.
5. Aplicar a mesma retomada à rotina e aos comandos de reparo. Priorizar lacunas recentes, limitar blocos históricos e manter as consultas rejeitadas ou interrompidas visíveis para a próxima execução.
6. Rodar os testes isolados. Depois da publicação autorizada, acompanhar dois ciclos do cron existente, incluindo retomada de dia perdido e conferência da revisão do R2. Validar a operação antes da transferência definitiva do agendamento do PC.

## Regras de negócio

- Editais e contratos têm evidências de cobertura próprias. Publicação e atualização representam consultas distintas.
- A conclusão vale para a fonte, os filtros e o intervalo efetivamente consultados. Registro presente indica dado coletado. Cobertura confirmada exige a conclusão da consulta e da persistência.
- Preservar identidade dos registros, idempotência, regras de alertas recentes e exclusão de alertas em massa durante carga histórica.

## Regras multi-tenant e segurança

- O acervo público e o progresso operacional são globais ao módulo de Licitações. Usar o usuário restrito do coletor, os locks existentes e a validação do destino antes de qualquer execução que escreva dados.
- Aplicar o recorte municipal e considerar as autorizações existentes da conta nos fluxos de alertas e vínculos. Logs operacionais devem omitir credenciais.

## Validações necessárias

- Conferir datas no fuso de Brasília, limites das janelas, equivalência dos filtros e compatibilidade com detalhes de execução legados.
- Distinguir resposta vazia válida, falha HTTP, expiração de prazo, paginação inconsistente e falha de persistência. Verificar a revisão publicada antes de confirmar progresso de contratos.
- Reconferir os intervalos pendentes antes do piloto em produção e verificar a existência de outro coletor ativo.

## Testes necessários

### Frontend

Sem impacto esperado.

### Backend

- Simular 19 consultas confirmadas e sete pendentes para a mesma data. O reparo executa as sete consultas pendentes. Confirmações com recorte diferente permanecem independentes.
- Simular publicação de contratos já concluída e atualização pendente. Confirmar a recuperação por tipo de consulta, o reaproveitamento de reparo anterior e a identificação de uma lacuna entre janelas confirmadas.
- Simular 503 repetido, mudança no total durante a paginação, resposta vazia válida, prazo esgotado e falha no arquivo bruto ou na publicação do manifesto. Verificar estado e comportamento da próxima execução.
- Verificar sobreposição diária intencional, compatibilidade com progresso legado, idempotência e regras existentes de alertas.

### Ponta a ponta e operação

- Simular dias perdidos, gravar progresso parcial e retomar com PostgreSQL e armazenamento isolados. Conferir que o leitor mantém acesso à última revisão íntegra do R2 quando uma tentativa falha.
- No piloto autorizado, conferir a cobertura por consulta, a revisão publicada, o pico de disco e os custos medidos da rotina no Render.

## Comandos de validação sugeridos

```powershell
npm --prefix apps/tenders/api test
npm --prefix apps/tenders/api run build
npm --prefix apps/tenders/api run test:tenders-db
```

Executar a suíte de banco com um PostgreSQL de testes confirmado e preparado. Executar `npm --prefix apps/tenders/api run daily-jobs` no teste com destinos isolados ou no piloto autorizado.

## Riscos e pontos de atenção

- Combinar evidências de escopos diferentes pode ocultar uma lacuna. A equivalência de filtros é condição para o reaproveitamento.
- Totais do PNCP podem mudar durante a paginação. A confirmação depende da consistência da janela inteira e da persistência, inclusive após reduzir o recorte.
- A atualização da revisão no R2 e a gravação do progresso são operações distintas. A retomada precisa ser idempotente quando houver interrupção entre elas.
- O ganho de custo depende da disponibilidade da fonte e do volume diário. O piloto mede esses efeitos com o serviço existente.

## Perguntas em aberto

Os tempos reais, a capacidade histórica por ciclo e a estimativa mensal serão apurados no piloto.

## Critérios de aceite

- A retomada de 04/12 reproduz o caso de referência e executa sete consultas de editais pendentes entre 26.
- O reparo de contratos reaproveita a cobertura já confirmada, consulta somente o tipo de mudança pendente e preserva a marcação de lacunas internas e recentes.
- Uma falha de fonte ou publicação conserva o progresso anterior e deixa explícito o que precisa ser retomado. O custo em tentativas, duração e operações fica verificável por execução.
- O teste integrado demonstra recuperação após dias perdidos e reexecução idempotente. Dois ciclos autorizados do Render registram avanço e consumo para decidir a troca definitiva do agendamento.

## Observações para a skill implementar

- Usar o padrão TypeScript e Drizzle do coletor. Respeitar os procedimentos de autorização para schema, produção e publicação definidos nas regras do projeto.
- A aprovação deste documento registra o planejamento. A etapa de implementação segue o fluxo `/implementar` do projeto.
