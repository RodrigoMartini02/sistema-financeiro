# Plano para adicionar palavras-chave com Enter e reconhecer flexões nas buscas

## Origem

- Escopo acordado na conversa sobre a busca de Editais e Contratos, a partir do Pregão Eletrônico 42/2026 de Capivari de Baixo/SC.
- Classificação fullstack. A opção 1, que aprova o escopo e o salvamento do plano, foi confirmada em 10/12/2026.
- A mudança sucede o plano de busca unificada publicado no commit `484569ff`. [Plano anterior](./padronizar-busca-por-palavras-chave-em-editais-e-contratos.md)

## Resumo

Usar o campo principal de Editais e Contratos para montar uma lista visível de palavras ou frases. **Enter** adiciona o que foi digitado à lista. **Buscar** confirma a consulta e grava a preferência compartilhada. Comparar termos sem distinguir acentos ou maiúsculas e reconhecer flexões como `tributário` e `tributária` nos dois acervos.

## Escopo

### Dentro do escopo

- Exibir os termos como etiquetas removíveis no campo principal. Aceitar palavras, frases e listas coladas com vírgulas. Manter as aspas para uma frase que contenha vírgula literal.
- Adicionar termos por Enter. Incluir o texto ainda digitado quando a pessoa aciona **Buscar**. Gravar somente a lista confirmada.
- Reaproveitar a preferência por usuário e conta. Aplicar a regra de pelo menos um termo da lista e manter os filtros da página.
- Aprimorar o reconhecimento de flexões na consulta textual interativa de Editais e Contratos. Usar o processo de Capivari de Baixo como teste de regressão.
- Preservar consultas pontuais com exclusões, atalhos por CNPJ, links de buscas salvas e consultas da ficha de fornecedores.

### Fora do escopo

- Finanças, fontes de coleta, importação, downloads, alertas e notificações.
- Busca por sinônimos, correção ortográfica, busca semântica e mudanças nos padrões de vigência ou ordenação.

## Leitura de Contexto

- `AGENT.md` e `CLAUDE.md` orientam a autorização, o isolamento por conta e as validações do projeto.
- O formulário compartilhado hoje usa Enter para enviar o texto. O componente `TagInput` de Licitações já apresenta etiquetas e permite adicioná-las com o teclado. Ele já atende filtros e diálogos de buscas salvas. O formulário principal deve reutilizar esse componente preservando o comportamento dos outros usos.
- O Pregão Eletrônico 42/2026, processo 109/2026, está no acervo de Editais com o identificador `22048` e o controle PNCP `95780441000160-1-000096/2026`. O cadastro pertence a Capivari de Baixo/SC (`4203956`) e o prazo de propostas terminou em 09/12/2026 às 08h. A leitura em produção confirmou que `tributario` e `tributário` produzem o radical `tributari` e deixam esse registro de fora. `tributaria`, `tributária` e `gestão tributária` encontram o registro com o filtro de município. [Edital no FinGerence](https://fin-gerence.com.br/licitacoes/app/editais/22048)
- Editais consulta o vetor de texto já indexado no PostgreSQL. Contratos gera as sequências de busca no PostgreSQL e consulta os registros indexados no DuckDB. Os dois caminhos reaproveitam o dicionário do PostgreSQL e o tratamento já existente de singular e plural.

## Impacto por Área

### Frontend

- Adaptar `TenderSearchForm` para exibir as etiquetas e o texto em edição dentro do mesmo controle de busca. Usar a aparência de `TagInput`, o botão **Buscar** atual e uma instrução curta no próprio campo. Quebrar as etiquetas em linhas em telas estreitas e manter o campo acessível por teclado e leitor de tela.
- Ao pressionar Enter no campo, transformar a palavra ou frase pendente em etiqueta e manter o foco para digitar a próxima. Desconsiderar Enter enquanto o teclado estiver compondo um caractere e quando o campo estiver vazio. Tab seguido de Enter no botão **Buscar** confirma a consulta.
- O **×** remove uma etiqueta da lista em edição. Digitar, adicionar e remover não disparam consulta nem gravação. A submissão inclui o texto pendente de forma síncrona, inclusive quando a pessoa clica em **Buscar** enquanto ainda está no campo. Uma entrada inválida preserva tanto o texto como as etiquetas e recebe uma mensagem no formulário.
- Comparar espaços normalizados, maiúsculas e acentos para identificar duplicatas. Manter a primeira grafia válida na etiqueta e manter frases inteiras. A lista já salva aparece nas duas páginas. Alterações em curso ficam locais até **Buscar**, inclusive remover todas as etiquetas. Confirmar a lista vazia limpa as palavras-chave da conta atual e preserva os filtros da página.
- Preservar o acesso direto pelo CNPJ válido no mesmo campo. Tratar exclusões digitadas como consulta pontual, combinadas com as etiquetas presentes, preservando as consultas legadas com `q` e `modo`. Na ficha do concorrente, consultar o fornecedor fixado e tratar a lista de termos como pontual.
- Ao trocar de rota, voltar no navegador ou mudar de conta, respeitar os critérios aplicados àquela navegação. Respostas atrasadas da primeira página não devem substituir texto ou etiquetas que a pessoa já começou a editar.

### Backend

- Reaproveitar a operação existente de substituir a preferência. Validar quantidade e tamanho pelos limites atuais, eliminar duplicatas de caixa e acento e manter a primeira grafia. Ler listas antigas com o mesmo critério de equivalência. Persistir a forma consolidada quando o usuário confirmar **Buscar**.
- Definir uma regra comum de variantes para os termos positivos das consultas interativas. Começar pela família `tributário`, `tributária`, `tributários` e `tributárias`, com flexões adicionais somente quando sua equivalência estiver coberta por testes. Manter o termo original, limitar as alternativas por termo e preservar a sequência de palavras nas frases.
- Tratar cada grupo de variantes como alternativas de uma única palavra-chave. Preservar **OU** entre as etiquetas e a semântica de **E** nas consultas explícitas que a usam. Manter os critérios das consultas salvas e das exclusões. Aplicar a mesma preparação dos termos aos resultados e aos trechos destacados dos dois acervos.
- Reaproveitar as funções de texto existentes na composição do `tsquery` de Editais e na preparação em lote das frases de Contratos. Usar entradas parametrizadas e manter a preferência, os resultados e o total associados à conta e à mesma versão da lista.

### Banco de Dados

- Usar a tabela `licitacoes.edital_preferencia`, sua chave por conta e usuário e os índices de busca atuais. A expansão acontece na consulta. A proposta dispensa migration, reconstrução do índice e recarga do acervo de Contratos.
- Confirmar o ambiente antes de qualquer teste de integração. Validações que exigirem gravar dados, inclusive fixtures em PostgreSQL, dependem de autorização específica para o ambiente escolhido.

### Infra/Deploy

- Medir primeira página e contagem separadamente em Editais e Contratos. Comparar a versão atual e a proposta com filtros, frases e listas de termos num volume representativo, registrando as limitações da amostra.
- Encaminhar API e frontend pelo fluxo de `/finalizar`. A publicação no Render depende de aprovação explícita.

## Arquivos Provavelmente Afetados

- Campo compartilhado, etiquetas e entrada textual em `apps/tenders/web/src/components/TenderSearchForm.tsx`, `apps/tenders/web/src/components/TagInput.tsx` e `apps/tenders/web/src/utils/searchKeywords.ts`. Referências de estilo e normalização em `apps/tenders/web/src/controls.css` e `packages/ui/src/utils/text.ts`.
- Pontos de integração em `apps/tenders/web/src/screens/SearchScreen.tsx`, `apps/tenders/web/src/screens/ContractsScreen.tsx` e `apps/tenders/web/src/hooks/useSearchListPage.ts`.
- Preferência, leitura da consulta e preparação dos termos em `apps/tenders/api/src/services/noticeInterests.ts`, `apps/tenders/api/src/services/searchText.ts`, `apps/tenders/api/src/services/noticeSearch.ts`, `apps/tenders/api/src/services/contractSearch.ts` e `apps/tenders/api/src/contractStore/textSearch.ts`. Revisar as rotas `apps/tenders/api/src/routes/notices.ts` e `apps/tenders/api/src/routes/contracts.ts` para limitar a expansão às consultas interativas.
- Cobertura existente em `apps/tenders/web/src/utils/searchKeywords.test.ts`, `apps/tenders/web/src/screens/searchForms.test.ts`, `apps/tenders/api/src/contractStore/textSearch.db.test.ts` e `apps/tenders/api/src/routes/routes.db.test.ts`.

## Estratégia de Implementação

1. Integrar a edição de etiquetas ao campo principal compartilhado. Separar a lista em edição da lista confirmada, com tratamento explícito do texto pendente na submissão. Reaproveitar a normalização de texto da interface.
2. Alinhar a validação e a remoção de duplicatas na API de preferências. Incluir listas já gravadas com variantes de caixa ou acento e preservar a identidade por conta e usuário.
3. Implementar a expansão controlada nas buscas textuais interativas. Agrupar as formas alternativas cedo e passar os grupos aos leitores existentes. Validar que a expansão não faz consultas adicionais por etiqueta nem amplia por engano registros de alertas e buscas salvas.
4. Conferir filtros, CNPJ, exclusões, telefone celular, navegação e mudança de conta. Verificar uma única operação de gravação em cada **Buscar** confirmado e a consistência da paginação com a contagem.
5. Executar as validações funcionais e medir a primeira carga antes de preparar a finalização.

## Segurança, Dados e Multi-Tenant

- Resolver a conta e a pessoa pelo acesso autenticado de Licitações. Manter as chaves de cache e a validação da gravação no mesmo contexto.
- Usar os limites atuais de até 30 termos de 2 a 80 caracteres. Limitar também as alternativas efetivas da consulta e manter parâmetros SQL e DuckDB separados do texto da consulta.
- Conservar a proteção dos termos pessoais nos erros e logs. As medições devem guardar a duração e o tipo de consulta sem registrar a lista da pessoa.

## Validações Necessárias

- Digitar `software` e `gestão tributária` separadamente e confirmar com Enter. Verificar as etiquetas, o foco, a inclusão de texto pendente pelo botão, a colagem com vírgula, a remoção e a ausência de gravação enquanto a lista estiver em edição.
- Adicionar `LICITAÇÃO`, `licitação` e `licitacao` e verificar uma única etiqueta e o mesmo resultado. Conferir letras com cedilha, frases, duplicatas antigas, campo vazio, uso por teclado e tela estreita.
- Buscar o Pregão 42/2026 com o município selecionado usando as quatro formas `tributario`, `tributário`, `tributaria` e `tributária`. Validar também a frase `gestão tributária`, um contrato de teste com texto equivalente e um controle negativo como `banco` e `banca`.
- Conferir filtros, buscas salvas, exclusões, links explícitos, fornecedor fixado, CNPJ e troca de conta. Simular erro ao gravar, resposta atrasada, segunda página e contagem lenta.
- Comparar a latência com e sem preferência, com termos amplos e com frases. Verificar que a primeira página padrão continua em 30 registros e que a próxima página pode aparecer antes da contagem total.

## Testes Recomendados

- Ampliar os testes do formulário e do parser com eventos reais de Enter e submissão, incluindo texto pendente, termos repetidos, remoção, teclado e consultas pontuais.
- Usar os testes de integração de Editais e Contratos para conferir equivalência de flexões, distância entre palavras de uma frase e coerência entre resultados, trechos destacados e contagem.
- Usar um dado de teste que reproduza o objeto e o município do pregão. Conferir o registro publicado com uma sessão autenticada em consulta somente leitura quando o ambiente estiver disponível.

## Riscos e Pontos de Atenção

- Uma regra genérica de alternância de vogais pode aproximar palavras com sentidos diferentes. Validar as famílias de flexões e conter o crescimento do número de alternativas.
- O `TagInput` atual pode converter texto ao perder o foco. A integração deve garantir que o clique em **Buscar** use o texto visível naquele momento, com validação antes de gravar. Manter os demais consumidores do componente com seu comportamento atual.
- A expansão de frases pode aumentar o custo da leitura e do total, ainda que a primeira página tenha 30 registros. Medir os dois acervos antes de publicar.
- A leitura de buscas salvas e os alertas compartilham funções do banco. Restringir a nova expansão à pesquisa interativa para evitar alterar os critérios que disparam notificações.

## Perguntas em Aberto

O escopo do campo, da gravação da lista e da correção em Editais e Contratos foi aprovado na opção 1. A validação de latência depende de acesso a um volume representativo em ambiente autorizado.

## Critérios de Aceite

- Editais e Contratos exibem um único campo de busca. Enter adiciona a etiqueta, **×** remove e **Buscar** confirma a lista incluindo o texto pendente.
- Diferenças de caixa e acentos geram um único termo na lista. A grafia original permanece visível. As duas páginas usam a preferência da mesma pessoa e conta.
- Com Capivari de Baixo/SC selecionado, as quatro variantes sem ou com acento encontram o pregão informado. A busca de Contratos aplica a mesma equivalência.
- Frases, exclusões, CNPJ, buscas salvas, filtros e consultas contextuais funcionam conforme o recorte original. A primeira página e a indicação de próxima página ficam independentes da contagem total.

## Instruções Para /implementar

- Seguir este plano aprovado e reaproveitar os componentes, serviços, preferência e índices existentes.
- Registrar as verificações de teclado, da busca autenticada e de tempo de resposta, com identificação do ambiente usado. Encaminhar o commit e a publicação pelo fluxo de `/finalizar`.
