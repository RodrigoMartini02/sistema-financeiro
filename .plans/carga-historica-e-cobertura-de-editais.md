# Carga histórica e cobertura de Editais

## Origem

- Diagnóstico do Pregão Eletrônico 90030/2024 de Governador Celso Ramos, SC, controle PNCP `82892373000189-1-000015/2024`.
- Plano preliminar autorizado para registro em 15/12/2026.
- Classificação `fullstack` com ajuste no coletor local e na documentação operacional.

## Resumo

O pregão contém a expressão “gestão tributária” e está no PNCP. O coletor aceita o registro oficial e a busca combina corretamente o termo, o município e o ano. A consulta em produção encontrou zero editais de Governador Celso Ramos em 2024 e nenhuma janela confirmada de pregões eletrônicos que cobrisse a publicação em 16/08/2024 ou a atualização em 29/01/2025.

Fazer o script do PC ler a data inicial dos Editais, confirmar a retomada com os registros já gravados e mostrar a cobertura disponível quando a busca de Editais ficar vazia. Manter o contexto geográfico e as etiquetas no atalho para Contratos.

## Escopo

### Dentro do escopo

- Permitir `TENDERS_NOTICES_BACKFILL_FROM` como opção de `collector.env`. O valor inicial a configurar no PC da coleta é `2021-01-01`.
- Verificar a retomada após interrupções, a confirmação após persistência e o reaproveitamento das janelas confirmadas.
- Usar a cobertura do PNCP para explicar resultados vazios em Editais, com acesso à fonte oficial.
- Preservar esfera, UF, municípios e os termos atualmente aplicados no atalho para Contratos. Deixar o ano do contrato disponível para seleção.

### Fora do escopo

- Novas fontes, incluindo o Diário Oficial dos Municípios de Santa Catarina, e recuperação do Contrato 002/2025.
- Mudanças na operação de reset de contas, nas regras de etiquetas e na busca normal dos acervos.
- Aplicação de migrations, alteração da configuração real do PC, execução da carga em produção e publicação no Render. Essas ações operacionais dependem de autorização específica.

## Leitura de contexto

- `AGENT.md` e `CLAUDE.md` orientam as etapas de planejamento, implementação e publicação, o uso do Drizzle e o isolamento entre contas e produtos.
- `run-collector-on-pc.ps1` lê as chaves obrigatórias do arquivo e chama `daily-jobs` no modo `daily`. O modo `backfill` do script executa a carga de Contratos.
- A rotina diária já tem a etapa `tenders-notices-backfill`, com até 30 minutos por rodada. `runIncremental` consulta publicações e atualizações e registra a conclusão por janela em `licitacoes.coleta_execucao`.
- A API já tem a rota `/collection/search-coverage`. O estado de cobertura do PNCP é desconhecido por padrão. A interface de Contratos já usa `SearchCoverageDetails` quando a busca retorna vazia.

## Impacto por área

| Área | Ajuste |
| --- | --- |
| Coletor no PC | Ler, validar e repassar a data inicial opcional. Exibir a data efetiva no `-DryRun`. |
| API | Calcular a cobertura de Editais a partir das janelas de coleta registradas e dos filtros da busca necessários para interpretar essas janelas. |
| Interface | Exibir a cobertura no estado vazio de Editais e reaproveitar os filtros compatíveis no atalho para Contratos. |
| Banco | Usar os registros e índices atuais. |
| Operação | Acompanhar o avanço no PC de coleta e validar o caso real após autorização para executar a carga. |

## Arquivos provavelmente afetados

| Arquivo | Finalidade |
| --- | --- |
| `apps/tenders/api/scripts/run-collector-on-pc.ps1` | Receber a data em `collector.env`, validar e apresentar a configuração no `-DryRun`. |
| `apps/tenders/api/src/collector/runs.ts` e `apps/tenders/api/src/collector/queryWindows.ts` | Conferir a retomada presente no coletor. Ajustar somente comportamentos com falha demonstrada. |
| `apps/tenders/api/src/collector/dailyRoutine.ts` | Conferir se a etapa histórica comunica o progresso e as janelas pendentes de forma verificável. |
| `apps/tenders/api/src/services/searchCoverage.ts` e `apps/tenders/api/src/routes/overview.ts` | Calcular e expor a cobertura no recorte selecionado. |
| `apps/tenders/web/src/components/SearchCoverageDetails.tsx` e `apps/tenders/web/src/screens/SearchScreen.tsx` | Mostrar a cobertura no resultado vazio e preservar o contexto no atalho para Contratos. |
| `apps/tenders/api/README.md` | Documentar a configuração, a confirmação da etapa e o teste de aceite operacional. |

## Estratégia de implementação

1. Aceitar `TENDERS_NOTICES_BACKFILL_FROM` como chave opcional. Dar precedência a um valor explícito do ambiente do processo para permitir ajustes em uma execução manual. Validar uma data de calendário antes de iniciar a rotina e exibir o valor efetivo ou a indicação de etapa desativada no `-DryRun`. Documentar a data de 2021 e manter a ativação por configuração explícita.
2. Cobrir com testes a retomada já implementada. Simular um lote parcialmente gravado seguido de interrupção e executar a mesma janela de novo. Confirmar que o coletor mantém a lacuna pendente, evita duplicatas e reaproveita as janelas confirmadas. Preservar os limites, as travas e a política de alertas da carga histórica. Se houver falha reproduzível, corrigir no fluxo existente.
3. Usar `recordedQueryWindows` e `pendingQueryWindows` para interpretar o progresso. Considerar a modalidade, a esfera, a UF e os limites de data da janela. Reconhecer uma janela nacional `*` para uma UF somente com abrangência compatível. Exigir janelas que cubram todo o recorte para confirmar a cobertura. Usar cobertura desconhecida quando faltarem metadados. Comunicar quais períodos de publicação ou atualização foram consultados.
4. Reaproveitar `SearchCoverageDetails` no resultado vazio de Editais. Utilizar a rota existente para a consulta de metadados. Manter a leitura principal e a paginação independentes da disponibilidade da informação de cobertura. No atalho para Contratos, encaminhar UF, municípios, esfera, etiquetas, texto e modo de combinação. O ano selecionado em Editais corresponde ao ano da compra, então o filtro de ano do contrato fica editável para a busca seguinte.

## Segurança, dados e multi-tenant

- As janelas do PNCP descrevem dados públicos. A rota continua sob as regras de acesso do aplicativo e retorna somente metadados de cobertura.
- Usar Drizzle para consultar a tabela de execuções. Restringir a leitura ao conjunto de janelas pertinentes à pesquisa.
- Validar a configuração em modo de somente leitura com o `-DryRun`. Usar dados fictícios e ambiente isolado nos testes com gravação.

## Validações necessárias

- Testar a configuração ausente, válida, inválida e presente tanto no ambiente do processo quanto no arquivo. Confirmar que o modo `backfill` de Contratos mantém seu fluxo.
- Testar uma janela concluída, uma janela parcial, retomada sem duplicatas e reaproveitamento de uma janela inteiramente confirmada. Usar `queryWindows.test.ts`, `noticeRuns.db.test.ts` e `dailyRoutine.test.ts` para orientar as validações.
- Testar cobertura desconhecida, pendente, parcial e confirmada. Verificar que uma janela de outra modalidade, esfera ou UF não preenche uma lacuna do recorte selecionado.
- Testar a renderização do estado vazio com a fonte oficial e conferir os filtros do link para Contratos. Confirmar que a busca geral conserva sua paginação e o comportamento das etiquetas.
- Após autorização operacional, validar uma janela que inclua a publicação de 16/08/2024 usando o coletor do PC. Conferir o controle PNCP no acervo e localizar o edital com `gestão tributária`, Governador Celso Ramos e ano 2024.

## Riscos e pontos de atenção

- A carga desde 2021 pode levar várias rodadas. O aceite operacional depende da recuperação do período pesquisado.
- Uma janela recente concluída pode coexistir com lacunas de anos anteriores.
- Conservar a trava do coletor evita concorrência de gravação entre a execução diária e um eventual piloto manual.

## Perguntas em aberto

- A configuração efetiva de data inicial no PC que executa a coleta ainda precisa ser conferida quando houver acesso a essa máquina.

## Critérios de aceite

- No PC, a rotina recebe a data de Editais do `collector.env` e o `-DryRun` informa a configuração efetiva.
- Janelas incompletas podem ser reprocessadas sem duplicar editais e sem repetir janelas já confirmadas.
- A busca vazia explica a cobertura do recorte com os metadados disponíveis e oferece a fonte oficial.
- O atalho para Contratos preserva o local e a pesquisa por texto e etiquetas, com o ano do contrato disponível para escolha.
- Após a recuperação autorizada, o Pregão 90030/2024 aparece pelos filtros que reproduzem o caso original.

## Instruções para implementar

Implementar primeiro a configuração do coletor e testar a retomada. Em seguida, integrar a leitura de cobertura à busca vazia e ajustar o atalho para Contratos. Executar as validações locais antes da finalização e registrar separadamente o aceite operacional da recuperação do pregão.
