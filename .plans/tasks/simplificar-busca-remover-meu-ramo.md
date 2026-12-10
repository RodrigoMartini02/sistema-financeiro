# Task — Simplificar a busca por palavras-chave em Licitações

## Contexto

Editais e Contratos compartilham um campo de busca por palavras-chave. Na abertura padrão, a interface pode enviar `myInterests=true` e aplicar os termos salvos da conta mesmo com o campo vazio. Esse comportamento é o modo **Meu ramo**.

Em Contratos municipais houve um HTTP 504 na primeira abertura da tela. O teste local com 300 mil contratos sintéticos confirmou que termos efetivos do ramo fazem a API recorrer ao DuckDB mesmo com a primeira página geral disponível. Permanecem por confirmar a presença desses termos na requisição que falhou e a disponibilidade do recorte municipal no manifesto em produção.

## Problema

O campo vazio pode representar uma busca já filtrada. O modo implícito também exige lógica própria para URL, carregamento de preferências, cache e resposta da API. Em Contratos, isso pode impedir que a abertura use a primeira página preparada pelo coletor.

## Objetivo

Ter um único fluxo de busca em Editais e Contratos. A tela abre no catálogo geral da esfera selecionada e aplica somente os termos que a pessoa escolheu para aquela consulta. As palavras-chave já salvas continuam disponíveis para uso.

## Escopo

### Dentro do escopo

- Remover o modo **Meu ramo** das listas e a aplicação automática das palavras-chave da conta na abertura.
- Abrir Editais e Contratos na lista geral da esfera selecionada quando o endereço não trouxer uma busca ou filtros explícitos.
- Permitir escolher palavras-chave já salvas ou digitar novas no campo de busca existente. Aplicar os termos por uma ação explícita e exibir os termos ativos no campo.
- Ao limpar e aplicar uma busca vazia, voltar ao catálogo geral da esfera, preservando os demais filtros explícitos que estiverem selecionados e as palavras-chave salvas da conta.
- Remover parâmetros, condições, estados, leituras e mecanismos de cache exclusivos do modo removido. Conferir os consumidores antes de retirar código compartilhado ou alterar o contrato da API.
- Preservar buscas salvas, filtros explícitos, paginação e os formatos de busca por texto já suportados.
- Validar que a abertura geral de Contratos é elegível para a primeira página preparada pelo coletor e que o resultado coincide com a consulta geral. Conferir a disponibilidade de um recorte válido na validação autorizada em produção.

### Fora do escopo inicial

- Exclusão de palavras-chave armazenadas, mudanças de schema ou migrações.
- Alteração do limite de tempo do DuckDB, reestruturação do acervo e otimização ampla das buscas filtradas.
- Atualização ou execução do coletor em produção, escrita no R2 e publicação no Render. Essas operações seguem o fluxo de autorização do projeto.

## Impacto Previsto

### Frontend

- Simplificação do formulário compartilhado, das rotas de lista, dos parâmetros de URL e do cache ligado às palavras-chave.

### Backend

- Revisão dos trechos de aplicação automática de termos nas rotas de lista. Reaproveitamento do acesso autenticado às palavras-chave salvas e da busca explícita por texto.

### Banco de Dados

- Sem alteração de banco identificada inicialmente.

### Infra/Deploy

- Sem mudança de configuração prevista. A verificação da abertura rápida em produção depende de um recorte válido publicado pelo coletor.

## Segurança e Dados

- Manter leitura e gravação das palavras-chave vinculadas à conta autorizada. Separar os dados de contas diferentes ao navegar ou trocar de conta.
- Preservar as palavras-chave das contas ao remover o modo de busca.
- Nunca executar migrations sem confirmação explícita.
- Nunca alterar `.env`.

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
- `apps/tenders/api/src/routes/validators.ts`

## Critérios de Aceite

- Uma conta com palavras-chave salvas abre Editais e Contratos na lista geral da sua esfera. As consultas iniciais não aplicam esses termos nem enviam `myInterests`.
- A pessoa consegue aplicar palavras-chave salvas e digitadas no campo existente. A consulta reflete os termos exibidos e reinicia na primeira página.
- Limpar e aplicar uma busca vazia retira o filtro textual sem apagar palavras-chave salvas. Links que trazem buscas ou filtros explícitos continuam abrindo seus respectivos resultados.
- A abertura padrão de Contratos solicita a primeira página de 30 registros. Com recorte válido, o `Server-Timing` registra `initial_page` e a resposta contém os resultados gerais corretos mesmo durante a preparação da cópia completa.
- O código exclusivo de **Meu ramo** foi removido. Os testes cobrem abertura com termos salvos, busca explícita e limpeza em ambas as listas.

## Perguntas Para o Planejamento

- Como aproveitar as palavras-chave salvas no campo existente e definir a ação de gravação sem acoplar a abertura da lista às preferências?
- Existem links ou clientes que ainda usam `recorte=ramo`, `recorte=todos` ou `myInterests`? Qual comportamento de transição preserva os filtros explícitos e permite remover o modo?
- O manifesto ativo em produção já contém o recorte municipal válido? Se faltar, qual ação operacional precisa ser autorizada para validar a abertura rápida?

## Instruções Para /planejar

- Usar esta task como especificação de entrada.
- Ler `AGENT.md` e `CLAUDE.md`.
- Inspecionar arquivos citados antes de propor alterações.
- Gerar plano em `.plans/`.
- Não implementar código durante o planejamento.
- Não assumir staging ou PR.
