# Plano: barra única em Declarações e Habilitação

## Origem

- Task/arquivo de origem: pedido no chat em 28/12/2026, a partir de uma captura da aba Declarações com duas linhas de filtro. Proposta e plano preliminar aprovados no chat.
- Classificação: `frontend-only` (Licitações).

## Resumo

Cada aba passa a ter uma única barra, com edital, busca, filtros e adicionar. Ela substitui três barras de hoje: a linha do edital, a busca do acervo e a barra de "Documentos do editor", que só aparece quando há documentos feitos no editor.

```
Declarações   [ Edital ▾ ] [ Buscar declaração ] [ Filtros ▾ ]* [ + Adicionar ▾ ]
Habilitação   [ Edital ▾ ] [ Buscar documento ] [ Grupo ▾ ] [ Filtros ▾ ]* [ + Adicionar documento ]
              * só quando há documentos do editor
```

## Escopo

### Dentro do escopo

1. **Edital:** o mesmo seletor de hoje, na barra e sem rótulo visível. O nome acessível "Edital" continua.
2. **Busca única:** filtra a tabela do editor e a do acervo. O acervo responde na hora; a consulta ao servidor espera uma pausa na digitação.
3. **Adicionar em Declarações:** menu com "Redigir no editor" (a antiga "Nova declaração") e "Anexar arquivo" (a antiga "Anexar declaração"). Quem não pode anexar vê só um botão simples, "Redigir declaração".
4. **Adicionar em Habilitação:** botão simples "Adicionar documento", com a mesma permissão de hoje. A aba não tem botão para redigir: isso continua saindo das exigências do edital.
5. **Grupo (só Habilitação):** as mesmas opções de hoje. Vale para o acervo.
6. **Filtros:** painel com Tipo, Situação, De e Até, contador de filtros ativos e "Limpar". Vale só para os documentos do editor, e o painel diz isso.
7. **Acervo:** sai o cartão em volta da tabela. Os títulos "Documentos do editor" e "Acervo" só aparecem quando há as duas tabelas.
8. **Celular:** edital na primeira linha; os demais controles abaixo, quebrando a linha se faltar largura.

### Fora do escopo

- Aba Proposta de preços, que mantém o edital com rótulo e a barra própria.
- Telas de Modelos e Timbrados, e documentos na ficha da pessoa.
- Colunas, ações e ordem das tabelas; painel de exigências do edital.
- API, banco, `packages/ui` e `.env`.
- Busca sem acentos no editor (ver Riscos).

## Leitura de Contexto

- `DocumentsScreen.tsx` (`Library`) guarda `filters` e a página em `location.state.documentList` e consulta `['studio', account, mode, queryFilters]`. Também atende Modelos e Timbrados.
- `showLibrary` mostra a tabela do editor quando há linhas, a página é maior que zero **ou existe qualquer filtro**. Com a busca única, digitar faria surgir uma tabela vazia.
- Um erro da consulta `grid` entra em `failure` e troca a aba inteira pela mensagem de erro. Hoje a busca do acervo não depende dessa consulta.
- `DocumentContext.tsx` desenha a linha do edital nas três abas, o botão "Nova declaração" e o painel de exigências.
- `DocumentationFilesTab.tsx` desenha a busca, o Grupo e o botão de anexar. No app, essa barra só aparece dentro da tela de Documentos; na ficha da pessoa ela já não existe.
- `workspace.actions` já expõe `editFile` para a tela. O link `?aba=habilitacao&pessoa=…&anexar=1` abre o formulário ao montar.
- API (`documentStudio.ts`): `q` aceita até 150 caracteres e usa `ilike` só no título. Não diferencia maiúsculas, mas diferencia acentos.
- `editorDocumentIds` só traz documentos já emitidos. Não serve para saber se há rascunhos no editor.
- `FloatingPanel`, de `packages/ui`, não tem cores para o tema escuro. O `MoveMenu` de Licitações tem tema escuro, fecha com Esc e devolve o foco.

## Impacto por Área

### Frontend

Um componente novo e três ajustados, todos em `apps/tenders/web`.

### Backend

Nenhum. A tela usa os parâmetros que a API já aceita.

### Banco de Dados

Nenhum.

### Infra/Deploy

Nenhum ajuste. O push pode acionar o autodeploy da Render e depende de confirmação.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/components/documents/DocumentsToolbar.tsx` (novo)
- `apps/tenders/web/src/components/documents/DocumentsToolbar.test.ts` (novo)
- `apps/tenders/web/src/screens/DocumentsScreen.tsx`
- `apps/tenders/web/src/components/documents/DocumentContext.tsx`
- `apps/tenders/web/src/components/DocumentationFilesTab.tsx`
- `apps/tenders/web/src/components/DocumentationFilesTab.test.ts`
- `apps/tenders/web/src/utils/vault.ts` e `vault.test.ts`, se os cálculos compartilhados ficarem ali

## Estratégia de Implementação

1. **Cálculos compartilhados.** Tirar de `DocumentationFilesTab`, para funções puras, a lista de grupos e a regra de quem pode anexar e quando o botão fica desabilitado. A barra e a grade usam as mesmas funções, com o mesmo resultado de hoje, inclusive para o dependente que só anexa os próprios documentos.
2. **`DocumentationFilesTab`.** Receber `search` e `category` da tela em Declarações e Habilitação e deixar de desenhar a barra nelas. Acrescentar `create()` a `DocumentFilesActions`, chamando o `createDocument()` atual. A busca dos anexos da proposta continua dentro do componente.
3. **`DocumentsToolbar`.** Usar `Input`, `Select` e `Button` de `@ui`. O menu Adicionar e o painel Filtros seguem o padrão do `MoveMenu`: tema escuro, clique fora, Esc e foco de volta ao botão. O menu também anda com as setas do teclado. O campo de busca tem `maxLength` de 150.
4. **`DocumentContext`.** Nas duas abas, desenhar só o painel de exigências. A aba Proposta não muda.
5. **`Library`, estado.**
   - A busca única usa `filters.q`, que já é guardado e restaurado. `filesFilter` passa a guardar só o Grupo, que nunca vai para a API.
   - Enviar `q` sem espaços nas pontas e com `useDebouncedValue`; vazio não é enviado.
   - Trocar a busca ou um filtro volta à primeira página, como hoje.
6. **`Library`, tabela do editor.**
   - Consultar a existência de documentos com a mesma chave, só com aba e edital e sem os demais filtros. Sem filtros ativos, é a mesma consulta e não há pedido extra.
   - Nas duas abas, `showLibrary` passa a depender dessa existência ou de `page > 0`. Uma busca sem resultado mantém a tabela com "Nenhum documento encontrado".
   - Manter os resultados anteriores durante a busca só se a aba e o edital forem os mesmos, para nunca mostrar linhas de outro edital.
   - Nas duas abas, mostrar o erro dessa consulta no lugar da tabela do editor, sem esconder a barra e o acervo.
7. **Limpeza.** Remover o código e os estilos que ficarem sem uso.

## Segurança, Dados e Multi-Tenant

- Nenhuma mudança em rotas, permissões ou filtro por conta. As chaves das consultas continuam com a conta.
- A regra de quem pode anexar é só movida; a API continua sendo quem autoriza.
- Nenhum dado novo é guardado no navegador além do que `documentList` já guarda.

## Validações Necessárias

- `npm run typecheck`, `npm test` e `npm run build:tenders`.
- Teste visual com a skill `/run`, só no banco local.

## Testes Recomendados

### Automatizados

- `DocumentsToolbar`: Filtros só com documentos do editor; contador de ativos; menu para quem pode anexar e botão simples para quem não pode; Grupo só em Habilitação.
- `DocumentationFilesTab`: filtra pelos valores recebidos e não desenha a barra nas duas abas; a barra dos anexos da proposta continua. Mover para a barra os testes atuais de "Todos os grupos", "Adicionar documento", "Anexar declaração" e da posição da busca.
- Funções compartilhadas: grupos presentes, "A classificar", titular, dependente com e sem ficha própria e armazenamento indisponível.

### Visuais

- As duas abas com e sem documentos do editor, com e sem edital, em desktop, celular e tema escuro.
- Redigir, anexar pelo menu, anexar pela linha "Sem arquivo" e adicionar documento em Habilitação.
- Busca com resultado só no editor, só no acervo e em nenhum dos dois.
- Menu e painel pelo teclado: abrir, setas, Esc e foco.
- Abrir um documento e voltar: edital, busca, filtros, grupo e página mantidos.
- Entrada pelos links com `anexar=1`, `novo=1` e `foco`.
- Sem mudança em Proposta, Modelos, Timbrados e ficha da pessoa.

## Riscos e Pontos de Atenção

- **Busca diferente entre as tabelas:** no editor, "declaracao" não acha "Declaração"; no acervo, acha. O acervo também procura em tipo, grupo, titular e nome do arquivo. Com um campo só, a diferença fica mais visível. Corrigir exige mudar a API e fica para outra etapa.
- **Filtros que valem para uma tabela só:** Grupo filtra o acervo e Filtros, o editor. O texto do painel precisa deixar isso claro.
- **Editais com nome longo:** o seletor precisa cortar o texto sem empurrar a busca e os botões.
- **Diferença entre abas:** Proposta mantém o rótulo "Edital" acima do campo, então a barra muda um pouco de altura ao trocar de aba.
- **`Library` compartilhada:** Modelos e Timbrados usam o mesmo componente. As mudanças de existência, erro e barra valem só para Declarações e Habilitação.

## Perguntas em Aberto

Nenhuma.

## Critérios de Aceite

- Declarações e Habilitação têm uma só barra e um só campo de busca.
- Redigir e anexar continuam funcionando, inclusive ao clicar numa linha "Sem arquivo".
- Buscar nunca faz surgir uma tabela do editor que não existia sem a busca.
- Uma falha na consulta do editor não esconde a barra nem o acervo.
- O dependente vê e faz exatamente o que podia antes.
- Edital, busca, filtros, grupo e página são mantidos ao voltar para a tela.
- Proposta, Modelos, Timbrados e ficha da pessoa ficam iguais.

## Instruções Para /implementar

- Alterar somente `apps/tenders/web`. Não tocar em API, banco, `packages/ui` ou `.env`.
- Seguir a ordem da estratégia e não refatorar o que estiver fora dela.
- Fazer o teste visual nesta etapa, com dados fictícios no banco local. Registrar como pendência o que não puder ser conferido.
- Não fazer commit, push ou deploy.
