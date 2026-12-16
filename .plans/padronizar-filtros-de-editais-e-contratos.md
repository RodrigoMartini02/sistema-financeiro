# Plano: Padronizar os filtros e o menu lateral de Licitações

## Origem

- Task de origem `.plans/tasks/padronizar-filtros-de-editais-e-contratos.md`.
- Classificação fullstack. Plano apresentado e aprovado no chat.

## Resumo

Manter os filtros na lateral de Editais e Contratos, com mais largura e uma hierarquia comum. Usar o botão Buscar para aplicar os critérios juntos e escolher a consulta oficial quando houver um recorte compatível. Abrir e recolher o menu de navegação de Licitações pelo botão sanduíche.

## Escopo

### Dentro do escopo

- Lateral de filtros com 288 px no desktop e 304 px em telas largas. Reduzir a distância entre busca, lateral e lista. Localidade e Período ficam abertos e aparecem primeiro.
- Campo Localidade com seleção de uma UF inteira ou de municípios. Mostrar a UF no rótulo da cidade e usar os códigos de UF e IBGE já reconhecidos pelas APIs.
- Agrupar ano, publicação e encerramento ou vencimento em Período, com rótulos distintos. Preservar modalidade e situação em Editais e vigência, categoria, tipo de contrato e fornecedor em Contratos.
- Aceitar objeto, número, processo e controle na barra principal. Preservar buscas salvas, etiquetas, exclusões, links, histórico, ordenação, paginação e o recorte de fornecedor em listas contextuais.
- Remover o chip genérico de palavras-chave, o campo lateral de número quando a barra principal cobrir seus formatos e os atalhos de 7, 15 e 30 dias. Mostrar a inclusão de registros sem valor quando houver faixa de valor. Preservar Em Meus editais como filtro secundário porque permite cruzar o acompanhamento com filtros da busca geral.
- Mostrar o asterisco e a instrução de preenchimento apenas quando houver um critério necessário para a fonte oficial. O acervo aceita buscas sem esse recorte.
- Manter um botão sanduíche no início da barra superior, com área de acionamento de pelo menos 44 por 44 px e ícone maior. Sua ativação abre e recolhe o menu. O estado escolhido segue entre as páginas e o botão continua acessível no celular com o menu aberto.

### Fora do escopo

- Redesenho dos cartões, detalhes, área de acompanhamento e Finanças.
- Novas fontes, coleta histórica, catálogo de dados e publicação em produção.

## Leitura de Contexto

Editais e Contratos compartilham o formulário e a lateral, mas usam critérios distintos em algumas consultas oficiais. O caminho de publicação de Editais aceita UF, município ou órgão. Em Contratos, o CNPJ do órgão permite delimitar a consulta de publicação. A barra já reconhece referências numéricas em alguns formatos. O campo lateral ainda cobre números isolados e outras referências, inclusive processos pontuados.

## Impacto por Área

### Frontend

Ajustar as duas telas e seus componentes comuns. Separar os filtros em edição dos critérios já aplicados, preservando links com filtros, navegação e listas privadas. Usar o próprio botão Buscar para aplicar o conjunto. A interface identifica a origem dos resultados e distingue falha, resposta parcial e consulta concluída sem correspondência.

### Backend

Usar a interpretação da API como referência para reconhecer identificadores e encaminhar consultas oficiais com recortes compatíveis. Um controle completo pode seguir à consulta direta. Editais por objeto, número ou processo usam uma UF, um município ou um CNPJ de órgão e uma janela de publicação suportada. Contratos equivalentes usam um CNPJ de órgão e a janela suportada. Escolher o acervo se os critérios não permitirem uma consulta oficial delimitada. Preservar a diferença entre o ano do processo e o ano do contrato.

### Banco de Dados

Os campos existentes cobrem os filtros. A alteração dispensa migrations e seeds.

### Infra/Deploy

A implementação e os testes são locais. A publicação segue o fluxo de confirmação do projeto.

## Arquivos Provavelmente Afetados

- Telas `SearchScreen.tsx` e `ContractsScreen.tsx`, formulário `TenderSearchForm.tsx` e painéis `ResponsiveSearchFilters.tsx`, `SearchFiltersPanel.tsx` e `ContractFiltersPanel.tsx` em `apps/tenders/web/src`.
- Seleção geográfica, estado da busca e normalização dos termos em `apps/tenders/web/src/components/MunicipalityPicker.tsx` e `apps/tenders/web/src/utils/{searchFilters,contractFilters,searchKeywords}.ts`.
- Navegação em `apps/tenders/web/src/layout/{TendersShell,TendersSidebar,TendersTopBar}.tsx`.
- Leitura e encaminhamento de consultas em `apps/tenders/api/src/routes/{requestReaders,notices,contracts}.ts` e `apps/tenders/api/src/services/pncpLiveSearch.ts`.

## Estratégia de Implementação

1. Compactar as telas mantendo os filtros à vista e a lista com rolagem própria.
2. Compartilhar a seleção geográfica e manter a serialização dos filtros existentes.
3. Aplicar a busca e os filtros em uma única ação. Identificar o recorte exigido pelo tipo de consulta e manter uma opção de acervo quando a fonte oficial estiver indisponível ou parcial.
4. Tornar a abertura e o recolhimento do menu explícitos. Ajustar o empilhamento da gaveta no celular para manter o botão acessível.
5. Verificar o comportamento nos dois acervos e em diferentes larguras de tela.

## Segurança, Dados e Multi-Tenant

Preservar a resolução autenticada de conta e os filtros privados no acervo. A integração oficial recebe apenas os critérios públicos pertinentes à consulta. O fluxo não requer alterações de permissões ou credenciais.

## Validações Necessárias

Executar os scripts existentes de tipos, testes e build de Licitações. Usar respostas simuladas para o navegador e para a fonte oficial. Manter desativados testes que escrevem no PostgreSQL.

## Testes Recomendados

- Buscar por objeto, número de um dígito, número com ano, processo pontuado e controle completo.
- Consultar o edital `90030/2024` com Governador Celso Ramos/SC e o controle `82892373000189-1-000015/2024`. Validar contratos por órgão e período e o recorte de fornecedor.
- Conferir URL antiga, buscas salvas, filtros combinados, resposta parcial, erro da origem e busca ampla no acervo.
- Validar troca de páginas e navegação por mouse, toque e teclado. Passar o ponteiro sobre o menu e mover o foco mantêm o estado escolhido. A lateral não provoca rolagem horizontal.

## Riscos e Pontos de Atenção

Consultas oficiais podem ser parciais ou indisponíveis mesmo com um recorte válido. O acervo preserva as seleções na troca de origem. O filtro de município precisa continuar associado ao código correto para nomes iguais em UFs diferentes.

## Perguntas em Aberto

Nenhuma para iniciar a implementação.

## Critérios de Aceite

- Editais e Contratos exibem a mesma hierarquia de filtros em uma lateral mais espaçosa e compacta.
- É possível escolher uma UF inteira ou um município pelo mesmo campo.
- Buscar aplica o recorte. A indicação junto ao campo explica quando falta um critério para a fonte oficial. O acervo aceita a consulta ampla.
- O menu lateral só expande ou recolhe pelo botão sanduíche, com seu estado indicado e o controle disponível em desktop e celular.
- As buscas privadas, os links legados e as listas de contratos de um fornecedor preservam seu funcionamento.

## Instruções Para /implementar

Usar a task e este plano como escopo. Validar a implementação local conforme `AGENT.md` e `CLAUDE.md`.
