# Plano de implementação — Limites da coleta municipal do PNCP

## Origem

- Especificação de referência em [Retomada da coleta municipal](retomada-coleta-municipal.md), complementada pelos resultados do primeiro teste manual no Render e pela aprovação da opção 1 na conversa.
- Data do planejamento em 05/12/2026.
- Classificação `backend-only`. O escopo está na execução das consultas do coletor de Licitações, no registro de seu progresso e na validação local.

## Resumo

Impedir que uma consulta lenta ao PNCP consuma todo o tempo disponível para as demais. Aplicar limites às requisições e às tentativas, retomar janelas lentas em intervalos menores e distribuir o tempo da rotina entre as consultas pendentes.

## Escopo

### Dentro do escopo

- Coleta municipal de editais e contratos do PNCP, incluindo a rotina diária e a retomada das janelas pendentes.
- Prazo por consulta, divisão de janela lenta, ordenação das pendências e diagnóstico da próxima tentativa.
- Validação com PNCP simulado, PostgreSQL de teste e armazenamento isolado.

### Fora do escopo

- Novas fontes, ampliação de esfera, varredura integral do acervo, alteração de busca ou interface e reestruturação do armazenamento no R2.
- Mudança de plano, agendamento ou credenciais do Render e execução de coleta em produção como parte da validação local.

## Leitura de contexto

- `AGENT.md`, `AGENTS.md` e `CLAUDE.md`.
- `.portal/plans/retomada-coleta-municipal.md` e `apps/tenders/api/README.md`.
- Versão publicada `989bf8d1`, em especial `apps/tenders/api/src/collector/runs.ts`, `contractRuns.ts`, `contractProgress.ts`, `queryWindows.ts`, `pncpClient.ts` e `dailyRoutine.ts`.
- Eventos e logs do teste manual iniciado em 05/12/2026 às 14h07, horário de Brasília, e consultas de leitura ao progresso da coleta.

## Linha de base

- A execução de editais `255` gravou 3.676 novos registros e fez 129 requisições. Confirmou uma das 26 consultas planejadas e terminou parcial após alcançar o limite de 45 minutos. A consulta de publicação de Dispensa de Licitação de 03 a 05/12 consumiu o tempo restante da etapa.
- A execução de contratos `257` abriu a revisão existente do R2 a partir de 338 arquivos. Às 15h54, seguia na página 52 do PNCP, com timeouts e um HTTP 502 registrado. Esse ponto de observação antecede o desfecho da coleta de contratos.
- A versão publicada já preserva a cobertura confirmada, divide janelas quando detecta paginação inconsistente e registra resultados parciais. Ela usa o prazo da etapa inteira para o conjunto de consultas de editais.

## Impacto por área

### Frontend

Sem impacto esperado.

### Backend

- Aplicar o orçamento de tempo de cada consulta às páginas e às esperas entre tentativas. Usar o tempo que resta na etapa como teto.
- Registrar motivo, recorte, tipo de consulta, tentativa efetivamente iniciada e cobertura confirmada. Dar vez às demais modalidades e aos demais tipos de consulta quando uma janela parar.
- Manter as regras existentes de persistência, publicação, idempotência, sobreposição recente intencional e alertas.

### Banco de dados

- Reutilizar o progresso em `licitacoes.coleta_execucao` e a cobertura inicial de contratos já registrada. Ler os detalhes legados e os detalhes com as novas informações de tentativa. O desenho usa o schema atual.
- A execução de migrations exige confirmação explícita do usuário, pois o ambiente atual pode apontar para produção.

### Infra e deploy

- O mesmo coletor atende PC e Render. Usar os orçamentos de execução e a margem disponível para publicar no R2.
- A validação deste plano é local. A comparação em produção depende de publicação e de um teste posterior autorizados pelo usuário.

## Arquivos provavelmente afetados

- `apps/tenders/api/src/collector/pncpClient.ts` para limitar requisições e esperas e identificar a causa da interrupção.
- `apps/tenders/api/src/collector/runs.ts`, `queryWindows.ts` e `contractRuns.ts` para planejar intervalos, alternar consultas e confirmar o progresso.
- `apps/tenders/api/src/collector/contractProgress.ts` e `dailyRoutine.ts` se a integração exigir ajustes na leitura do progresso ou na aplicação do prazo da rotina.
- Testes do cliente e das janelas, suítes de integração de editais e contratos, e o README operacional de Licitações.

## Estratégia de implementação

1. Conferir a versão publicada e o diff local existente. Usar a versão `989bf8d1` como referência de comportamento e verificar cada alteração local antes de incorporá-la ao escopo aprovado. Preservar alterações do usuário.
2. Definir limites iniciais por consulta de editais e contratos, considerando duração medida, tamanho da janela, intervalo entre requisições e tempo disponível para persistência. Testar com relógio controlado. Documentar os limites adotados e o motivo da escolha.
3. Fazer o cliente do PNCP respeitar o menor prazo aplicável em cada requisição e antes de uma nova tentativa. Identificar timeout de transporte, expiração do prazo, limitação da fonte, indisponibilidade e paginação inconsistente. Respeitar a espera indicada pela fonte dentro do orçamento disponível.
4. Registrar janelas lentas como pendentes. Em nova tentativa, dividir intervalos de vários dias em consultas de um dia e aproveitar as partes já confirmadas. Manter identificável a data isolada que continuar acima do prazo.
5. Distribuir a execução entre modalidades de editais e entre publicação e atualização de contratos. Dar prioridade no ciclo seguinte às consultas pendentes que ainda não tiveram oportunidade de executar. Uma consulta deve poder terminar parcialmente e ceder tempo às outras.
6. Preservar dados aceitos e registrar progresso parcial. A confirmação de contratos depende da publicação da revisão no R2. Usar o adiamento já previsto quando a fonte estiver indisponível e as tentativas forem esgotadas.
7. Validar a retomada em ambiente local isolado. Conferir a distribuição de consultas, os intervalos reprocessados e a revisão publicada pelo armazenamento de teste.

## Regras de negócio

- Cada confirmação pertence à fonte, à modalidade ou ao tipo de consulta, ao recorte municipal e ao intervalo de datas consultado.
- Uma janela parcial guarda os dados aceitos e permanece pendente até haver evidência de cobertura completa. Uma resposta vazia válida pode confirmar a janela.
- Publicação e atualização de contratos têm progresso independente. Preservar as confirmações anteriores e o ponto de publicação do manifesto no R2.

## Regras multi-tenant e segurança

- O progresso e o acervo público são globais ao módulo de Licitações. Preservar o recorte municipal, as travas do coletor e as regras de acesso por conta que já existem nos avisos.
- Usar PostgreSQL e armazenamento isolados nos testes que escrevem dados. Registrar motivos e métricas operacionais com proteção de credenciais nos logs.

## Validações necessárias

- Conferir intervalos inclusivos, fuso de Brasília, divisão sem lacunas ou sobreposição e compatibilidade com o progresso publicado antes da alteração.
- Verificar o prazo da requisição e da espera antes de repetir. Confirmar que consultas sem oportunidade de executar mantêm prioridade e que o período de adiamento continua respeitado quando a fonte estiver indisponível.
- Conferir publicação, idempotência e integridade da última revisão disponível em caso de falha.

## Testes necessários

### Backend

- Reproduzir uma consulta de editais que atinge o limite e verificar o avanço das demais consultas no mesmo ciclo. Reexecutar e confirmar a divisão da janela lenta em dias.
- Simular um ciclo que esgota o orçamento total e verificar que as consultas que ficaram sem tentativa ganham prioridade na execução seguinte.
- Simular publicação de contratos lenta e atualização concluída. Confirmar que só as janelas pendentes de publicação voltam na próxima tentativa.
- Simular timeouts, HTTP 503 repetido, limite da fonte, paginação inconsistente, resposta vazia válida e falha de publicação. Conferir o motivo, o progresso que permanece registrado e o comportamento da próxima tentativa.

### Ponta a ponta local

- Rodar a retomada com PostgreSQL de testes e armazenamento isolado. Conferir as consultas confirmadas, as pendentes, o término dentro do orçamento de coleta e a integridade da revisão publicada.

## Comandos de validação sugeridos

```powershell
npm --prefix apps/tenders/api test
npm --prefix apps/tenders/api run build
npm --prefix apps/tenders/api run test:tenders-db
```

Executar os testes de banco somente com o destino local de testes confirmado. Usar o recorte do coletor para a validação focada e registrar eventuais falhas preexistentes da suíte completa.

## Riscos e pontos de atenção

- Uma janela de um dia ainda pode exceder o limite. Manter a pendência visível, com motivo e recorte, para medir a necessidade de um ajuste posterior.
- Intervalos menores podem aumentar o número de chamadas. Comparar requisições, tempo gasto e consultas concluídas, respeitando o ritmo imposto pelo PNCP.
- Confirmar uma consulta com páginas incompletas pode esconder dados ausentes. A conclusão exige resposta consistente, persistência concluída e publicação aplicável.
- O custo real do Render depende da duração da execução em produção. A validação local mede regressões e prepara a comparação de um piloto autorizado.

## Perguntas em aberto

Os limites iniciais e a proporção de consultas lentas que cabem em um único dia serão medidos na validação. A estimativa de custo depende de um ciclo posterior autorizado no Render.

## Critérios de aceite

- Uma consulta lenta cede lugar às demais e registra seu intervalo como pendente, com causa verificável.
- A próxima execução tenta o intervalo lento em dias, reaproveita as confirmações válidas e prioriza consultas pendentes ainda sem tentativa.
- Publicação e atualização de contratos avançam com progresso independente. O manifesto do R2 é publicado antes de confirmar novas janelas de contratos.
- O teste isolado comprova retomada sem duplicação de dados, sem perda de cobertura confirmada e com controle do tempo de espera pelo PNCP.

## Observações para a skill implementar

- Usar este plano como referência após a etapa `/implementar`. As alterações locais feitas na tentativa anterior permanecem para revisão nesse momento.
- A aprovação atual é para salvar o plano. Migrations, publicação e execução em produção seguem as autorizações específicas do projeto.
