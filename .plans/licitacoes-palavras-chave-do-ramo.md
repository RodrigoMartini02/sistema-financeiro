# Plano para simplificar a busca e personalizar Editais por palavras-chave

## Origem

- Pedido discutido no chat e plano preliminar aprovado pelo usuário.
- Classificação `fullstack` e `database` no módulo Licitações.
- O exemplo aprovado tem quatro entradas, `software`, `sistemas`, `tributário` e `escolar`.

## Resumo

Retirar a busca global do cabeçalho e concentrar as consultas pontuais nas páginas. Em Editais, a pessoa cadastra palavras ou frases do seu ramo. A entrada da página passa a mostrar editais que correspondam a pelo menos uma delas. A pessoa pode abrir o acervo geral a qualquer momento.

## Escopo

### Dentro do escopo

- Retirar **Buscar no Rastreador** e suas sugestões globais. O atalho `/` foca a busca local em Editais, Contratos e nas listas de contratos que já têm esse campo.
- Remover os controles **Todas as palavras** e **Qualquer palavra** da página Editais. Apresentar um editor compacto chamado **Palavras-chave do meu ramo** para adicionar e remover termos.
- Mostrar o recorte personalizado na abertura padrão de Editais quando houver termos registrados. Expor **Ver todos** e permitir voltar ao recorte do ramo.
- Persistir a preferência pessoal por conta e reutilizar a busca textual, os filtros, os cartões e a paginação de Editais.

### Fora do escopo

- O recorte do ramo se aplica a Editais. Contratos usa sua busca local e sua consulta geral inicial em **Todos**.
- Os termos do ramo servem à lista personalizada. Buscas salvas e alertas continuam com seu fluxo e suas regras atuais.
- Coleta de dados, downloads, alterações nos índices do acervo e mudanças de configuração do Render ficam fora desta entrega.

## Leitura de contexto

- `AGENT.md` e `CLAUDE.md` definem o fluxo de implementação, aprovação de migração e publicação.
- `.plans/licitacoes-simplificar-busca.md` registra a remoção da faixa **Minhas buscas**. O editor pedido é compacto e atende à preferência do ramo.
- `.plans/licitacoes-listas-e-paginacao.md` e `.plans/licitacoes-entrada-e-carregamento.md` registram a página inicial de 30 registros e a prioridade da primeira carga.
- `TendersTopBar` abre `useGlobalTenderSearch` enquanto a pessoa digita. Esse hook usa editais, contratos, órgãos e concorrentes. A busca interna da página já abre um CNPJ válido.
- A rota de Editais usa `searchNotices`, que compõe a consulta com `termsQuery` e `criteriaCondition`. O modo `OU` e as frases inteiras já são suportados. O PostgreSQL tem índice GIN na coluna `busca_tsv`.
- As buscas salvas atuais têm critérios, contagens e regras de notificações próprias. A preferência do ramo aproveita o mecanismo de consulta a editais e tem uma leitura leve dedicada, adequada ao carregamento inicial.

## Impacto por área

### Frontend

- Manter um campo de consulta na página. Abrir o editor de palavras-chave ao acionar seu controle, com a lista de termos e a remoção individual. Aceitar termos separados por vírgula em um único envio e conservar os espaços de uma frase como `sistema de gestão escolar`.
- Ao entrar em Editais pelo menu, usar o recorte do ramo quando houver termos. Com a preferência vazia, listar o acervo geral imediatamente. Se o recorte tiver zero correspondências, mostrar o estado vazio com **Ver todos**.
- **Ver todos** desativa o recorte por palavras-chave e conserva os filtros da página. A URL identifica o recorte explícito para funcionar com recarga e volta do navegador.
- A consulta de texto feita pelo campo da página é pontual. Ela respeita os filtros que a pessoa selecionou e pode abrir um CNPJ. Links de buscas salvas e atalhos do Início preservam seus próprios critérios. Preservar a compatibilidade com URLs e buscas salvas que já tragam um modo de termos.

### Backend

- Receber a opção de recorte do ramo na rota atual de Editais. Somente nesse recorte, ler a preferência da pessoa na conta e aplicar os seus termos com `OU` aos critérios já validados. Conservar os filtros de esfera, município, modalidade e demais filtros selecionados.
- Entregar os dados da preferência junto à primeira página. Uma conta sem termos recebe a consulta geral na mesma requisição. O editor deve poder salvar mesmo quando a lista estiver em erro, com feedback de sucesso e falha próprio.
- Usar a mesma resolução de critérios em `read=page` e `read=total`. Preservar a indicação de próxima página e o cálculo do total em segundo plano. Ao salvar, cancelar leituras do recorte anterior, reiniciar na primeira página e atualizar as chaves correspondentes à conta e ao recorte.
- Usar os limites atuais da busca. Remover espaços excedentes, evitar termos repetidos e tratar adicionar ou remover o mesmo termo como operações idempotentes. Gravar alterações de forma atômica para evitar perda de termos entre duas abas.

### Banco de dados

- Preparar uma migração aditiva para uma preferência de Editais com chave por `conta_id` e `usuario_id`, termos e data de atualização. Usar o padrão Drizzle e as referências às tabelas de identidade do módulo. Uma instalação existente começa com preferências vazias.
- Conferir os privilégios da conta usada pela API e a necessidade de RLS conforme `AGENT.md`. O isolamento obrigatório é aplicado na leitura e na escrita, pelo usuário autenticado e pela conta validada no backend.
- Usar o índice da preferência para a leitura direta e avaliar o plano de consulta do acervo com os índices existentes.

### Infra e publicação

- Validar a versão local com a migração de teste em um ambiente confirmado e mediante autorização específica para aplicá-la.
- Na publicação, aplicar a migração aditiva aprovada antes da versão da API que passa a ler a preferência. Conferir a compatibilidade entre a API, o frontend anterior durante a troca e o novo frontend. Solicitar as confirmações previstas antes da migração e do envio ao Render.

## Arquivos provavelmente afetados

- A retirada da busca global envolve `apps/tenders/web/src/layout/TendersTopBar.tsx`, `apps/tenders/web/src/layout/TendersShell.tsx`, `apps/tenders/web/src/hooks/useGlobalTenderSearch.ts`, `apps/tenders/web/src/services/queryKeys.ts` e `apps/tenders/web/src/utils/navigation.ts`.
- O editor, a URL e os dados da preferência envolvem `apps/tenders/web/src/screens/SearchScreen.tsx`, `apps/tenders/web/src/utils/searchFilters.ts`, `apps/tenders/web/src/services/noticesService.ts` e `apps/tenders/web/src/types.ts`.
- O recorte na API envolve `apps/tenders/api/src/routes/notices.ts`, `apps/tenders/api/src/routes/requestReaders.ts`, `apps/tenders/api/src/routes/validators.ts` e `apps/tenders/api/src/services/noticeSearch.ts`. Avaliar `apps/tenders/api/src/routes/overview.ts` para excluir a rota exclusiva das sugestões de órgãos após verificar os consumidores e a compatibilidade de publicação.
- A persistência envolve `apps/tenders/api/src/db/schema.ts` e uma migração nova em `apps/tenders/api/migrations/`.

## Estratégia de implementação

1. Remover o campo do cabeçalho, as sugestões e o estado associado. Conferir onde o atalho local deve agir e retirar funções e chaves de consulta exclusivas após verificar as referências.
2. Criar a preferência e suas operações autorizadas de leitura e escrita. Reutilizar os limites e a validação de termos do módulo.
3. Resolver o recorte na busca paginada existente. Manter as consultas explícitas do Início, das buscas salvas e dos CNPJs com a precedência prevista.
4. Integrar o editor, o estado vazio, **Ver todos** e a atualização da lista depois de salvar. Conferir a URL em mudanças de filtro, esfera e página.
5. Validar o comportamento e medir o custo da primeira página antes de preparar a publicação.

## Segurança, dados e multi-tenant

- Derivar `accountId` e `userId` do contexto autenticado. Testar acesso cruzado entre duas pessoas na mesma conta e entre duas contas da mesma pessoa.
- Manter cache e requisições em trânsito isolados por conta e sessão. Uma troca de conta, revogação ou término da sessão remove dados do contexto anterior.
- Passar os termos como parâmetros do mecanismo de busca e limitar o acesso à preferência às rotas autenticadas que precisam dela. Registrar apenas métricas operacionais, descaracterizadas do conteúdo dos termos.

## Validações necessárias

- Rodar a checagem de tipos, o build de Licitações e as suítes relevantes da API e do frontend.
- Testar no navegador a abertura com e sem termos, cadastro em lote, frases, remoção do último termo, duplicatas, tentativa após falha, navegação pelo histórico e troca de conta.
- Conferir a combinação com os filtros e a paginação, URLs salvas, links do Início, CNPJ, busca local de Contratos e ausência das requisições de sugestão do cabeçalho.
- Comparar a primeira página geral, o recorte `software, sistemas, tributário, escolar` e uma frase seletiva. Medir a leitura da preferência, a consulta de resultados e o total separadamente. Usar volume representativo em ambiente autorizado e registrar as limitações da amostra. Inspecionar o uso dos índices existentes se houver regressão.

## Testes recomendados

- Cobrir a precedência entre o recorte padrão, **Ver todos** e as URLs explícitas.
- Cobrir a persistência isolada, as alterações concorrentes, a correspondência por pelo menos um termo e a frase composta.
- Simular contagem lenta no navegador e verificar que a primeira página e **Próxima** continuam disponíveis.

## Riscos e pontos de atenção

- Termos amplos como `escolar` podem trazer editais de outras categorias. Manter a origem do recorte visível para que a pessoa ajuste os termos.
- Uma busca mais abrangente pode aumentar o custo da contagem. Medir com termos amplos e manter o total fora do caminho da primeira página.
- A entrada ou a troca de conta não deve carregar buscas salvas com contagens para descobrir a preferência. Acompanhar as requisições disparadas na primeira visita a Editais.

## Perguntas em aberto

Nenhuma para o escopo aprovado. A aplicação da migração e a publicação terão confirmação própria.

## Critérios de aceite

- O cabeçalho de Licitações fica sem o campo **Buscar no Rastreador**. Editais e Contratos oferecem suas buscas locais.
- Em Editais, a pessoa consegue salvar e remover palavras ou frases. Os termos persistem ao recarregar ou entrar novamente na mesma conta.
- Com palavras cadastradas, a entrada padrão mostra correspondências a pelo menos uma delas. Com a preferência vazia, a entrada mostra a lista geral. **Ver todos** é acessível nos dois estados da lista personalizada, com e sem resultados.
- Links explícitos funcionam e os termos permanecem isolados por pessoa e conta. O recorte padrão preserva os 30 primeiros registros por página e a separação entre os cartões e o total.

## Instruções para /implementar

Implementar o escopo acima, executar as validações aplicáveis e registrar as medições. Seguir as etapas de aprovação para aplicar a migração e publicar no Render.
