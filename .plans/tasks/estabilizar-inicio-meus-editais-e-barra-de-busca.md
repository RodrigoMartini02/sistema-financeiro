# Task: Estabilizar Início e Meus editais e ajustar a barra de busca

## Contexto

Em 10/12/2026, os logs de produção registraram seis falhas em consultas do Início por espera de conexão com o PostgreSQL. A aplicação mantém até dez conexões e encerra a espera após dois segundos. Os registros confirmam a falha na fila. As operações que estavam ocupando as conexões nesses momentos ainda precisam ser identificadas.

Meus editais faz cinco buscas paralelas na abertura padrão, cada uma com uma consulta de itens e outra de contagem. O quadro espera todas as etapas e uma falha isolada pode substituir o quadro inteiro por uma mensagem de erro. Esse comportamento foi confirmado no código. A requisição que gerou o carregamento prolongado relatado pelo usuário ainda precisa ser correlacionada com os logs.

Editais e Contratos compartilham o formulário de busca por etiquetas. O botão «Salvar etiquetas» fica dentro da seção expansível «Palavras salvas». As duas telas exibem o seletor «Ordenar» no cabeçalho dos resultados.

## Problema

Início pode falhar mesmo com a API disponível. Meus editais faz várias consultas para abrir o quadro e pode ficar em carregamento durante as retentativas. Na busca, o acesso às palavras salvas depende de uma seta e os controles de salvar etiquetas e ordenar ficam afastados de «Buscar».

## Objetivo

Carregar Início e Meus editais com menor espera e manter os dados úteis na tela quando houver falha parcial. Concentrar busca, gravação de etiquetas e ordenação na mesma barra em Editais e Contratos.

## Escopo

### Dentro do escopo

- Início. Medir a espera por conexão e o tempo das consultas. Identificar as operações que pressionam o pool e reduzir a pressão no carregamento do painel. Manter acessíveis os blocos carregados em caso de falha parcial.
- Meus editais. Consolidar a abertura padrão numa leitura que parte dos acompanhamentos da conta. Preservar etapas, contagens, favoritos exibidos em Interesse, recorte por esfera, atalho de prazos, abertura do detalhe e movimentação entre etapas. Rever retentativas e o tratamento de falhas para limitar a espera visível.
- Editais e Contratos. Retirar a seta de «Palavras salvas» e deixar as etiquetas salvas visíveis. Posicionar «Salvar etiquetas» na mesma linha, logo após o campo de busca. Mover a ordenação para um botão com ícone ao lado de «Buscar» e retirar o seletor de cima dos resultados. Manter as opções atuais de cada tela e adaptar a disposição a larguras menores.
- Validar a abertura autenticada de Início e Meus editais com dados representativos. Após publicação autorizada, conferir o comportamento em produção.

### Fora do escopo inicial

- [Anexos oficiais de CE, PR e RJ](../licitacoes-anexos-oficiais-ce-pr-rj.md). O reprocessamento dos registros antigos e a identificação de arquivos oficiais de contratos e aditivos de PR e RJ seguem vinculados à entrega de anexos.

## Impacto Previsto

### Frontend

Carregamento, retentativas e exibição de falhas em Início e Meus editais. Disposição dos controles de pesquisa, etiquetas e ordenação em Editais e Contratos.

### Backend

Leitura dos acompanhamentos da conta em lote e revisão das operações do Início com base nas medições de espera e execução.

### Banco de Dados

Revisão das consultas e dos índices atuais. Avaliar alterações de índice ou esquema durante o planejamento, conforme os planos de consulta em volume representativo.

### Infra/Deploy

Conferir medições e logs da API no Render. A publicação é uma etapa posterior e exige confirmação explícita.

## Segurança e Dados

- Manter a validação de acesso no backend e o isolamento dos acompanhamentos por conta e dos favoritos e etiquetas por usuário e conta.
- Registrar durações e volume da fila sem expor credenciais, parâmetros sensíveis ou dados de outras contas.
- Preservar o `.env` e os segredos. Solicitar confirmação explícita antes de executar migrações.

## Arquivos Provavelmente Afetados

- Início. `apps/tenders/web/src/screens/DashboardScreen.tsx`, `apps/tenders/api/src/routes/overview.ts`, `apps/tenders/api/src/services/dashboard.ts`, `apps/tenders/api/src/services/dashboardMarket.ts` e `apps/tenders/api/src/db/pool.ts`.
- Meus editais. `apps/tenders/web/src/screens/TrackingScreen.tsx`, `apps/tenders/web/src/utils/trackingBoard.ts`, `apps/tenders/api/src/routes/notices.ts` e `apps/tenders/api/src/services/noticeSearch.ts`.
- Barra de busca. `apps/tenders/web/src/components/TenderSearchForm.tsx`, `apps/tenders/web/src/screens/SearchScreen.tsx` e `apps/tenders/web/src/screens/ContractsScreen.tsx`.

## Critérios de Aceite

- A medição autenticada do Início em condições representativas distingue espera por conexão de execução das consultas e registra a comparação antes e depois do ajuste. Em teste com falha parcial, os blocos carregados continuam disponíveis e o bloco afetado permite nova tentativa.
- A abertura padrão de Meus editais carrega o quadro em uma requisição de dados, com as mesmas etapas e contagens para a mesma conta e esfera. Testar também uma conta vazia, favoritos em Interesse, prazos dos próximos sete dias e movimentação entre etapas.
- Uma falha de leitura em Meus editais encerra o estado de carregamento dentro do limite definido no plano e oferece nova tentativa. Dados já exibidos continuam disponíveis durante uma falha de atualização.
- Em Editais e Contratos, as etiquetas salvas são acessíveis sem o expansor. «Salvar etiquetas» aparece ao lado do campo e mantém o comportamento de gravação. O ícone de ordenação fica ao lado de «Buscar», abre por clique e teclado, e aplica as opções atuais. O cabeçalho dos resultados fica sem o seletor antigo.

## Perguntas Para o Planejamento

- Quais operações mantêm as conexões ocupadas nos picos e quanto do tempo é espera pelo pool ou execução no PostgreSQL?
- Qual limite de espera e quais medições de primeira abertura e reabertura devem orientar a validação?
- Que consultas e índices existentes atendem à leitura por conta e esfera preservando as contagens e a regra dos favoritos em Interesse?

## Instruções Para /planejar

- Usar esta task como especificação de entrada.
- Ler `AGENT.md` e `CLAUDE.md` e inspecionar os arquivos citados antes de propor alterações.
- Gerar o plano em `.plans/` após aprovação.
- Manter a etapa de planejamento dedicada ao diagnóstico e às decisões técnicas. Seguir o fluxo local de implementação e a confirmação de publicação no Render.
