# Plano de Início informativo em Licitações

## Origem

Pedido de análise do código do FinGerence para deixar o Início de Licitações como um painel informativo. Classificação `frontend-only`.

## Resumo

Exibir os indicadores atuais como conteúdo de leitura. O painel reúne prazos, novidades das buscas salvas, vencimentos de contratos de concorrentes, publicações, editais abertos e funil de acompanhamento.

## Escopo

A alteração se limita ao conteúdo da página Início. O menu e o seletor de esfera fazem parte do cabeçalho do módulo. A documentação do licitante e o protótipo HTML são demandas próprias.

## Leitura de contexto

- `TendersApp.tsx` registra `DashboardScreen` como a página inicial de Licitações.
- `DashboardScreen.tsx` consulta atividade, indicadores e resumo de concorrentes. A tela também aceita a resposta consolidada da API e preserva dados disponíveis quando uma atualização falha.
- `CountBars.tsx` já oferece uma apresentação estática para itens sem destino de navegação.
- `TendersShell.tsx` fornece a esfera ativa usada pelas consultas e renderiza a navegação do módulo.

## Arquivos provavelmente afetados

- `apps/tenders/web/src/screens/DashboardScreen.tsx`
- `apps/tenders/web/src/components/DashboardPublications.tsx`
- `apps/tenders/web/src/components/DashboardBarCards.tsx`
- `apps/tenders/web/src/components/DashboardCard.tsx`, para limpar o espaço de ação e os estilos de link caso fiquem sem consumidores.

## Estratégia de implementação

1. Transformar os cinco cartões de resumo em blocos de texto com título e valor. Remover destinos, ícones de navegação e estilos de clique. Reaproveitar a apresentação estática de `CountBars` em Publicações por modalidade e remover os parâmetros de busca que ficarem sem uso.
2. Fixar o gráfico de Publicações nos últimos 30 dias até ontem, período que a tela já seleciona por padrão. Deixar o período no subtítulo e conservar a legenda e a tabela acessível do gráfico. Retirar o link Ver editais do estado vazio do funil.
3. Apresentar erros de carga e de atualização como avisos no bloco afetado. Usar `LoadError` sem handler nos erros iniciais e uma mensagem acessível nos avisos com dados em cache. Reutilizar as consultas e as tentativas automáticas existentes. Exibir zero quando o resultado for zero e o marcador de indisponibilidade quando o dado estiver ausente.
4. Remover do código do Início os imports, estados e propriedades que perderem uso. Conferir referências antes de simplificar as propriedades de componentes.

## Impacto por área

- Frontend. Apresentação dos indicadores, período do gráfico e tratamento visual dos estados de carga.
- API, banco e infraestrutura. A tela reutiliza o contrato de leitura atual e a configuração existente.

## Segurança, dados e isolamento por conta

Usar as consultas autenticadas atuais e o filtro de esfera do módulo. A alteração opera sobre os dados já entregues à sessão.

## Validações e testes

- Executar `npm run test --workspace @fingerence/tenders-web`, `npm run typecheck` e `npm run build:tenders`.
- Conferir em desktop e celular os cinco cartões, o gráfico, o funil, as modalidades e a data da última atualização.
- Usar Tab para conferir que os cartões, os rótulos das modalidades e os avisos do painel são elementos de leitura. Conferir a navegação pelo menu e a atualização dos números ao trocar a esfera.
- Exercitar painel preenchido, funil vazio, contagens zeradas, carregamento inicial e falha parcial. Conferir que os blocos disponíveis permanecem visíveis e que a falha de atualização aparece junto aos dados preservados.

## Riscos e pontos de atenção

Os atalhos do painel e a alternância para 12 meses saem desta tela. Com a retirada da nova tentativa manual, a recuperação imediata passa a depender das tentativas automáticas já configuradas. Se a falha persistir, o painel precisa deixar a indisponibilidade explícita.

## Perguntas em aberto

Nenhuma para o escopo aprovado.

## Critérios de aceite

- O conteúdo do painel é de leitura, com cartões, barras, gráfico e avisos sem ações de navegação, alternância de período ou nova tentativa.
- O gráfico informa o recorte dos últimos 30 dias e mantém a leitura acessível.
- Falhas parciais preservam os dados disponíveis e ficam visíveis junto ao bloco correspondente.
- O menu e o seletor global de esfera continuam acessíveis pelo teclado.

## Instruções para /implementar

Aplicar a alteração no frontend de Licitações e conferir os critérios de aceite e os comandos de validação descritos neste plano.
