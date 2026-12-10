# Plano — Estabilizar a abertura de Contratos

## Origem

- Pedido de 10/12/2026 após a publicação da busca simplificada.
- Referências `.plans/licitacoes-primeira-carga-das-listas.md` e `.plans/simplificar-busca-remover-meu-ramo.md`.
- Classificação `backend-only` e `infra/deploy` para a etapa operacional.
- Salvamento do plano autorizado pela resposta “sim”.

## Resumo

Garantir que o coletor consiga gerar e reparar a primeira página a partir da revisão vigente de Contratos e que a API possa servi-la na abertura padrão da esfera. Registrar qual revisão está ativa e qual caminho atendeu o pedido. A correção só estará validada após uma abertura autenticada de Contratos municipais em produção.

## Escopo

### Dentro do escopo

- Conferir, por leitura, a revisão do coletor no PC, a revisão publicada no R2, a validade das páginas por esfera e a revisão disponível na API.
- Reparar o manifesto com página ausente ou rejeitada mesmo quando o coletor roda sem contratos novos e no mesmo dia da publicação.
- Preservar a identidade do conjunto de Contratos, os arquivos, os totais, os demais conjuntos publicados e o progresso da coleta no reparo.
- Informar nos logs do coletor e da API a revisão, a disponibilidade da página e o caminho escolhido para a primeira página elegível.
- Publicar as mudanças após autorização específica e verificar a abertura autenticada em produção.

### Fora do escopo

- Mudança de plano do Render, alteração de timeout, migração de banco ou reorganização ampla dos arquivos Parquet.
- Otimização ampla de buscas filtradas. A segunda página e a busca por palavras-chave entram como verificações de regressão e de desempenho.
- Redesenho da interface, ativação de um coletor paralelo ou reinício da carga histórica.

## Leitura de Contexto

- `AGENT.md`, `CLAUDE.md` e o README da API de Licitações descrevem o fluxo de aprovação e a coleta em um PC separado do Render.
- O commit `b9950652` introduziu a primeira página por esfera. A atualização posterior de Editais e Contratos retirou o filtro automático **Meu ramo** da abertura.
- O gravador retorna sem publicar quando não há mudanças e a revisão está no mesmo dia da publicação. Essa saída não verifica a presença da página pronta.
- O leitor valida as páginas do manifesto contra a identidade dos arquivos de Contratos. A busca geral pode usar essas páginas antes de terminar a cópia completa. Quando a página está ausente ou inválida, a busca usa o caminho normal.
- O teste local anterior provou o caminho rápido com a cópia bloqueada. A revisão do coletor e a presença e seleção do recorte municipal em produção permanecem por verificar.

## Impacto por Área

### Frontend

- Verificar a abertura e a paginação pelo fluxo existente em Licitações.

### Backend

- Ajustar a decisão de publicação do gravador e o diagnóstico da leitura inicial.

### Banco de Dados

- Sem alterações de schema previstas. Usar a trava atual da coleta e preservar os registros de progresso.

### Infra/Deploy

- Confirmar acesso somente leitura para o diagnóstico. A publicação da API, a atualização operacional do coletor e o reparo do manifesto no R2 exigem autorização antes de ocorrer.

## Arquivos Provavelmente Afetados

- `apps/tenders/api/src/contractStore/writer.ts`
- `apps/tenders/api/src/contractStore/reader.ts`
- `apps/tenders/api/src/contractStore/manifest.ts`
- `apps/tenders/api/src/contractStore/initialPage.ts`
- `apps/tenders/api/src/collector/runContractStore.ts`
- `apps/tenders/api/src/services/contractSearch.ts`
- `apps/tenders/api/src/contractStore/reader.test.ts` e os testes existentes de publicação do armazém.

## Estratégia de Implementação

1. **Diagnosticar a revisão em uso.** Conferir a versão efetiva do coletor e ler os metadados do manifesto atual sem expor conteúdo ou credenciais. Verificar as páginas por esfera e o vínculo com os arquivos publicados. Confrontar com a versão carregada pela API e com um pedido autenticado da primeira página, quando houver acesso autorizado. Se o manifesto contiver uma página válida, investigar a seleção da consulta e a revisão ativa antes de republicar.
2. **Reparar a página a partir do acervo vigente.** Fazer o gravador distinguir publicação dispensável de página ausente ou inválida. No caso sem alterações de contratos, ler o acervo vigente sob a trava existente, gerar e validar as páginas e publicar uma revisão de metadados que aponte para os mesmos arquivos de todas as bases. Preservar o dia de referência dos vigentes, os totais e o progresso. Se a geração ou validação falhar, manter o manifesto publicado, registrar o motivo e permitir nova tentativa. Uma segunda execução com a página válida deve dispensar nova publicação.
3. **Tornar o caminho observável.** Registrar revisão e estado das páginas por esfera no coletor e na API. Distinguir uso da página pronta, página indisponível e consulta incompatível com o recorte. Usar as medições já existentes de fila e DuckDB para a consulta normal. Manter diagnóstico em logs ou na área administrativa existente.
4. **Fechar a operação após autorização.** Conferir destino e versão, atualizar o coletor existente e efetuar o reparo se necessário sob a trava atual. Confirmar no R2 a revisão esperada e aguardar o leitor da API adotar a revisão. Executar o teste autenticado e registrar os resultados, incluindo `Server-Timing` e a revisão servida.

## Segurança, Dados e Multi-Tenant

- A busca e qualquer diagnóstico administrativo continuam sujeitos à autenticação e às permissões vigentes. Favoritos e demais dados da conta são resolvidos no contexto autorizado da requisição.
- Usar apenas metadados operacionais nos logs. Preservar credenciais, conteúdo de contratos, identidade de usuários e chaves privadas.
- Respeitar a trava de publicação e a política de ambiente do coletor. Conferir o destino antes de qualquer operação de produção.

## Validações Necessárias

- Manifesto sem página no mesmo dia e com zero contratos pendentes → publicação de metadados com página válida, mesmos arquivos em todos os conjuntos e sem novo avanço de progresso.
- Manifesto com página incompatível ou rejeitada → reparo usando a revisão correta. Segunda execução com a página válida → comportamento idempotente.
- Falha de geração ou escrita → manifesto em uso continua íntegro. Publicações concorrentes ou de Vencedores preservam a revisão correta.
- Cópia local em preparo com página válida → primeira página geral chega antes da cópia completa. Comparar com a consulta normal em itens, ordenação, esfera, exclusão de empenhos, favoritos e indicação de próxima página.
- Abrir Contratos municipais, página 1, 30 itens, publicação mais recente, sem filtros explícitos. Verificar resposta em produção, repetir após a API estar ativa e registrar separadamente a segunda página e a busca por palavras-chave.

## Testes Recomendados

- Estender os testes existentes do gravador e do leitor com R2 simulado. Cobrir reparo, falha, idempotência e compatibilidade com manifesto anterior.
- Rodar o build e os testes da API de Licitações. Executar testes com escrita no PostgreSQL somente em destino descartável autorizado.
- Usar a fixture de cópia bloqueada para verificar o caminho rápido e um ensaio com volume representativo para observar o custo de gerar a página.

## Riscos e Pontos de Atenção

- A troca de versão no PC precisa manter os parâmetros do agendamento e evitar dois escritores ativos. A nova revisão deve preservar Vencedores e os demais arquivos usados.
- Um manifesto reparado pode demorar a aparecer na API até a próxima leitura. Confirmar a revisão efetivamente usada antes do aceite.
- A ausência ou rejeição da página pode ter mais de uma causa. Se o problema for formato ou tamanho dos dados reais, registrar a causa e validar a correção contra esse acervo.
- Se a busca filtrada continuar lenta depois de corrigida a abertura, registrar ocorrência e duração para tratar o custo específico da consulta.

## Perguntas em Aberto

- Qual revisão do coletor está rodando no outro PC e qual revisão está ativa no R2 e na API?
- A página municipal está ausente, inválida ou já disponível e ignorada no pedido que falhou?
- Qual acesso operacional estará disponível para a confirmação autenticada no Render e para a atualização no PC, se necessária?

## Critérios de Aceite

- O coletor corrige uma página ausente ou inválida mesmo sem novos contratos, sem reescrever os arquivos existentes nem resetar o progresso.
- A página pronta pertence à mesma revisão de dados dos resultados da consulta geral. A API informa nos logs a revisão usada e registra `initial_page` quando atende a abertura pelo manifesto.
- Em produção, a primeira página autenticada de Contratos municipais retorna HTTP 200 com os 30 registros corretos e `initial_page` no `Server-Timing`, sem a etapa `duckdb` nesse pedido.
- A próxima página e a pesquisa explícita mantêm os critérios escolhidos. As medições ficam registradas para explicar qualquer falha nesses caminhos.

## Instruções Para /implementar

- Rastrear primeiro as revisões e usar esta especificação para a implementação local aprovada.
- Validar com armazenamento simulado. Não executar ações operacionais em produção durante a implementação.
- Encaminhar commit e autorização de publicação pelo fluxo de finalização. Registrar o aceite de produção somente após a verificação autenticada.
