# Plano para padronizar a busca por palavras-chave em Editais e Contratos

## Origem

- Task de origem em `.plans/tasks/padronizar-busca-por-palavras-chave-em-editais-e-contratos.md`.
- Classificação fullstack, com mudanças no frontend e na API de Licitações.
- O usuário aprovou a opção 1 em 10/12/2026. A preferência é pessoal, por usuário e conta, e vale nas duas páginas.

## Resumo

Editar e aplicar as palavras-chave pelo campo e pelo botão **Buscar** que já existem em Editais e Contratos. A lista digitada substitui a preferência anterior quando a busca comum é confirmada. Ao entrar pelo menu em qualquer uma das páginas, o sistema exibe e aplica as palavras-chave da conta atual, inclusive as que a pessoa já cadastrou em Editais. A consulta combina os termos com **OU** e mantém os filtros próprios de cada acervo.

## Escopo

### Dentro do escopo

- Usar o mesmo formato e comportamento nos formulários de Editais e Contratos. Retirar o editor adicional de Editais e seus controles, assim como o seletor de combinação de palavras de Contratos.
- Aplicar e gravar a lista com **Buscar** ou Enter. Confirmar o campo vazio limpa a preferência nas duas páginas e mostra o acervo dentro dos demais filtros selecionados na página atual.
- Manter a navegação por CNPJ, a busca contextual de contratos por fornecedor, as buscas salvas e o comportamento dos links existentes.
- Manter a carga paginada de 30 registros por padrão, as opções de 10, 30 e 50 e a contagem em segundo plano.

### Fora do escopo

- Finanças, coleta de dados, fontes, downloads, alertas e notificações.
- Mudanças de esquema, configuração, credenciais e infraestrutura.

## Leitura de Contexto

- `AGENT.md` e `CLAUDE.md` definem as regras de implementação, validação e publicação.
- `.plans/licitacoes-palavras-chave-do-ramo.md` registra a preferência pessoal já implantada. A migration `apps/tenders/api/migrations/0011_notice_interests.sql` criou `licitacoes.edital_preferencia` com chave por conta e usuário.
- Editais já carrega a preferência em sua consulta principal. Contratos já aceita termos em modo `OU`, porém o parâmetro `savedTerms` pertence ao fluxo de buscas salvas de Contratos. A nova leitura da preferência respeita essa distinção.
- O leitor atual de consultas (`q`) trata palavras soltas, aspas e exclusões. O formato novo da busca principal precisa ser distinguível dos links e critérios já gravados para preservar seus resultados.

## Impacto por Área

### Frontend

- O campo existente aceita palavras ou frases separadas por vírgulas. `software, sistemas, tributário, escolar` corresponde a registros que contenham pelo menos um dos termos. `sistema de gestão escolar` é um termo composto. O uso de aspas ao redor de um termo preserva a frase e permite incluir uma vírgula literal dentro dela.
- Digitar atualiza somente o campo. A confirmação de uma busca comum grava a lista, reinicia a paginação e mantém UF, esfera, vigência, modalidade e demais filtros aplicáveis. Os filtros, a ordenação e a paginação, usados sozinhos, consultam os resultados sem gravar a lista.
- Uma busca explícita aberta por link ou busca salva usa os próprios critérios. Uma busca com exclusões, como `software -hospitalar`, funciona como consulta pontual no mesmo campo. Um CNPJ válido abre o fornecedor conforme o comportamento atual. As buscas feitas dentro da ficha de um concorrente são pontuais e mantêm o fornecedor associado à ficha. Esses fluxos ficam independentes da preferência da página principal.
- Preencher o campo com os termos retornados pela primeira página normal, respeitando texto que a pessoa já começou a digitar. Se a gravação falhar, preservar o texto digitado, informar a falha no formulário e manter os resultados da última busca aplicada.

### Backend

- Reusar a leitura autenticada da preferência em Editais e Contratos e os critérios de busca existentes nos dois acervos. Na entrada pelo menu, devolver a preferência na mesma resposta da primeira página. Aplicar `OU` aos termos quando houver uma lista e consultar o acervo geral quando a lista estiver vazia.
- Adicionar uma operação de substituição integral à API de preferência existente. Validar o corpo e normalizar a lista com as regras atuais. Permitir a lista vazia como pedido explícito de limpeza. Substituir de forma atômica e conservar a revisão quando os termos normalizados forem idênticos.
- Manter compatibilidade com as operações `GET` e `PATCH` do editor publicado durante a atualização das versões. Para consultas explícitas, preservar `q`, o modo de combinação já informado na URL e os critérios das buscas salvas. O recorte explícito de acervo geral em links antigos de Editais continua válido.

### Banco de Dados

- Reaproveitar `licitacoes.edital_preferencia`, com sua chave primária por conta e usuário. Os termos existentes são lidos diretamente. A entrega dispensa migrations, novas tabelas e alterações de índices.
- Revisar a consulta real da primeira página com filtros e termos amplos. Editais consulta o PostgreSQL. Contratos resolve o texto com PostgreSQL e lê seu acervo pelo DuckDB. Medir os dois caminhos antes da publicação.

### Infra/Deploy

- Prever publicação da API compatível antes do frontend pelo fluxo de `/finalizar`. Qualquer envio ao Render depende de aprovação explícita nessa etapa.
- Validar a primeira página dos dois acervos e o código de resposta antes de considerar a publicação concluída.

## Arquivos Provavelmente Afetados

- Formulários e estado em `apps/tenders/web/src/screens/SearchScreen.tsx`, `apps/tenders/web/src/screens/ContractsScreen.tsx`, `apps/tenders/web/src/utils/searchFilters.ts` e `apps/tenders/web/src/utils/contractFilters.ts`.
- Tipos, serviços e cache em `apps/tenders/web/src/types.ts`, `apps/tenders/web/src/services/noticesService.ts`, `apps/tenders/web/src/services/contractsService.ts`, `apps/tenders/web/src/services/queryKeys.ts` e `apps/tenders/web/src/hooks/useSearchListPage.ts`.
- Rotas, entrada e validação em `apps/tenders/api/src/routes/notices.ts`, `apps/tenders/api/src/routes/contracts.ts`, `apps/tenders/api/src/routes/requestReaders.ts` e `apps/tenders/api/src/routes/validators.ts`.
- Interpretação de termos e leitura e gravação da preferência em `apps/tenders/api/src/services/searchText.ts` e `apps/tenders/api/src/services/noticeInterests.ts`.
- Regressão do uso contextual conferida em `apps/tenders/web/src/screens/CompetitorScreen.tsx`, que chama a tela de Contratos com o CNPJ do fornecedor.

## Estratégia de Implementação

1. Preservar o leitor de consultas legadas e definir a entrada comum das duas telas. Normalizar espaços, remover termos repetidos e aplicar os limites de quantidade e tamanho já definidos pela API. Uma entrada inválida deve gerar feedback sem ser interpretada como limpeza.
2. Implementar a substituição integral na preferência existente e conectá-la ao carregamento das duas páginas. Preservar a prioridade dos critérios explícitos e dos recortes de fornecedor. Gravar uma vez por envio e manter o texto digitado durante a operação.
3. Integrar os formulários atuais e remover controles e estados usados exclusivamente pelo editor e pelo seletor. Preservar a capacidade de reaplicar uma busca, limpar o campo, voltar pelo navegador e alternar entre páginas e contas.
4. Ao confirmar a gravação, atualizar o cache da preferência e invalidar as páginas e contagens dos dois acervos que a usam. Ignorar respostas antigas ao trocar de conta. Vincular o total à revisão usada na página para evitar misturar resultados de uma lista com a contagem de outra.
5. Validar a compatibilidade e medir o carregamento. Usar `read=page` para os resultados e `read=total` em segundo plano. A indicação de próxima página vem da consulta paginada.

## Segurança, Dados e Multi-Tenant

- Usar a identidade autenticada e a conta validada pelo acesso de Licitações em toda leitura e gravação. Isolar também o estado do campo e o cache ao trocar de conta ou sessão.
- Usar parâmetros dos mecanismos de consulta e preservar o tratamento de erros que protege os termos pessoais. Nas medições, registrar os tempos e o tipo de consulta sem registrar o conteúdo da preferência.
- Preservar buscas salvas e seus critérios. A substituição afeta apenas a preferência do usuário na conta que originou o envio.

## Validações Necessárias

- Nos dois acervos, validar campo vazio, termos reaproveitados de Editais, envio por Enter e botão, termos com acentos, frases e vírgulas. Confirmar que limpar e enviar preserva os filtros da página e que a outra página abre sem o recorte de palavras-chave.
- Validar CNPJ formatado, aba de contratos de um concorrente, links antigos com `q` e modo `OU`, buscas salvas, recortes de vigência, Voltar/Avançar e os três tamanhos de página.
- Validar falha da API de gravação, troca de conta durante uma busca, dois envios próximos e contagem que chega depois de uma troca de termos.
- Comparar a latência da primeira página antes e depois com acervo geral, termos comuns amplos e frases. Medir a leitura da preferência, a consulta de resultados e a contagem separadamente em volume representativo, registrando as limitações do ambiente. Uma contagem lenta ou indisponível deve permitir ver resultados e avançar.

## Testes Recomendados

- Reaproveitar os testes de leitura de filtros, paginação, interpretação de texto e consultas de cada acervo. Acrescentar cobertura para a substituição compartilhada, o isolamento por conta e a precedência das consultas explícitas onde a cobertura atual for insuficiente.
- Verificar no navegador a abertura pelo menu, a sincronização entre páginas, os estados de falha, os controles removidos e a primeira página disponível com a contagem atrasada.

## Riscos e Pontos de Atenção

- Cada busca comum passa a definir o que a pessoa vê ao abrir qualquer um dos dois acervos. A interface deve mostrar no campo a lista aplicada e tratar a limpeza como confirmação explícita.
- Termos amplos combinados com `OU` podem aumentar o custo da consulta mesmo com 30 registros por página. Investigar regressões de latência no serviço de busca do acervo afetado antes da publicação.
- Se o formato novo for aplicado a links antigos indiscriminadamente, uma busca com várias palavras pode virar frase ou mudar a combinação. A interpretação nova vale para envios da interface atual. Os parâmetros legados preservam seu significado.

## Perguntas em Aberto

As decisões de escopo foram resolvidas com a aprovação da opção 1.

## Critérios de Aceite

- Editais e Contratos têm um campo principal e o botão **Buscar**. Nenhuma digitação dispara consulta. Enter e o botão aplicam a mesma regra nas duas telas.
- Digitar uma lista, confirmar e reabrir qualquer página na mesma conta mostra os mesmos termos preenchidos e aplicados. Uma palavra composta mantém o sentido de frase. Confirmar o campo vazio limpa os termos para as duas páginas e preserva os filtros atuais.
- Buscas explícitas, consultas por CNPJ e listas da ficha do concorrente preservam seu escopo. A preferência continua isolada por usuário e conta.
- A primeira carga mostra até 30 registros por padrão e libera a navegação assim que a página chega. O total corresponde aos mesmos termos e filtros e aparece quando estiver disponível.

## Instruções Para /implementar

- Usar este plano e a task de origem. Implementar a experiência no campo existente e a persistência compartilhada nos dois acervos.
- Confirmar o ambiente antes das validações que usam banco e registrar os resultados funcionais e as medições de latência. Encaminhar a publicação pelo fluxo de `/finalizar`.
