# Plano de reorganização dos filtros de Editais e Contratos

## Origem

- Ajustes definidos nos esboços de Editais e Contratos e aprovação do plano no chat.
- Classificação `frontend-only`.
- Contexto da versão anterior em [Padronizar os filtros e o menu lateral de Licitações](padronizar-filtros-de-editais-e-contratos.md).

## Resumo

Organizar os filtros por frequência de uso, restaurar a grade clicável de UFs e recolher os grupos com listas de opções. Dar 320 px ao painel de filtros no desktop e igualar em 12 px os espaços entre navegação lateral, filtros e resultados.

## Escopo

### Editais

1. Localidade, com grade de UFs e busca de município logo abaixo.
2. CNPJ do órgão.
3. Período com Ano da compra, Publicação e Encerramento, nessa ordem.
4. Valor estimado, logo abaixo de Encerramento.
5. Modalidade e Situação, em grupos recolhíveis. Manter a condição atual de exibição de Situação na busca geral.

### Contratos

1. CNPJ do órgão.
2. CNPJ do fornecedor, logo abaixo do CNPJ do órgão.
3. Localidade, com grade de UFs e busca de município logo abaixo.
4. Período com Ano do contrato, Publicação e Vencimento, nessa ordem.
5. Valor global, logo abaixo de Vencimento.
6. Vigência.
7. Categoria, em grupo recolhível.

### Comportamento compartilhado

- Reutilizar a grade de UFs. Permitir selecionar e desmarcar vários estados, com destaque visual e estado anunciado por leitores de tela.
- Usar um campo exclusivo de município abaixo da grade. Sugerir somente as cidades das UFs selecionadas quando houver recorte e permitir busca nacional quando a grade estiver sem seleção. Exibir a UF ao lado do nome da cidade.
- Usar o mesmo padrão para Modalidade, Situação e Categoria. Os grupos começam recolhidos, aceitam seleção múltipla e mostram no título a contagem de opções selecionadas. Abrir ou fechar o grupo mantém as escolhas.
- Remover a seção Mais filtros, o controle Em Meus editais em Editais e os controles Tipo de contrato e Monitorados em Contratos. Retirar as ramificações usadas exclusivamente por esses controles.
- Preservar a leitura de parâmetros que ainda atendem links, buscas salvas e fluxos de acompanhamento ou favoritos. Um critério legado aplicado por link deve continuar indicado e removível na tela.
- Aplicar 12 px da navegação lateral até o painel e 12 px do painel até a lista de resultados. Usar largura de 320 px no painel de desktop e manter o acesso pela gaveta em telas estreitas.

### Limites do escopo

O trabalho abrange os painéis de busca de Editais e Contratos. O comportamento da navegação lateral, as outras telas, os cartões de resultado e os filtros dos formulários de buscas salvas seguem seus fluxos atuais.

## Leitura de contexto

Os dois painéis usam um contêiner comum para o bloco Mais filtros e compartilham Localidade e Período. O seletor de município também atende os formulários de buscas salvas. A grade de estados e as listas de caixas de seleção já existem no módulo. O vão junto à navegação vem do espaçamento do conteúdo no layout, enquanto o vão até os resultados é definido por cada tela.

## Impacto por área

- Frontend de Licitações. Reordenar os filtros, restaurar a seleção visual de UF e ajustar os espaços somente nas rotas de Editais e Contratos.
- API e banco. Usar os parâmetros, domínios, regras de consulta e dados existentes.
- Produção. A publicação segue a confirmação separada na etapa de finalização.

## Arquivos provavelmente afetados

- `apps/tenders/web/src/components/SearchFiltersPanel.tsx` e `apps/tenders/web/src/components/ContractFiltersPanel.tsx`.
- `apps/tenders/web/src/components/FilterPanel.tsx`, `apps/tenders/web/src/components/ChoicePickers.tsx`, `apps/tenders/web/src/components/MunicipalityPicker.tsx` e `apps/tenders/web/src/components/ResponsiveSearchFilters.tsx`.
- `apps/tenders/web/src/screens/SearchScreen.tsx`, `apps/tenders/web/src/screens/ContractsScreen.tsx` e `apps/tenders/web/src/layout/TendersShell.tsx`.
- `apps/tenders/web/src/screens/searchForms.test.ts` para atualizar as verificações de ordem dos filtros e remoção do bloco Mais filtros.

## Estratégia de implementação

1. Reaproveitar `StatePicker` e a busca de município em Localidade. Passar as UFs selecionadas à busca quando usada nos painéis. Manter o recorte geográfico atual dos registros enviados à consulta e a seleção de município independente da seleção de UF.
2. Reaproveitar `CheckList` nos três grupos recolhíveis. Manter a seleção aplicada e o aviso de campos exigidos para a fonte oficial.
3. Reordenar os controles existentes, remover o código exclusivo de Mais filtros e distinguir esse ajuste dos fluxos que ainda usam os parâmetros de favoritos, acompanhamento ou tipo de contrato.
4. Ajustar o espaçamento no layout e nas duas telas, com 320 px no componente compartilhado de filtros em desktop.
5. Atualizar as expectativas dos testes existentes e conferir visualmente os dois painéis com resultados e filtros aplicados.

## Segurança, dados e acesso

As buscas continuam sob o mesmo vínculo de conta e as mesmas regras de acesso. Usar dados fictícios para a conferência visual e as respostas simuladas nas verificações de filtros.

## Validações e testes recomendados

- Executar `npm run typecheck --workspace @fingerence/tenders-web`, `npm test --workspace @fingerence/tenders-web` e `npm run build:tenders`.
- Conferir em desktop largo e estreito, com a navegação lateral aberta e recolhida, e em largura de celular. Medir 12 px nos dois vãos em desktop, conferir o painel de 320 px, a leitura dos cartões e a rolagem na gaveta.
- Testar múltiplas UFs, busca por município com ou sem UF, remoção de seleções e nomes de municípios repetidos em estados diferentes.
- Conferir seleção, contagem e persistência ao recolher e reabrir os grupos. Verificar que a seleção funciona com teclado e toque.
- Combinar Localidade, período, valores e modalidade ou categoria. Em Contratos, incluir um teste com CNPJ do órgão e do fornecedor. Verificar aplicação pelo botão Buscar, chips, limpeza, links antigos e buscas salvas.

## Riscos e pontos de atenção

- A largura de 320 px pode reduzir o espaço para os cartões no desktop mais estreito com a navegação aberta. Conferir o ponto em que a gaveta dá lugar ao painel.
- As sugestões de municípios devem usar os códigos IBGE existentes e respeitar as UFs selecionadas. As mudanças visuais não devem descartar localidades gravadas nem alterar a interpretação de buscas antigas.

## Perguntas em aberto

Nenhuma para iniciar a implementação.

## Critérios de aceite

- A ordem dos campos nas duas telas corresponde às sequências deste plano.
- A grade de UFs está acima do campo de município. As sugestões respeitam as UFs marcadas.
- Modalidade, Situação e Categoria usam o mesmo padrão recolhível e mostram a contagem das seleções.
- A seção Mais filtros e seus três controles saem dos painéis. Buscas salvas e links que alimentam os filtros continuam utilizáveis.
- Em desktop, os dois vãos medem 12 px e o painel mede 320 px. A gaveta de filtros funciona no celular sem gerar rolagem horizontal na tela.

## Instruções para implementação

Aplicar o plano na etapa `/implementar` conforme `AGENT.md` e `CLAUDE.md`. Usar a etapa `/finalizar` para revisar e preparar o commit local. Aguardar aprovação específica antes da publicação.
