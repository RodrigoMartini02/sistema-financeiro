# Plano: Preencher propostas e selecionar documentos por edital

## Origem

- Conversa aprovada sobre preparar a proposta e a habilitação de cada edital marcado como **Vou participar**.
- OpenAI e Anthropic foram escolhidas para a primeira entrega. A empresa cadastra suas próprias chaves.
- Classificação: fullstack e database no módulo de Licitações.
- A base de proposta e documentos por edital está descrita em [Leitura de documentos e propostas por edital](leitura-de-documentos-e-propostas-por-edital.md).

## Resumo

Abrir a proposta existente pelo botão **Montar proposta**, em Meus editais, ou selecionar o edital na aba **Proposta de preço**. O sistema carrega o rascunho do edital, aproveita os itens oficiais e usa o provedor escolhido para extrair as exigências dos anexos públicos. A seleção de arquivos é feita no acervo da conta e guardada por proposta. A equipe confere as sugestões e informa os preços ofertados.

## Escopo

### Dentro do escopo

- Seletor com os editais da conta em **Vou participar**, identificado por número, órgão e prazo. Entrada pelo detalhe do edital com a seleção já definida.
- Leitura do edital, dos anexos oficiais pertinentes e das retificações disponíveis, com referência ao arquivo, página, cláusula quando identificada e trecho.
- Preenchimento sugerido dos itens, dos dados da empresa e do representante escolhido. Seleção de documentos da Documentação após validar tipo, titular, representação, datas e condições expressas no edital.
- Configuração de OpenAI e Anthropic por conta em **Configurações → Integrações de IA**. O titular pode cadastrar, testar, substituir e remover as credenciais. Quando houver duas chaves, escolher um provedor padrão e permitir outro ao iniciar ou repetir a análise.
- Conferência e edição da proposta, das exigências e dos documentos. Cada proposta mantém sua seleção e a versão do arquivo utilizada.

### Fora do escopo

- Geração de PDF, assinatura eletrônica e envio de proposta ou documentos a portais de compras.
- Formação automática do preço ofertado, geração de declarações e obtenção de certidões em portais.
- Inclusão de outros provedores nesta entrega.

## Leitura de Contexto

- O detalhe do edital já oferece **Montar proposta** para a etapa Vou participar. A tela de Documentação já recebe o edital pela URL e filtra os rascunhos desse edital.
- O editor já importa itens estruturados da fonte e mantém quantidade, unidade, preço ofertado e cálculo dos totais. O painel de documentos já aceita exigências manuais, prazo de emissão, data de conferência e seleção de vias.
- O backend valida o vínculo da proposta com a conta e o edital. Também preserva a via de um documento referenciado quando o arquivo é renovado. A renovação pode ser apresentada como opção de atualização em cada proposta.
- As rotas de Licitações já listam itens e arquivos oficiais e limitam o download a fontes reconhecidas. A cobertura dos anexos varia por fonte. A análise deve indicar arquivos faltantes, inacessíveis ou lidos parcialmente.

## Impacto por Área

### Frontend

- Usar a aba **Proposta de preço** e os componentes de seleção, campo e confirmação de Licitações. A página mostra sempre qual edital e qual rascunho estão abertos.
- Carregar os rascunhos do edital selecionado. Reaproveitar a confirmação existente de alterações sem salvar quando houver troca de edital. Mostrar o estado da análise, permitir reanálise e preservar os dados que a equipe já editou.
- No painel **Documentos da proposta**, mostrar a exigência, o arquivo localizado, a evidência e a situação **Selecionado**, **Pendente** ou **Conferir**. Relacionar a seleção ao representante e ao lote quando essas escolhas forem necessárias.
- Na grade de itens, preencher número, descrição, unidade e quantidade da fonte estruturada. Na falta desses dados, sugerir os extraídos do edital e mostrar a evidência. Identificar divergências com o texto oficial ou a retificação. Oferecer a edição manual em todos os casos.

### Backend

- Reaproveitar a resolução de itens e o download dos arquivos oficiais do edital. A API resolve os anexos por referências do próprio edital, aplica os limites existentes e analisa apenas conteúdo oficial pertinente.
- Criar uma interface de extração com adaptadores para OpenAI Responses e Anthropic Messages. Ambos retornam o mesmo esquema de itens, exigências e evidências. A API valida estrutura, quantidade, unidade, condições, datas e origem antes de usar a resposta.
- Priorizar texto extraído por página. Em documentos escaneados, usar leitura visual nas páginas oficiais necessárias dentro dos limites configurados. Solicitar conferência quando a página estiver ilegível ou o trecho e sua origem não puderem ser verificados.
- Cruzar as exigências localmente com o catálogo e as vias autorizadas. Considerar a data exigida para a etapa, o vencimento oficial, o limite de emissão e a assinatura aplicável. A revisão interna do acervo aparece como lembrete. Exigências condicionais, alternativas ou específicas de lote ficam em conferência enquanto a condição relevante depender de escolha da equipe.
- Permitir uma execução por conta, edital, conjunto de versões dos anexos e provedor escolhido. Reutilizar resultados compatíveis, limitar tempo, volume de conteúdo e tentativas, e mostrar falhas de credencial, cota ou cobertura. Uma tentativa usa apenas o provedor selecionado.

### Banco de Dados

- Preparar migração aditiva para guardar credenciais cifradas por conta e provedor, preferência de provedor e metadados da análise por conta e edital. Persistir a versão dos arquivos, referências das evidências e resultados estruturados necessários para reabrir e conferir a análise.
- Reutilizar a proposta e os vínculos com as vias do acervo. Manter compatibilidade com rascunhos existentes, propostas readequadas e exigências lançadas manualmente. Usar a revisão do rascunho para evitar que uma análise atrasada sobrescreva alterações concorrentes.
- Usar Drizzle com filtros explícitos por conta, vínculos compostos e índices para consulta por conta e edital. Avaliar RLS nas tabelas novas durante a implementação, conforme o modelo atual de isolamento.

### Infra e publicação

- Configurar o segredo de cifragem em armazenamento do ambiente, separado do banco. Validar rotação e configuração do serviço em ambiente de teste. A execução da migração, a configuração de segredos e a publicação no Render exigem autorizações próprias.

## Arquivos Provavelmente Afetados

- Entrada e editor em [NoticeDetailView.tsx](../apps/tenders/web/src/components/NoticeDetailView.tsx), [DocumentationScreen.tsx](../apps/tenders/web/src/screens/DocumentationScreen.tsx), [ProposalDraftsTab.tsx](../apps/tenders/web/src/components/ProposalDraftsTab.tsx), [ProposalNoticeItems.tsx](../apps/tenders/web/src/components/ProposalNoticeItems.tsx) e [ProposalDocumentsPanel.tsx](../apps/tenders/web/src/components/ProposalDocumentsPanel.tsx).
- Conferência e integração em [proposalDocuments.ts](../apps/tenders/web/src/utils/proposalDocuments.ts), [proposalDraftService.ts](../apps/tenders/web/src/services/proposalDraftService.ts), [SettingsModal.tsx](../apps/tenders/web/src/components/settings/SettingsModal.tsx) e [settings.ts](../apps/tenders/web/src/utils/settings.ts).
- API em [notices.ts](../apps/tenders/api/src/routes/notices.ts), [officialDocuments.ts](../apps/tenders/api/src/services/officialDocuments.ts), [proposalDrafts.ts](../apps/tenders/api/src/services/proposalDrafts.ts), [tenderAccess.ts](../apps/tenders/api/src/middleware/tenderAccess.ts) e [schema.ts](../apps/tenders/api/src/db/schema.ts). Acrescentar as rotas e os serviços de integração e análise e a migração correspondente.

## Estratégia de Implementação

1. Implementar o seletor de editais em Vou participar e a abertura do rascunho correto. Preservar o caminho atual de Montar proposta e o preenchimento manual.
2. Configurar as credenciais por conta e os dois adaptadores, com o mesmo esquema de resposta. Validar erros dos provedores e operação com uma ou duas chaves.
3. Resolver itens estruturados e versões dos anexos. Analisar os arquivos oficiais com o provedor escolhido e registrar as referências verificáveis. Mostrar a cobertura alcançada.
4. Preencher somente os campos aplicáveis e sugerir arquivos inequívocos. Aplicar os resultados ao rascunho aberto após conferir conta, edital e revisão. Preservar seleções manuais, preços e vias já escolhidas.
5. Se houver retificação, sinalizar quais exigências ou itens precisam de nova conferência. Se um documento interno ganhar nova via, oferecer a troca na proposta com preservação da referência anterior até a decisão da equipe.

## Segurança, Dados e Multi-Tenant

- O backend deriva a conta da sessão autorizada. O titular gerencia as credenciais e o uso da integração segue as permissões da conta. A interface mostra o estado da configuração com a chave mascarada. As chamadas ao provedor saem do servidor, que guarda as chaves cifradas e limita logs a estado, duração e uso.
- O provedor recebe conteúdo oficial do edital e seus anexos pertinentes. Os documentos privados, dados de representantes, preços ofertados e rascunhos são cruzados dentro do FinGerence.
- Tratar o conteúdo do edital e a resposta da IA como dados não confiáveis. O modelo devolve sugestões estruturadas. A aplicação controla origens permitidas, valida o esquema e as referências e decide quais sugestões podem preencher cada campo.
- Vincular as vias selecionadas ao rascunho existente com as chaves por conta. Testar o acesso cruzado por edição de parâmetros de edital, proposta e documento.

## Validações Necessárias

- Typecheck, testes e build de Licitações pelos scripts existentes. Testar na interface a troca entre editais, os rascunhos existentes e a conferência das evidências.
- Validar os dois adaptadores com respostas simuladas, incluindo falha, resposta incompleta, modelo incompatível, chave revogada e cota excedida. Para chamadas reais, usar credenciais de teste e editais públicos autorizados.
- Validar as migrations e o isolamento entre contas em banco descartável previamente autorizado.

## Testes Recomendados

- Dois editais da mesma conta reutilizam uma certidão. Alterar uma seleção ou renovar a certidão preserva a seleção da outra proposta até a troca explícita.
- Alternar de edital durante a leitura. A resposta tardia aparece apenas no edital e rascunho que a solicitaram.
- Edital com itens estruturados, edital apenas em PDF, PDF escaneado, anexos incompletos e retificação. Conferir quantidades, evidências e indicação de cobertura parcial.
- Documento com exigência de emissão recente, vencimento anterior ao prazo do certame, assinatura pendente e titular divergente. Item ambíguo aparece para conferência.
- Cadastrar OpenAI e Anthropic na mesma conta, alternar o provedor, testar somente a credencial escolhida e verificar que configuração, resultado e uso ficam isolados entre contas.

## Riscos e Pontos de Atenção

- Um anexo ausente ou texto mal interpretado pode deixar uma exigência fora da lista. Leitura parcial fica visível e a revisão da equipe precede o uso da proposta.
- A análise gera consumo na conta do provedor selecionado. Informar o provedor em uso, limitar o volume e reutilizar análises válidas ao alternar entre editais.
- Anexos e datas podem mudar por retificação. Comparar a versão das fontes, manter as escolhas da equipe e pedir conferência do que mudou.

## Perguntas em Aberto

- A conta define qual dos dois provedores quer usar como padrão. Os modelos iniciais devem ser validados durante a implementação para PDF e saída estruturada.
- As credenciais de teste e o ambiente de migração serão definidos antes dos testes que precisarem deles.

## Critérios de Aceite

- Selecionar um edital em Vou participar carrega sua proposta, seus documentos e seu estado de conferência. Alternar entre editais preserva rascunhos e seleções.
- Itens oficiais e informações da empresa ou representante aparecem na proposta, com preços editáveis e totais calculados pelo sistema.
- A leitura identifica exigências com evidências e seleciona automaticamente apenas arquivos com correspondência clara. Pendências e incertezas ficam visíveis.
- OpenAI e Anthropic funcionam com credenciais da própria conta, selecionadas de forma independente. Arquivos privados ficam no FinGerence.

## Referências técnicas

- [OpenAI Responses com saída estruturada](https://developers.openai.com/api/docs/guides/structured-outputs) e [entrada de arquivos](https://developers.openai.com/api/docs/guides/file-inputs).
- [Anthropic Messages com saída estruturada](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) e [suporte a PDF](https://platform.claude.com/docs/en/build-with-claude/pdf-support).
- [Proteção de chaves de API](https://help.openai.com/en/articles/5112595-best-practices-for-api-key-safety) e [gestão de segredos](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html).

## Instruções Para /implementar

Começar pela navegação por edital e pelo reaproveitamento do rascunho existente. Implementar OpenAI e Anthropic atrás do mesmo esquema de extração. Preparar a migração e validar primeiro com documentos públicos e respostas simuladas. Solicitar as autorizações específicas para executar migração, configurar segredos em produção e publicar.
