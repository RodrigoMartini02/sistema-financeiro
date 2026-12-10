# Plano de login direto em Licitações

## Origem

- Pedido de 10/12/2026 para entrar em Licitações com uma única transição e carregar os primeiros dados logo após a autenticação.
- Classificação `fullstack`, com diagnóstico de infraestrutura e leitura de métricas do PostgreSQL.
- Referência anterior em [Entrada e carregamento de Licitações](licitacoes-entrada-e-carregamento.md). O trabalho atual trata o retorno do Google, os erros de autenticação e o tempo até o primeiro conteúdo. A aprovação para salvar foi a opção **1**.

## Resumo

O login por senha apresenta **Entrando…** no botão e abre a rota solicitada quando a sessão é criada. No retorno do Google, o site conclui a autenticação em um estado breve de entrada, antes de montar o formulário. Se precisar de ação do usuário, abre o formulário com a mensagem correspondente. Depois de confirmar o acesso à conta, o app inicia a consulta principal da rota. O comparativo mede cada etapa para identificar se o tempo se concentra no Render, no provedor, no PostgreSQL ou na consulta inicial.

## Escopo

### Dentro do escopo

- Fluxos de senha e Google, tratamento de falhas e retorno à rota interna de Licitações.
- Limpeza dos parâmetros OAuth antes da medição de visitas e proteção contra o reenvio do mesmo código.
- Abertura do app, verificação de acesso e primeira consulta do Início, Editais ou Contratos. Aplicar otimizações pontuais na sequência de carregamento quando a medição identificar trabalho redundante ou em série que pode ser evitado.
- Medição dos tempos de autenticação, acesso e primeira carga, incluindo execução com a API ativa e após inatividade. Revisão de compatibilidade do login compartilhado com Finanças.

### Fora do escopo

- Migrations, índices, alterações de schema, limpeza de dados históricos ou mudanças no dimensionamento do PostgreSQL.
- Alterações de credenciais, `.env`, URI autorizada no Google, plano do Render e publicação em produção. Mudanças de capacidade e publicação têm confirmação própria.
- Redesenho do painel, mudança em filtros, ordenação, paginação e coleta de Editais e Contratos.

## Leitura de Contexto

- `PublicLayout` reabre o modal quando o Google retorna a `/index.html`. `LoginPage` recebe o código, valida a tentativa e mostra **Autenticando…** no botão do Google enquanto o formulário vazio permanece montado.
- `authService` usa 20 segundos para login por senha e Google. A mensagem da captura corresponde ao cancelamento do navegador por esse limite. O Google tem um limite de 10 segundos compartilhado entre a troca do código e a leitura do perfil na API.
- `PublicPageTracker` envia caminho e query à medição de visitas. O retorno de autenticação precisa ficar fora desse fluxo até a URL ser limpa. O diagnóstico foi feito no código. A persistência de parâmetros antigos em produção não foi verificada.
- `TendersApp` aguarda `/access?compact=1` para montar a rota privada. O endpoint já usa a projeção compacta de acesso. No Início, a consulta de atividade precede os indicadores e o resumo de concorrentes. Editais e Contratos já registram uma marca após a primeira resposta utilizável.
- Em 10/12/2026, o Render registrou a API no plano Free e uma inicialização às 14h45 no horário de Brasília. Os testes HTTP da mesma investigação retornaram 204 em 0,79 s e 0,67 s para os pedidos preliminares das duas rotas de autenticação. Esses tempos não medem o login completo. Os registros disponíveis não associam a tentativa da captura à inicialização. [Documentação do Render Free](https://render.com/docs/free)

## Impacto por Área

### Frontend

Mover o processamento do retorno de Licitações para o ponto de entrada do site. Reaproveitar o formulário, a gravação de sessão e o destino interno. Usar o indicador do próprio botão com senha e um único estado de conclusão no retorno do Google. Aproveitar as marcas de desempenho do app para medir o primeiro conteúdo junto com o tempo de login.

### Backend

Reaproveitar os tempos de autenticação, identidade e autorização disponíveis em `Server-Timing`. Se os dados existentes forem insuficientes, completar as medições de erro e timeout com rótulos fixos e distinguir indisponibilidade do Google, falha interna e recusa de credenciais. Ajustar etapas do backend apenas quando houver evidência de custo ou diagnóstico insuficiente.

### Banco de Dados

Medir o tempo das leituras de identidade e vínculo e, quando necessário, distinguir a espera por conexão do tempo da leitura. Qualquer inspeção adicional usa o banco de Licitações com destino previamente verificado e acesso de leitura. Propostas de alterações estruturais dependem de evidência e aprovação própria.

### Infra e publicação

Comparar o caminho completo em serviço ativo e após inatividade, sem antecipar a reativação com chamadas de teste. Correlacionar horário, status, tempos HTTP e registros de inicialização. Se a reativação responder pela espera, apresentar a opção de manter a API sempre ativa para decisão separada. Validar os builds publicados e a compatibilidade entre versões do site, do app e da API. Confirmar publicação com o usuário pelo fluxo de finalização.

## Arquivos Provavelmente Afetados

| Área | Arquivos verificados |
| --- | --- |
| Entrada do site e formulário | `apps/site/src/SiteApp.tsx`, `apps/site/src/screens/public/components/PublicLayout.tsx`, `apps/site/src/screens/public/components/LoginModal.tsx`, `apps/site/src/screens/public/LoginPage.tsx` |
| Tentativa e sessão | `apps/site/src/utils/authNavigation.ts`, `apps/site/src/services/authService.ts`, `apps/site/src/services/session.ts` e testes de navegação e autenticação existentes |
| App e primeira carga | `apps/tenders/web/src/TendersApp.tsx`, `apps/tenders/web/src/hooks/useTenderAccess.ts`, `apps/tenders/web/src/components/LoadStates.tsx`, `apps/tenders/web/src/screens/DashboardScreen.tsx` |
| Diagnóstico da API | `apps/tenders/api/src/routes/auth.ts`, `apps/tenders/api/src/routes/authHandler.ts`, `apps/tenders/api/src/services/googleAuth.ts`, `apps/tenders/api/src/utils/serverTiming.ts` |
| Referências de segurança e interface | `packages/ui/src/auth/session.ts`, `public/icons/fingerence-logo.webp`, `apps/finance/web/src/services/analyticsService.ts`, `apps/tenders/api/src/routes/overview.ts` |

Ajustar os arquivos do app ou da API na medida em que a investigação mostrar necessidade. As referências de segurança, sessão e interface orientam a reutilização e os testes.

## Estratégia de Implementação

1. **Registrar a referência.** Medir o envio de senha ou o retorno do Google, a resposta da autenticação, a gravação de sessão, a navegação ao app, a autorização da conta e a primeira resposta útil. Como há mudança de documento, alinhar os tempos no mesmo eixo de relógio em vez de comparar valores relativos de documentos diferentes. No Google, registrar separadamente o tempo entre o retorno do provedor e o primeiro conteúdo para que a escolha da conta não distorça as medições do sistema.
2. **Processar o retorno na entrada existente.** Reconhecer o retorno de Licitações em `/index.html` antes de montar a página pública e sua medição de visitas. Preservar somente em memória as informações necessárias para o pedido, retirar do endereço os parâmetros de autorização e validar o `state` da tentativa antes da troca do código. Garantir uma troca por tentativa mesmo sob remontagem em desenvolvimento, retorno pelo histórico ou clique repetido. Em caso de timeout, oferecer uma nova autorização do Google.
3. **Reutilizar o caminho de sucesso e tratar falhas.** Senha e Google usam a gravação existente de sessão e o destino interno validado. Usar o Início como destino padrão. Em falhas de senha, manter o formulário com o identificador e o feedback junto ao campo ou botão. No retorno do Google, mostrar cancelamento, tentativa inválida ou falha de serviço no modal de Licitações com foco apropriado. Entrar em Finanças e o retorno ao assistente seguem suas regras atuais.
4. **Priorizar o conteúdo da rota.** Reusar a verificação compacta de conta. Tão logo o acesso seja confirmado, iniciar a consulta principal da rota solicitada. Medir, em especial, se os indicadores, notificações ou resumos competem com a resposta principal. Mudar a ordem ou retirar chamadas somente quando o ganho estiver demonstrado e as dependências da rota permitirem.
5. **Isolar o gargalo.** Reaproveitar tempos HTTP, `Server-Timing` e logs de inicialização em testes com a API ativa e após inatividade. Anotar preflight, tempo até o primeiro byte e tempo no servidor. Separar provedor, identidade, autorização e leitura inicial. Usar categorias fixas em falhas e tratar o limite de 20 segundos como parte da referência. Se a maior espera ocorrer antes da API, avaliar capacidade. Se ocorrer dentro dela, delimitar e corrigir a etapa medida. Registrar as amostras e as lacunas de acesso ao ambiente real.

## Segurança, Dados e Multi-Tenant

- Validar `state` por tentativa e aba, com prazo e consumo único, e preservar o endereço de retorno do Google já autorizado.
- Permitir apenas destinos internos de Licitações, com query e fragmento válidos. Guardar a sessão no produto correto e manter a conta e as permissões verificadas no servidor.
- Conferir que parâmetros OAuth, senha, JWT e identificadores da conta não entram em analytics, logs, URLs de navegação ou material de teste exportado. A medição usa duração, etapa e status.
- Preservar o tratamento de sessão vencida, colaboração sem acesso e assinatura vencida. A primeira leitura privada só ocorre após a autorização da conta. Respostas tardias de outra sessão ou conta devem ser descartadas.

## Validações Necessárias

- Rodar `npm run typecheck`, testes de site e app, `npm run build:main`, `npm run build:tenders` e `npm run test:build` na raiz. Se houver edição da API, rodar `npm --prefix apps/tenders/api run build` e `npm --prefix apps/tenders/api test`. Teste que grave em banco depende de destino verificado e autorização conforme as regras do projeto.
- Conferir no navegador com desktop e celular, usando fluxo simulado para reproduzir falhas controladas e fluxo real autorizado para medir o resultado em ambiente representativo.
- Registrar versão, rota, método de entrada, estado do cache e da API, resultado HTTP e durações por etapa. Apresentar o antes e depois com a quantidade de tentativas e as limitações da amostra. Testar a primeira entrada após inatividade sem aquecer a API de propósito.

## Testes Recomendados

| Cenário | Resultado esperado |
| --- | --- |
| Senha válida, senha incorreta, rede lenta e timeout | Um envio, feedback no botão, sucesso abre o destino e falha permanece no formulário |
| Google válido, cancelado, expirado, retorno duplicado e erro de serviço | Sucesso abre Licitações sem remontar o formulário e falhas permitem uma nova tentativa sem repetir a troca do código anterior |
| Navegador, histórico e links | URL de retorno limpa antes de analytics, retorno interno com filtros e fragmento e Nova aba ou Voltar sem autenticação duplicada |
| Permissões e isolamento | Titular, colaborador, sessão vencida e conta selecionada seguem as regras do servidor. Nenhum dado privado aparece antes da autorização |
| Regressão de Finanças | Senha, Google e retorno ao app ou assistente usam sessão e destino de Finanças |
| Início, Editais e Contratos | Estrutura do app responde, consulta principal inicia após acesso e a primeira informação útil é registrada com API ativa e após inatividade |

## Riscos e Pontos de Atenção

- OAuth usa a mesma entrada para dois produtos. Testar a seleção da solução e tentativas iniciadas antes de uma atualização, com recuperação na mesma solução.
- O processo pode responder tarde depois de o navegador cancelar. O mesmo código só deve ser enviado uma vez e uma tentativa superada não pode navegar nem substituir a sessão.
- Um HTTP 204 de preflight ou uma medição com mocks não representa o tempo de login. Eventos de inicialização e amostras autenticadas em produção são necessários para atribuir a causa com segurança.
- Alterar a abertura das rotas pode afetar o estado de conta e a prioridade das chamadas. Se não houver ganho medido, limitar a alteração ao retorno da autenticação.

## Perguntas em Aberto

- Qual etapa concentra a demora no fluxo real de cada método, com a API ativa e após inatividade?
- A consulta compacta de acesso ou a primeira consulta da rota ainda produz demora relevante após a autenticação? O comparativo orienta se há ajuste adicional no app.
- Se o custo for de infraestrutura, a instância sempre ativa será avaliada com o usuário após apresentar a evidência.

## Critérios de Aceite

- Com senha válida, um clique gera um pedido e abre a rota de Licitações. Falhas mostram uma mensagem acionável no mesmo formulário.
- O retorno válido do Google gera uma única troca de código e leva à rota interna, sem remontar o formulário de credenciais. Cancelamento e falha permitem voltar ao modal correto e iniciar nova tentativa.
- O retorno OAuth não envia a query aos analytics. O link interno, a sessão por produto e as checagens de conta e permissões passam nos testes de regressão.
- Início, Editais e Contratos iniciam a consulta principal ao confirmar o acesso. A validação relata o tempo até o primeiro conteúdo e identifica o estágio responsável pelas esperas observadas, ou registra a evidência ainda indisponível.
- Qualquer decisão de capacidade ou publicação vem com autorização explícita.

## Instruções para Implementar

1. Capturar a referência e começar pela entrada do Google, pelo reaproveitamento da sessão e pelo tratamento de falhas.
2. Validar os dois métodos em Licitações e o fluxo compartilhado em Finanças antes de ajustar a API ou as chamadas iniciais do painel.
3. Comparar os tempos e aplicar o menor ajuste que resolva o gargalo medido dentro do escopo. Se o diagnóstico apontar para infraestrutura ou banco estrutural, registrar a proposta e a evidência para aprovação própria.
4. Entregar os resultados das validações, os caminhos afetados e o que ficou pendente de medição real para a etapa de finalização.

## Validação da implementação

O retorno OAuth agora limpa a URL antes de montar o site e inicia a troca do código uma vez por documento. Licitações mostra um único estado de conclusão e abre o formulário se houver erro. O modal de senha e os destinos de Finanças foram validados em navegador. A API diferencia o timeout do Google por HTTP 504, e o navegador registra a resposta de autenticação e a confirmação do acesso.

A tabela usa uma execução antes e uma depois por método e cenário, em Chrome local com respostas simuladas. O tempo vai do clique em **Entrar** ou da volta do Google até o primeiro edital, incluindo a navegação e a autorização. A espera maior foi inserida no pedido de autenticação para representar uma resposta lenta.

| Método | Cenário simulado | Antes | Depois |
| --- | --- | --- | --- |
| Google | Resposta normal | 937 ms | 879 ms |
| Senha | Resposta normal | 622 ms | 611 ms |
| Google | Resposta lenta | 1.472 ms | 1.438 ms |
| Senha | Resposta lenta | 1.374 ms | 1.362 ms |

- Passaram o typecheck, a suíte de frontend e o build e a suíte de Licitações API. A suíte da API registrou 769 testes aprovados e 1 ignorado, com as suítes que exigem gravação em PostgreSQL desativadas.
- Passaram os builds combinado, principal e de Licitações e os três testes de estrutura de build.
- No navegador, foram conferidos envio duplicado, nova tentativa após senha incorreta, link direto para Editais e Contratos, carga do Início, cancelamento, expiração, retorno repetido, timeout no navegador, HTTP 504, conta sem acesso e retorno do Google ao assistente de Finanças. A falha e o estado de conclusão também foram conferidos em tela móvel simulada.
- Em 10/12/2026 às 15h08, três leituras públicas de `/health` retornaram HTTP 200 entre 0,67 e 0,77 s. A amostra mede disponibilidade, com a API respondendo durante a verificação. Falta medir a autenticação real até o primeiro conteúdo após inatividade antes de atribuir o timeout ao Render ou propor mudança de capacidade.
