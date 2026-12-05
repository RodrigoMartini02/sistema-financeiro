# Plano de implementação — Alimentação contínua de editais e contratos

## Origem

- Especificação aprovada na conversa de 05/12/2026, como complemento ao [plano de esferas e cobertura de Licitações](esferas-e-cobertura-licitacoes.md).
- Data do planejamento: 05/12/2026.
- Classificação: `frontend + backend + database`, com operação no cron do Render e no Cloudflare R2 existentes.

## Resumo

Alimentar continuamente o acervo de editais e contratos municipais com o PNCP e fontes oficiais complementares. Cada fonte deve ter um recorte conhecido, uma frequência e um marco de atualização. O usuário deve conseguir pesquisar os dados no acervo e, quando a busca estiver vazia, consultar a cobertura conhecida e acessar a fonte oficial disponível.

## Escopo

### Dentro do escopo

- Dar continuidade ao reparo local das janelas pendentes de 04/12/2026 e aos lotes de RJ e PE previstos na carga inicial. Usar os marcos confirmados para iniciar a operação contínua.
- Reutilizar os conectores de Petrópolis, TCE-RJ e TCE-PE e acrescentar agendamento recorrente por fonte e recorte. Preservar a prioridade da atualização municipal do PNCP.
- Inventariar fontes oficiais por UF, tipo de registro e disponibilidade de documentos. Pilotar o LicitaCon do TCE-RS para licitações e contratos municipais.
- Consultar mudanças quando o provedor oferecer um filtro incremental. Em fontes com arquivo consolidado, verificar a versão e importar registros novos ou alterados. Em catálogos anuais sem marcador de versão ou mudança confiável, revisitar períodos recentes em rodízio com orçamento por fonte.
- Expor a situação conhecida da cobertura nas buscas vazias de Editais e Contratos, incluindo a última atualização confirmada e a página oficial do recorte, quando disponível.

### Fora do escopo

- Recarga do histórico PNCP confirmado, varredura permanente de todos os portais municipais, coleta externa disparada por pesquisas de usuários e espelhamento em massa de documentos.
- Contratação de infraestrutura permanente adicional. Este plano usa o cron do Render e o R2 existentes.
- Ativação imediata das três esferas para coleta em produção. A expansão estadual e federal continua no fluxo de pilotos separados do plano de esferas.

## Leitura de contexto

- `AGENT.md`, `AGENTS.md` e `CLAUDE.md` da raiz. A inspeção não encontrou `AGENT.md` nos diretórios relevantes de frontend ou backend.
- [Plano de esferas e cobertura](esferas-e-cobertura-licitacoes.md), [plano de cobertura histórica](cobertura-historica-licitacoes.md) e [operação do coletor](../../apps/tenders/api/README.md).
- `dailyRoutine.ts`, `dailyRoutineSteps.ts`, `localRecovery.ts`, `municipalRuns.ts`, `municipalSources.ts`, `tcePeSource.ts`, `collectionOverview.ts`, `routes/overview.ts`, `SearchScreen.tsx` e `ContractsScreen.tsx`.
- [Licitações Consolidadas do TCE-RS](https://dados.tce.rs.gov.br/dataset/licitacoes-consolidado-2026) e [Contratos Consolidados do TCE-RS](https://dados.tce.rs.gov.br/dataset/contratos-consolidado-2026). As duas bases incluem referências a documentos. A frequência real de publicação e o tamanho dos arquivos serão medidos no piloto.

## Linha de base

- O comando local e os conectores existentes estão na branch `feat/R/esferas-e-cobertura-licitacoes`. O inventário em leitura identificou 3.320 lotes sem confirmação nas fontes selecionadas de RJ e PE. Recalcular o inventário antes de rodar a carga.
- A fila municipal atual pula janelas já confirmadas. A alimentação recorrente precisa guardar seu próprio marco e distinguir a carga histórica da atualização posterior do mesmo recorte.
- Antes da passagem para o Render, validar a versão em execução, o build web e a revisão do acervo no R2. O build web padrão da implementação anterior encontrou uma falha na pasta de saída do Rolldown no Windows.

## Impacto por área

### Frontend

- Reaproveitar os estados de carregamento, vazio e erro das telas de Editais e Contratos. Quando a consulta vier vazia, exibir “Nenhum resultado no acervo para este recorte”.
- Mostrar a última atualização confirmada, as fontes conhecidas e o estado do período consultado quando os filtros permitem esse recorte. Distinguir cobertura verificada, parcial, pendente, fonte indisponível e cobertura desconhecida.
- Disponibilizar o endereço oficial já identificado para o recorte. Indicar quando o link abre a pesquisa geral da fonte e quando aponta direto para um documento. Preservar filtros, favoritos, detalhes e a regra de uma esfera ativa por vez.
- Aplicar o mesmo recorte da busca à consulta de cobertura e à chave do cache. Consumir os metadados pela API de Licitações, preferencialmente no próprio retorno vazio ou por consulta leve sob demanda.

### Backend

- Selecionar as fontes vencidas após as etapas prioritárias da coleta municipal. Reaproveitar conectores, arquivos brutos, controles de disco, travas e publicação do armazém existente.
- Manter controle por fonte, esfera, município ou órgão quando disponível e tipo de registro. Usar cursor ou data confirmada, versão de arquivo ou identificação de janela conforme o recurso que a fonte oferece.
- Em arquivos versionados, validar metadados do provedor antes de baixar. Se a versão mudar, comparar os registros por identidade e conteúdo. Em catálogos anuais sem versão confiável, limitar cada consulta a uma janela configurada e comparar o conteúdo antes de publicar.
- No TCE-RS, validar o vínculo entre código do órgão, município e esfera. Importar por lotes os registros e referências a documentos pertinentes ao piloto e aproveitar o catálogo existente de municípios. Identificar a proveniência e usar as rotas de detalhe e arquivos já existentes.
- Estender o serviço de status da coleta ou o contrato de retorno das buscas para incluir a cobertura do recorte. Preservar autorização por conta e os contratos existentes da API.

### Banco de dados

- Começar com `licitacoes.coleta_execucao` para o histórico operacional e `licitacoes.edital_fonte` para referências de editais. Manter os contratos no armazém publicado no R2 e suas referências pela identidade da fonte.
- Se a leitura das execuções existentes não sustentar consultas de cobertura e agendamento, prever uma estrutura aditiva e indexada por fonte, recorte e tipo de registro. Campos candidatos incluem o último marco confirmado, a versão processada, a próxima tentativa, o intervalo coberto e o motivo da indisponibilidade.
- Tratar o progresso por fonte de forma independente. Preservar a última publicação válida após erro de ingestão e confirmar o novo marco somente depois das gravações e publicações aplicáveis.

**Atenção:** migrations não devem ser executadas sem confirmação explícita do usuário, pois o ambiente atual pode estar apontando para produção.

### Infra/Deploy

- Executar a carga inicial e os reparos amplos no PC em lotes retomáveis. Coordenar o PC e o Render para manter um único gravador ativo no mesmo acervo.
- Usar o cron existente no Render para a alimentação contínua. Limitar tempo, disco, número de requisições e frequência por fonte. Adiar a fonte temporariamente quando o provedor limitar ou interromper o acesso e manter as demais elegíveis.
- Verificar o espaço de arquivo compactado e descompactado antes do piloto de bases anuais. Processar somente as tabelas necessárias, em lotes ou por fluxo, e manter a folga exigida para publicar no R2.
- Medir duração, disco temporário, solicitações e bytes de leitura e gravação no R2, quantidade de registros inéditos e estimativa de custo em reais. Confirmar que as fontes complementares cabem no orçamento observado antes de expandir.

## Arquivos provavelmente afetados

- Coletor em `apps/tenders/api/src/collector/`, principalmente `dailyRoutine.ts`, `dailyRoutineSteps.ts`, `municipalRuns.ts`, `municipalSources.ts`, `localRecovery.ts` e o conector do TCE-RS.
- API em `apps/tenders/api/src/routes/overview.ts`, `services/collectionOverview.ts` e serviços de busca de editais e contratos.
- `apps/tenders/api/src/db/schema.ts`, se o controle de cobertura exigir alterações aditivas.
- Frontend em `apps/tenders/web/src/screens/SearchScreen.tsx`, `ContractsScreen.tsx`, serviços, hooks e chaves de consulta relacionados. Operação em `apps/tenders/api/README.md`.

## Estratégia de implementação

1. Conferir os marcos existentes e o estado da rodada local. Reaproveitar as janelas confirmadas, com autorização específica para operações de produção.
2. Separar a seleção de lotes iniciais da cadência de atualização recorrente. Associar fonte, tipo de registro e recorte ao último progresso confirmado e à próxima consulta.
3. Validar dois modos em ciclos sucessivos. Usar cursor ou data quando houver suporte confiável. Para arquivo, verificar a versão, importar somente diferenças e preservar a última versão válida em caso de falha.
4. Pilotar RJ e PE como fontes recorrentes e o TCE-RS como primeira ampliação. Medir o ganho de cobertura para editais e contratos separadamente e documentar as fontes candidatas das demais UFs.
5. Adicionar a indicação de cobertura e o acesso oficial às buscas vazias. Verificar os recortes por esfera, município, período e tipo, mantendo o caminho de leitura leve.
6. Validar a retomada, os limites do cron e a abertura do app no ambiente alvo antes da ativação autorizada. Expandir por etapas conforme o ganho de cobertura, a qualidade dos documentos e as medições de custo.

## Regras de negócio identificadas

- Carga inicial e atualização recorrente registram marcos próprios e alimentam o mesmo acervo.
- Editais e contratos permanecem entidades distintas. Vincular os dois e conciliar referências de origens diferentes quando houver identificação confiável. Preservar os casos ambíguos e os links existentes.
- A versão publicada de um arquivo, a última tentativa e a última atualização confirmada representam eventos distintos. Uma resposta vazia validada indica ausência naquela consulta e naquele recorte.
- Um link oficial de extrato deve ser identificado como extrato. As telas reaproveitam a referência ao documento e a mesma cópia no R2 quando arquivada.
- Classificar a esfera pelo órgão responsável. Um Tribunal de Contas estadual pode ser fonte de licitações e contratos de órgãos municipais.

## Regras multi-tenant e segurança

- O acervo público é compartilhado. Favoritos, acompanhamentos, alertas e buscas salvas continuam filtrados pela conta autorizada.
- Reusar a autorização atual para busca e documentos. Validar endereços oficiais e consumir apenas os arquivos públicos necessários. Aplicar as regras de tratamento de dados pessoais do coletor antes de arquivar lotes brutos.
- Preservar a separação entre Licitações e Finanças. A entrega mantém os fluxos existentes de relatórios e geração de PDFs.

## Validações necessárias

- Validar fonte, esfera, município, órgão, datas, versão, sequência de páginas, totais e integridade dos arquivos antes de marcar uma janela como coberta.
- Conferir a estabilidade da chave de origem e distinguir reedição, duplicidade, falha de publicação e fonte temporariamente indisponível.
- Validar o roteamento da busca vazia para a fonte do recorte. Usar o estado desconhecido quando a evidência disponível for insuficiente.

## Testes necessários

### Frontend

- Busca vazia com cobertura confirmada, parcial, pendente, indisponível e desconhecida. Exibição do link oficial quando presente e troca de recorte sem reutilizar metadados incorretos.

### Backend

- Reexecução da mesma versão, versão nova com registros alterados, atualização por cursor, janela vazia válida e falha de origem ou R2 sem perder o último marco confirmado.
- Isolamento dos estados de diferentes fontes e recortes. Validação da origem de links, preservação dos dados por conta e prioridade da atualização municipal no cron.

### E2E

- Testar carga inicial seguida de dois ciclos recorrentes simulados. Um ciclo com a mesma versão mantém o acervo. O outro, com publicação nova, atualiza a busca. Simular uma fonte atrasada e verificar a mensagem em tela.

## Comandos de validação sugeridos

```powershell
npm --prefix apps/tenders/api test
npm --prefix apps/tenders/api run build
npm --prefix apps/tenders/web test
npm --prefix apps/tenders/web run typecheck
npm run build:tenders
```

Executar `test:tenders-db` somente após verificar que o banco e o armazenamento usados nos testes são isolados dos destinos de produção.

## Riscos e pontos de atenção

- **Tempo e disco.** Um arquivo anual grande pode atrasar a rotina. Verificar o tamanho e medir o processamento antes de habilitar a fonte no Render.
- **Atualidade.** Datas declaradas pelo portal e janelas realmente processadas podem divergir. Exibir o último sucesso confirmado e indicar as limitações do recorte.
- **Identidade.** Números iguais em órgãos diferentes ou publicações com metadados incompletos podem produzir associações incorretas. Conciliar somente com evidência suficiente.
- **Interrupções.** Fonte indisponível ou publicação parcial preserva o acervo anterior e adia somente o recorte afetado.

## Perguntas em aberto

Nenhuma decisão de escopo identificada. A frequência efetiva, a cobertura por órgão, o tamanho dos arquivos e o custo da alimentação serão apurados no piloto.

## Critérios de aceite do plano

- RJ e PE participam da atualização recorrente configurada, com próximo processamento e último marco verificáveis. PNCP municipal mantém prioridade.
- O piloto do TCE-RS incorpora registros verificados de licitações e contratos municipais, demonstra a atualização em ciclos sucessivos e mede o ganho de cobertura e o impacto no cron e no R2.
- Ciclos com a mesma versão do arquivo preservam as contagens e dispensam novo processamento quando a versão puder ser confirmada antes do download. Uma versão nova publica as mudanças sem duplicação.
- Busca vazia distingue ausência de registros no acervo de cobertura incompleta e fornece acesso à fonte oficial quando disponível.
- A carga local, a recorrência e a operação em produção mantêm os marcos e a última revisão válida do acervo após interrupções.

## Observações para a skill implementar

- Usar este plano junto com o plano de esferas. Preservar as melhorias já implementadas e a regra de uma esfera por vez.
- Conferir as regras da raiz e o estado da branch antes de editar. Validar alterações com destinos isolados, incluindo o build do frontend.
- Obter autorização explícita para a carga real, alterações no agendamento do Render, aplicação de migrations e publicação. Medir a transição antes da expansão por UF.
