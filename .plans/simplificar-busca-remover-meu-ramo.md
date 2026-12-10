# Plano — Uma busca por palavras-chave em Licitações

## Origem

- Task `.plans/tasks/simplificar-busca-remover-meu-ramo.md`.
- Classificação `fullstack`.
- Aprovação para salvar recebida pela resposta “1”.

## Resumo

Editais e Contratos abrem na lista geral da esfera selecionada. O campo de busca aceita termos digitados e palavras-chave já salvas. **Buscar** aplica os termos visíveis. A gravação das palavras-chave é uma ação explícita. A implementação remove a aplicação automática do modo **Meu ramo** e usa a primeira página de Contratos preparada pelo coletor quando o recorte geral está disponível.

## Escopo

### Dentro do escopo

- Unificar o fluxo do campo compartilhado de Editais e Contratos. Manter os atalhos e a sintaxe existente para CNPJ, texto, frases e exclusões.
- Disponibilizar as palavras-chave salvas no fluxo existente de busca. Permitir combinar termos guardados e digitados. Aplicar a busca separadamente da gravação da lista de palavras.
- Abrir a lista geral sem critérios explícitos na URL. Preservar filtros, esfera, ordenação aplicável, busca salva e paginação nas navegações que os especificam.
- Reiniciar na primeira página ao aplicar ou limpar o filtro textual. Ao limpar, manter os outros filtros selecionados e as palavras-chave guardadas.
- Remover a aplicação automática de termos nas rotas de lista, os parâmetros exclusivos do modo removido, a revisão de preferências no cache das listas e os demais trechos exclusivos que perderem consumidores.
- Preservar os limites de até 30 palavras-chave com validação por item. Manter `q` para o fluxo existente de texto e disponibilizar termos explícitos para as etiquetas.
- Verificar a elegibilidade da abertura geral de Contratos e a correspondência com a primeira página preparada pelo coletor.

### Fora do escopo

- Exclusão das preferências persistidas, mudanças de schema e migrations.
- Mudanças no timeout, na estrutura do acervo ou otimização ampla de consultas filtradas.
- Atualização ou execução operacional do coletor, escrita no R2 e publicação no Render durante a implementação local.

## Leitura de Contexto

- `AGENT.md`, `CLAUDE.md`, a task de origem e `.plans/licitacoes-primeira-carga-das-listas.md`.
- A abertura padrão pode enviar `myInterests=true` com o campo vazio. Nas rotas de lista, esse parâmetro aplica palavras-chave efetivas usando o modo **OU**.
- O formulário compartilhado grava a lista de palavras hoje antes de disparar o modo de busca. A API já possui leitura e gravação autenticadas em `/notices/interests`, com isolamento por conta e usuário.
- O leitor do manifesto pode devolver a primeira página geral de Contratos antes de preparar toda a cópia. Termos efetivos e filtros fora do recorte previsto seguem pela consulta correspondente.
- No teste local com 300 mil registros sintéticos, a página pronta devolveu 30 contratos em 2 ms com a cópia bloqueada. A busca por ramo usou o DuckDB com o recorte presente. A causa específica do 504 em produção segue sem confirmação.

## Impacto por Área

### Frontend

- Simplificar formulário, estado da busca, serialização de URL e cache de lista. Reutilizar o campo de etiquetas e o cliente do módulo.

### Backend

- Aceitar etiquetas como termos explícitos validados e mapear os critérios para os serviços de busca existentes. Retirar das rotas de lista o carregamento automático de preferências.

### Banco de Dados

- Sem mudanças de banco previstas. Manter as preferências e os serviços Drizzle que as acessam.

### Infra/Deploy

- Sem mudança de configuração prevista. A validação em produção depende da disponibilidade do manifesto com o recorte válido e da autorização para publicar.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/screens/SearchScreen.tsx`
- `apps/tenders/web/src/screens/ContractsScreen.tsx`
- `apps/tenders/web/src/components/TenderSearchForm.tsx`
- `apps/tenders/web/src/hooks/useSearchListPage.ts`
- `apps/tenders/web/src/utils/searchKeywords.ts`
- `apps/tenders/web/src/utils/searchFilters.ts`
- `apps/tenders/web/src/utils/contractFilters.ts`
- `apps/tenders/web/src/services/noticesService.ts`
- `apps/tenders/api/src/routes/notices.ts`
- `apps/tenders/api/src/routes/contracts.ts`
- `apps/tenders/api/src/routes/requestReaders.ts`
- `apps/tenders/api/src/routes/validators.ts`

## Estratégia de Implementação

1. Usar os critérios explícitos da busca como fonte para a consulta e para as etiquetas aplicadas. Reaproveitar o formulário das duas listas para escolher termos salvos, digitar termos e aplicar a busca. Carregar as preferências fora do caminho crítico da lista e usar uma ação explícita para gravá-las.
2. Serializar os termos selecionados e o modo de combinação na busca. Reutilizar a normalização e validação por item e o modelo de critérios dos serviços. Preservar o limite existente de 500 caracteres para `q` e testar listas válidas de etiquetas que, juntas, excedem esse limite. Conferir os limites de transporte com termos longos e caracteres não ASCII. Combinações de texto, frases e exclusões continuam com o comportamento atual.
3. Remover a leitura de preferências da primeira página, os ramos de consulta que aplicam termos automaticamente e as invalidações de cache exclusivas. Ajustar as ligações entre as listas para transportar apenas critérios explícitos. Links antigos com `recorte=ramo` ou `recorte=todos` abrem a lista geral quando não contêm filtros, preservando qualquer critério explícito existente. Verificar consumidores reais antes de retirar o parâmetro da API.
4. Confirmar a abertura de Contratos em `read=page` com esfera, ordenação e tamanho padrão. Usar a leitura do manifesto e a consulta paginada existentes no contexto apropriado. Verificar o funcionamento da busca com termos e as transições entre filtros e páginas.

## Segurança, Dados e Multi-Tenant

- Manter a leitura e gravação das palavras-chave sob autenticação e escopo de conta e usuário derivados do servidor. Manter escopo equivalente no cache e no estado da interface.
- Validar termos no servidor. Usar os critérios parametrizados existentes no PostgreSQL e no DuckDB. Preservar a proteção contra exposição de preferências em erros internos.
- Preservar todos os dados das preferências e buscas salvas.

## Validações Necessárias

- Abrir Editais e Contratos com conta que tem palavras-chave salvas, em cada esfera. Verificar que a lista inicial é geral e independente do carregamento das preferências.
- Selecionar palavras salvas, acrescentar novas, buscar e limpar. Conferir etiquetas, ordem, página, filtros, modos de combinação e gravação explícita. Simular falha na leitura ou na gravação da preferência.
- Conferir frases, exclusões, CNPJ, buscas salvas, ligações entre as telas, navegação pelo histórico e troca de conta. Exercitar links antigos e listas com o máximo suportado de termos e caracteres acentuados.
- Simular recorte válido com a cópia de Contratos em preparo. Conferir 30 itens, ordenação, próxima página e `initial_page` no `Server-Timing`. Comparar com a consulta geral. Testar ausência do recorte e busca explícita com termos.
- Após publicação autorizada, testar a abertura autenticada em produção e verificar se o manifesto ativo entrega o recorte municipal válido.

## Testes Recomendados

- Rodar `npm run typecheck`, `npm test` e `npm run build:tenders` na raiz, e build e testes da API de Licitações. Testes com banco exigem destino local ou descartável confirmado.
- Atualizar os testes do formulário, filtros e rotas que pressupõem o modo removido. Cobrir as regressões de aplicação, limpeza e troca de conta.

## Riscos e Pontos de Atenção

- A busca normal carrega filtros e palavras explícitas pela URL. Verificar o tamanho das requisições e a recuperação fiel dos termos no histórico.
- Frontend e API são serviços distintos. Durante a finalização, conferir a ordem de publicação compatível com o formato de consulta escolhido e com sessões que ainda estejam no frontend anterior.
- A abertura rápida em produção requer um recorte produzido pelo coletor. Consultas com termos continuam sujeitas ao custo do DuckDB.

## Perguntas em Aberto

- O manifesto ativo de produção contém o recorte municipal válido?
- Existem consumidores externos utilizando parâmetros do modo antigo além dos consumidores e testes identificados no repositório?

## Critérios de Aceite

- As duas listas abrem no catálogo geral da esfera mesmo para contas com palavras-chave salvas. A requisição inicial deixa de enviar `myInterests`.
- Termos salvos e digitados podem ser aplicados no mesmo campo. A lista reflete as etiquetas visíveis e começa na primeira página. Limpar a pesquisa mantém as palavras guardadas e os filtros explícitos restantes.
- Links com critérios explícitos continuam funcionando. O código exclusivo do modo **Meu ramo** foi excluído.
- Com recorte válido, Contratos devolve a primeira página geral correta antes de concluir a cópia completa e registra `initial_page`.
- A leitura e a gravação das preferências continuam isoladas por usuário e conta.

## Instruções Para /implementar

- Usar este plano e a task de origem como referência.
- Aguardar autorização para implementar. Manter o trabalho local e validar pelos fluxos descritos.
- Seguimento de commit e produção pelo fluxo de finalização do projeto.
