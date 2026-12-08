# Plano de implementação do desempenho do Rastreador de Licitações

## Origem

- Especificação “Prompt para o agente”, enviada e aprovada nesta conversa em 8 de dezembro de 2026.
- Referência anterior em [Pendências do Rastreador de Licitações](tenders-tracker-backlog.md).
- Código analisado na revisão `94660831`.
- Classificação **fullstack**. As telas e o cache do cliente participam da latência, e os serviços da API passam por PostgreSQL e pelo leitor DuckDB. Alterações de schema e de infraestrutura dependem de evidência própria.

## Resumo

Investigar e corrigir a latência do Início, da lista de Concorrentes e do detalhe de um CNPJ acompanhado na área `/licitacoes/app/`. A prontidão exige os dados definitivos à vista e controles utilizáveis.

| Tela | Meta com cache aquecido | Referência inicial em produção |
| --- | --- | --- |
| Início | Menos de 2 s com Publicações e dados principais utilizáveis | Mediana de 5,72 s |
| Concorrentes | Menos de 3 s com tabela e indicadores principais | Tabela com mediana de 2,90 s. Indicadores em 18,36 s e 16,72 s nas duas primeiras rodadas. A terceira terminou com indicadores pendentes |
| Detalhe de CNPJ acompanhado | Menos de 3 s com conteúdo principal e indicadores | Conteúdo principal com mediana de 8,72 s. Detalhe completo com mediana de 18,64 s |

A referência inclui a latência da observação pelo navegador. O `Server-Timing` da API ficou sem confirmação naquela medição.

## Escopo

### Dentro do escopo

- Medir os três fluxos antes de editar código, identificar a contribuição do cliente, da API e das consultas e corrigir as causas confirmadas.
- Corrigir as falhas de seleção do conjunto de dados que foram reproduzidas localmente com o esquema vigente do DuckDB.
- Reusar componentes, serviços e consultas existentes. Rever carregamento, dependências e invalidação apenas nos pontos que participam dos três fluxos.
- Comparar dados e comportamento antes e depois e validar as metas com a mesma conta, esfera e CNPJ.

### Fora do escopo

- Redesenho de telas, mudanças em regras de negócio, permissões, fontes, forma de calcular indicadores ou comportamento de atualização.
- Alterações no coletor, Agendador, hospedagem ou `.env`. Publicação, migrations e alterações de schema seguem seus próprios fluxos de autorização.

## Leitura de contexto

- `AGENT.md`, `AGENTS.md` e `CLAUDE.md`. Os caminhos `frontend/AGENT.md`, `backend/AGENT.md`, `apps/tenders/web/AGENT.md` e `apps/tenders/api/AGENT.md` foram conferidos.
- Especificação de desempenho e evidência enviadas na conversa e plano anterior do Rastreador.
- Entrada autenticada, telas, serviços, chaves de consulta e mutações que atualizam os dados de Concorrentes.
- Rotas e serviços de Início, CNPJ e Concorrentes, consultas do leitor e definições dos conjuntos de dados do DuckDB.

## Impacto por área

### Frontend

- A entrada autenticada resolve `/access` antes de montar as rotas. Distinguir esse custo do retorno interno à tela, com a sessão e as consultas já carregadas.
- O Início carrega `/dashboard` e indicadores de Concorrentes. Confirmar qual consulta determina cada marco e manter explícita a espera por dados definitivos. A consulta `dashboardView` usa a configuração global de atualização do React Query.
- A lista habilita o resumo após obter os concorrentes acompanhados. O resumo já é calculado em lote no backend. Medir o custo da dependência entre as duas requisições e preservar o caso de lista vazia, as mensagens de erro, a ordenação e a atualização depois de acompanhar, editar ou remover.
- Mapear a gaveta da lista e a página própria de CNPJ como fluxos distintos. A página do concorrente dispara o resumo do CNPJ e as tendências. Manter a aba Contratos, Órgãos clientes e a página geral de CNPJ funcionais ao reaproveitar as consultas.

### Backend

- O Início espera fontes públicas e privadas em uma única resposta. Medir agregações do catálogo, casamento das buscas salvas, acompanhamento, prazos e atualização. O catálogo já tem cache por esfera e dia de Brasília.
- O resumo de Concorrentes repete a leitura da lista de CNPJs autorizados antes do cálculo em lote. Verificar latência e volume no PostgreSQL e na fila do DuckDB antes de mudar o contrato de carregamento.
- O resumo de CNPJ, inclusive em `compact=1`, consulta contratos como fornecedor, vitórias, contratos como órgão, cobertura e editais. Acompanhar os custos individuais e o custo da evolução do concorrente, preservando o que cada consumidor usa.
- A falha de coluna foi reproduzida usando as definições reais do armazém em DuckDB local. O resumo do fornecedor falhou em Municipal, Estadual e Federal. O resumo em lote e a evolução falharam em Estadual e Federal. A origem é consultar `esfera` pelo conjunto `fornecedor`, ausente nele. O teste demonstra a falha de execução. A parcela da latência em produção depende da instrumentação.
- As rotas de Início e CNPJ já definem `Server-Timing`. Verificar a leitura pelo navegador e acrescentar durações agregadas em pontos que faltarem. O leitor já registra `queueMs` e `queryMs` para consultas lentas.

### Banco de dados

- Usar planos de execução e um recorte autorizado com volume e seletividade representativos para validar suspeitas de varredura e agregação no PostgreSQL e no DuckDB. Comparar consultas com os mesmos filtros e resultados.
- Selecionar apenas conjuntos de dados com as colunas necessárias à consulta. Aproveitar a ordenação por fornecedor onde o filtro permitir e conferir o plano de execução nos recortes que exigem esfera.
- A investigação inicial usa código e consultas existentes. Qualquer alteração de schema, índice ou republicação de um conjunto do armazém deve ser justificada pela medição e aprovada separadamente.

Atenção às migrations. O ambiente atual pode estar apontando para produção e sua execução exige confirmação explícita.

### Infraestrutura e publicação

- Registrar primeira abertura e eventual aquecimento da API ou do leitor separadamente das rodadas com cache aquecido. Registrar elegibilidade de cache no cliente e no servidor e, quando disponível, a publicação do armazém usada em cada rodada.
- Usar a cadeia atual de build e publicação. O plano trata as mudanças locais e a validação. A publicação segue o fluxo `finalizar` e sua respectiva autorização.

## Arquivos provavelmente afetados

- `apps/tenders/web/src/screens/DashboardScreen.tsx`, `CompetitorsScreen.tsx`, `CompetitorScreen.tsx` e `CnpjScreen.tsx`, conforme o caminho medido.
- `apps/tenders/web/src/hooks/useCompetitors.ts`, `services/queryKeys.ts`, `services/overviewService.ts`, `services/competitorsService.ts` e `services/cnpjService.ts`.
- `apps/tenders/api/src/routes/overview.ts`, `routes/competitors.ts` e `routes/cnpj.ts`.
- `apps/tenders/api/src/services/dashboard.ts`, `services/dashboardMarket.ts`, `services/savedSearchMatches.ts`, `services/competitors.ts` e `services/cnpjPage.ts`.
- `apps/tenders/api/src/contractStore/cnpjQueries.ts`, `contractStore/competitorQueries.ts` e os pontos de medição do leitor, quando necessários.

## Estratégia de implementação

1. Antes de editar código, registrar a primeira abertura e três rodadas com cache aquecido, com a mesma conta, esfera e CNPJ já acompanhado. Registrar o caminho exato até o detalhe e manter esse caminho no pós-teste. Medir do início da navegação até o marco visível e utilizável, com marcos intermediários da tabela e do conteúdo principal. Separar navegação interna de recarga que recria o cache da aplicação. Preservar os valores apresentados para comparação.
2. Mapear os tempos de acesso inicial, carregamento e renderização do cliente, início e fim das requisições essenciais, processamento da API, consultas ao PostgreSQL e espera e execução no DuckDB. Capturar `Server-Timing` quando disponível. Se faltar visibilidade, acrescentar durações agregadas seguindo o padrão existente e repetir a medição de diagnóstico antes de escolher a otimização.
3. Corrigir a seleção do conjunto DuckDB nos caminhos afetados e cobrir Municipal, Estadual, Federal e o recorte sem esfera explícita. Usar igualdade de resultados e planos de execução para validar outras mudanças de consulta.
4. Otimizar as etapas comprovadamente críticas. Avaliar redução de consultas, dependências entre requisições e reaproveitamento de resultados antes de ampliar concorrência. Remover um caminho substituído só após identificar seus consumidores e verificar a equivalência.
5. Rodar as validações existentes e os testes de regressão. Repetir as medições com as mesmas condições, informar cada tempo, a mediana, erros e rodadas incompletas. Em cada rodada, registrar os marcos intermediários e a prontidão completa.

## Regras de negócio identificadas

- Preservar cálculos, fontes, filtros, paginação, ordenação, permissões, escopo da conta e da esfera, concorrentes acompanhados e critérios de atualização.
- Placeholders, números provisórios, tabela com indicadores pendentes e telas com erro são estados intermediários na medição.
- Preservar o funcionamento com lista vazia, sem registros para uma esfera e com o acervo em atualização.

## Regras multi-tenant e segurança

- Resolver conta e usuário pela sessão validada. Restringir consultas privadas aos vínculos autorizados.
- Se houver cache, separar dados públicos dos dados privados e incluir todas as dimensões aplicáveis, como conta, usuário, esfera, CNPJ, parâmetros, revisão do armazém e dia de vigência.
- Garantir que troca de conta, esfera ou CNPJ isole respostas antigas e em trânsito. Revisar cancelamento e as invalidações que sustentam a atualização dos resultados.
- Registrar somente durações agregadas na instrumentação. Manter o escopo autenticado das rotas e os contratos dos consumidores existentes.

## Validações necessárias

- Validar o CNPJ, a esfera, as opções de consulta e o acesso conforme as regras existentes.
- Comparar totais, valores, vigência, agrupamentos, séries de publicações e evolução mensal para os mesmos filtros e entradas.
- Registrar a primeira abertura e o aquecimento real do cache. Diferenciar falha de consulta, espera no leitor e resultado genuinamente vazio.

## Testes necessários

### Frontend

- Cobrir os três marcos de prontidão, os estados de carregamento e erro e a atualização depois das mutações existentes. Exercitar respostas fora de ordem na troca de esfera ou CNPJ e garantir isolamento na troca de conta.

### Backend

- Reproduzir a regressão em DuckDB com as definições reais e contratos representativos. Validar valores e resultados por esfera, lote de CNPJs e o caso vazio.
- Conferir visibilidade por conta e usuário dos concorrentes e dos dados privados do Início. Se houver cache, testar reuso, invalidação, expiração e falhas.
- Conferir a instrumentação sem expor parâmetros sensíveis, SQL ou nomes das contas.

### E2E

- Fazer as rodadas na sessão autenticada autorizada. Usar os mesmos recortes e marcos antes e depois. Registrar abertura inicial e cache aquecido separadamente.

## Comandos de validação sugeridos

```powershell
npm test
npm run typecheck
npm run build:tenders
npm --prefix apps/tenders/api test
npm --prefix apps/tenders/api run build
```

Os testes que usam PostgreSQL ou dados reais dependem de um destino autorizado identificado.

## Riscos e pontos de atenção

- Aguardar só a tabela ou o título do detalhe pode registrar uma melhora falsa enquanto o DuckDB ainda carrega os indicadores.
- Um cache mais amplo pode servir dados de outra conta, esfera, revisão do acervo ou dia de vigência se a chave e a invalidação forem incompletas.
- Aumentar concorrência indiscriminadamente pode transferir tempo da aplicação para a fila e ampliar a pressão sobre o PostgreSQL e o leitor.
- O teste do DuckDB local confirma o erro de coluna. Seu custo e a contribuição dos demais gargalos na produção dependem de uma medição instrumentada.

## Perguntas em aberto

- O acesso à aba autenticada ainda precisa ser confirmado neste ambiente. O recorte da evidência original, incluindo esfera e o caminho até o mesmo CNPJ acompanhado, precisa ser identificado na sessão ou no registro da medição.
- O texto da especificação terminou no último item de validação. O plano aplica o mesmo método de medição e o mesmo recorte às comparações antes e depois.

## Critérios de aceite do plano

- Início pronto em menos de 2 s com cache aquecido. Concorrentes e detalhe prontos em menos de 3 s com cache aquecido. Informar os três tempos e a mediana de cada fluxo.
- Primeira abertura separada e marcos intermediários registrados. Informar medições incompletas com a etapa ainda pendente.
- Os testes demonstram equivalência dos resultados, funcionamento por esfera e isolamento na troca de conta, esfera e CNPJ.
- As evidências permitem relacionar cada correção a um erro reproduzido ou a um gargalo medido.

## Observações para a skill implementar

- Usar este plano e a especificação da conversa como referência. A medição autenticada antes das edições é parte da sequência aprovada.
- Seguir as regras do projeto para autorizações operacionais. Consolidar as evidências e descrever qualquer critério que permaneça sem confirmação.

## Evidências da implementação

- O usuário confirmou que a referência inicial foi medida em produção. Esses valores serviram de referência para a implementação. O Chrome local reproduziu os caminhos com conta fictícia e latências controladas para identificar a ordem das requisições.
- No teste de navegador, antes da mudança a requisição de indicadores começou 8 ms após a resposta da lista. Depois, começou 3 ms após o início da requisição da lista, ainda durante o carregamento dela. As respostas atrasadas da esfera e do CNPJ anteriores ficaram fora da tela atual. A troca de conta foi exercitada em um cenário separado.
- Com 60 mil editais sintéticos no PostgreSQL descartável, a consulta que calcula novos editais nas buscas salvas passou de mediana de 559 ms para 49 ms em três execuções de `EXPLAIN ANALYZE`. Os valores do Início foram comparados com a resposta completa, usando cinco combinações de conta, usuário e esfera. Os indicadores e as publicações coincidiram nos cinco casos.
- As consultas de CNPJ e Concorrentes foram exercitadas no DuckDB com os arquivos de teste do armazém. A regressão de esfera, o reaproveitamento por publicação, a troca de revisão e a nova tentativa após falha ficaram cobertos.
- Passaram o build do frontend, a checagem de tipos da raiz, o build da API, os 652 testes da raiz e 759 testes da API. A configuração da suíte deixou a integração PostgreSQL do projeto desativada. A comparação do Início foi executada separadamente no banco descartável.
- A medição autenticada após a publicação permanece pendente. As medições locais demonstram os pontos corrigidos e a preservação dos valores, com dados e condições próprios de teste.
