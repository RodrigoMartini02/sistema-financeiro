# Task: Padronizar os filtros e ajustar o menu lateral de Licitações

## Contexto

Editais e Contratos já compartilham a barra de busca e o painel lateral. Os dois painéis usam uma grade de UFs acima da busca por município. Os municípios escolhidos já exibem a UF, como Governador Celso Ramos/SC. A largura atual da lateral é de 256 px no desktop, e filtros de período, como publicação e ano, ficam em Mais filtros.

A busca por `90030/2024` em Editais encontrou o pregão quando combinada com Governador Celso Ramos/SC. Sem um recorte geográfico, a consulta ampla à fonte oficial retornou indisponibilidade naquele teste. A interface precisa orientar o usuário sobre os critérios que permitem uma consulta mais precisa.

O menu de navegação é compartilhado pelo módulo de Licitações. No desktop, o menu recolhido expande quando recebe foco ou quando o ponteiro passa sobre ele. A barra superior tem um controle para fixar o menu no desktop e um botão sanduíche para abrir a gaveta no celular.

## Problema

A grade de UFs ocupa espaço no início de uma lateral estreita. A distância entre a busca, a lateral e os resultados reduz o espaço útil. Critérios frequentes estão espalhados ou exigem abrir Mais filtros. A busca pode tentar a fonte oficial antes de o usuário saber qual recorte ajudaria.

O menu de navegação muda de largura durante o uso da tela. Essa mudança desloca a área de trabalho mesmo quando o usuário só passa o ponteiro pelo menu ou navega com o teclado. O botão precisa ficar fácil de localizar e acionar com o menu aberto ou recolhido.

## Objetivo

Dar a Editais e Contratos a mesma organização visual e o mesmo fluxo de busca. Manter os filtros principais visíveis na lateral, facilitar o recorte por estado ou município e orientar a consulta à fonte oficial conforme o tipo de busca.

Dar ao usuário controle sobre quando abrir ou recolher o menu lateral de Licitações.

## Escopo

### Dentro do escopo

- Ampliar a lateral no desktop e reduzir os espaços entre a busca, os grupos de filtros e os resultados. Preservar espaço para ler os cartões, com validação em desktop estreito e celular.
- Colocar Localidade e Período no início da lateral, com os campos visíveis. Usar a mesma ordem para os filtros comuns e preservar os critérios próprios, como modalidade e situação em Editais e vigência, tipo de contrato e fornecedor em Contratos.
- Substituir a grade de UFs por um campo de Localidade que aceite selecionar um estado inteiro pela sigla ou um município pelo nome. Mostrar o município com sua UF. A seleção de município deve bastar para pesquisar aquela cidade.
- Agrupar ano e publicação em Período, com rótulos distintos. Manter encerramento de propostas em Editais e vencimento em Contratos como recortes de data próprios.
- Usar a barra principal para objeto, número, processo e código de controle. Retirar o campo lateral de número quando a busca principal cobrir os formatos já atendidos nas duas telas. Preservar o filtro de ano para pesquisas sem identificador.
- Retirar o chip genérico de palavras-chave quando os termos já estiverem visíveis na barra. Mostrar a opção de incluir registros sem valor somente quando houver valor mínimo ou máximo. Avaliar a retirada dos atalhos de encerramento e do controle Em Meus editais à luz dos fluxos que cada um atende.
- Concentrar a busca no botão Buscar. Exibir um asterisco vermelho e uma instrução junto ao controle quando faltar um critério necessário para a consulta oficial. Considerar o ano informado no próprio número quando aplicável. Permitir consulta direta pelo controle completo e busca ampla pelo acervo.
- Disponibilizar o acervo quando o recorte ainda estiver amplo para a fonte oficial ou quando ela estiver indisponível. Preservar os filtros selecionados na troca de fonte. Diferenciar indisponibilidade, consulta parcial e consulta concluída sem resultados.
- Preservar rotas e links existentes, etiquetas, buscas salvas, acompanhamento, contratos monitorados, seleção de esfera, ordenação, paginação e abertura pelo cartão. Preservar o recorte de fornecedor nos contratos de um concorrente.
- Abrir ou recolher o menu lateral de navegação pelo acionamento do botão sanduíche. Remover a expansão e o recolhimento automáticos por passagem do ponteiro ou mudança de foco. Manter a posição escolhida ao navegar entre páginas de Licitações.
- Reposicionar o botão sanduíche junto à borda esquerda da barra superior e redimensionar o ícone e sua área de toque. Deixar o botão visível e acionável com o menu em ambos os estados, no desktop e no celular.

### Fora do escopo inicial

- Reformulação da tela Meus editais, dos detalhes e dos cartões de Editais e Contratos.
- Coleta histórica, novas fontes, mudanças de cobertura do acervo e publicação em produção.

## Impacto Previsto

### Frontend

- Padronização dos painéis, da hierarquia visual e dos estados de consulta nas duas telas.
- Campo comum de Localidade, concentração dos identificadores na busca principal e indicação de obrigatoriedade conforme a consulta.
- Controle explícito do menu de navegação compartilhado por Licitações, com tamanho e posicionamento adequados ao desktop e ao celular.

### Backend

- Avaliar o reconhecimento dos identificadores e as combinações de filtros que atendem cada consulta à fonte oficial. A consulta por publicação de Editais aceita recortes que diferem dos aceitos pela consulta de Contratos.
- Preservar a interpretação das URLs e dos parâmetros usados por clientes existentes, incluindo buscas salvas e consultas ao acervo.

### Banco de Dados

- Os campos já usados pelas duas buscas cobrem o escopo inicialmente identificado.

### Infra/Deploy

- A publicação segue o fluxo de aprovação do projeto no Render.

## Segurança e Dados

- Preservar o vínculo de conta validado no backend para buscas salvas, acompanhamentos e favoritos. Encaminhar à fonte oficial somente os critérios públicos pertinentes à consulta.
- Manter links e filtros privados sujeitos às permissões e ao escopo já aplicados. Qualquer operação de escrita no banco ou alteração de schema exige autorização explícita. A configuração de ambiente fica fora da task.

## Arquivos Provavelmente Afetados

- Telas e layout em `apps/tenders/web/src/screens/SearchScreen.tsx`, `apps/tenders/web/src/screens/ContractsScreen.tsx` e `apps/tenders/web/src/components/ResponsiveSearchFilters.tsx`.
- Menu de navegação e botão em `apps/tenders/web/src/layout/TendersShell.tsx`, `apps/tenders/web/src/layout/TendersSidebar.tsx` e `apps/tenders/web/src/layout/TendersTopBar.tsx`.
- Controles em `apps/tenders/web/src/components/SearchFiltersPanel.tsx`, `apps/tenders/web/src/components/ContractFiltersPanel.tsx`, `apps/tenders/web/src/components/MunicipalityPicker.tsx` e `apps/tenders/web/src/components/TenderSearchForm.tsx`.
- Estado e compatibilidade de URLs em `apps/tenders/web/src/utils/searchFilters.ts` e `apps/tenders/web/src/utils/contractFilters.ts`.
- Consulta oficial e interpretação de identificadores em `apps/tenders/api/src/services/pncpLiveSearch.ts` e `apps/tenders/api/src/routes/requestReaders.ts`.

## Critérios de Aceite

- Editais e Contratos têm lateral mais larga e a mesma hierarquia visual no desktop. Localidade e Período ficam visíveis sem abrir Mais filtros. A lista mantém largura utilizável no desktop estreito e a interface não exige rolagem horizontal no celular.
- O botão sanduíche abre e recolhe o menu lateral. Passar o ponteiro, mudar o foco ou navegar entre as páginas não expande nem recolhe o menu automaticamente.
- O botão sanduíche fica no início da barra superior, é fácil de acionar com mouse, toque e teclado, e indica se o menu está aberto ou recolhido em desktop e celular.
- O mesmo campo permite pesquisar Santa Catarina inteira por `SC` ou escolher apenas Governador Celso Ramos/SC.
- Ano e publicação têm rótulos inequívocos. É possível aplicar encerramento em Editais ou vencimento em Contratos sem perder o recorte de publicação.
- O usuário pesquisa `90030/2024` com Governador Celso Ramos/SC diretamente pela barra principal. O controle `82892373000189-1-000015/2024` permite consultar o edital de forma direta. Ambas as telas preservam a consulta pelos identificadores antes atendidos pelo campo lateral, inclusive número isolado e processo.
- Ao faltar um critério da fonte oficial, o usuário vê o asterisco e uma mensagem que identifica o campo ou grupo a preencher. A busca no acervo pode ser feita sem UF, município ou período obrigatórios.
- Uma falha da fonte oficial preserva os filtros para consultar o acervo. O fluxo distingue essa falha de um resultado vazio e de uma consulta parcial.
- Links antigos, etiquetas, buscas salvas, acompanhamentos e a lista vinculada a um fornecedor continuam funcionando.

## Perguntas Para o Planejamento

- Quais combinações de identificador, localidade, órgão e período atendem a fonte oficial em cada tela? Considerar ano inferido, localização por município e referências de processos de um ano anterior ao contrato.
- Como indicar quando a Localidade pode ser preenchida por uma UF, um município ou pelo órgão? Verificar se a instrução fica clara sem depender somente da cor do asterisco.
- Quais formatos de número, processo ou controle ainda dependem do campo lateral em cada tela? Como preservar as URLs existentes e a combinação com etiquetas?
- O controle Em Meus editais é usado para cruzar acompanhamentos com filtros da busca geral? Os atalhos de encerramento justificam o espaço ou basta o intervalo de datas?
- Qual alinhamento e dimensão deixam o botão sanduíche acessível com o menu aberto e recolhido, inclusive em telas estreitas?

## Instruções Para /planejar

- Usar esta task como entrada e ler `AGENT.md` e `CLAUDE.md`.
- Inspecionar os arquivos citados e comparar as capacidades das duas consultas oficiais antes de definir as combinações obrigatórias.
- Gerar o plano em `.plans/` após aprovação. Manter o planejamento na etapa documental e seguir o fluxo local da `main`.
