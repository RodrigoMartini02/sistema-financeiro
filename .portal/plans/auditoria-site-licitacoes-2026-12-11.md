# Plano de implementação da auditoria do site e de Licitações

## Origem

- Solicitação de higienização e auditoria pelo código, com execução autorizada em 11/12/2026.
- Base revisada `69012509`, incluindo a atualização dos vídeos públicos.
- Revisão complementar em `17ea21e3`, com a nova apresentação do Início. A higienização preserva o layout informativo e mantém a data de atualização sem sinalização de falha da coleta.
- Classificação fullstack. Referências de trabalho em `AGENT.md`, `CLAUDE.md`, no código apontado abaixo e na versão recuperada da skill `limpar`.

## Cobertura e evidências

A revisão partiu de `SiteApp`, dos pontos de entrada de Licitações e das rotas. Para cada fluxo foram examinados os componentes, formulários, estados, consultas ou serviços que controlam a tela. A verificação de referências também incluiu imports dinâmicos, testes, ativos publicados e arquivos históricos.

| Tela ou fluxo | Componentes e caminhos examinados | Resultado da revisão |
| --- | --- | --- |
| Início público | `HomePage`, `PublicLayout`, cabeçalho, navegação, blocos V5, mídia, rodapé e SEO | Arquivos da mídia V5 em uso. Conjunto anterior sem consumidor ativo. |
| Serviços | `ServicesPage`, cards, chamadas de ação e navegação de produtos | Entradas mantidas nos dois produtos. |
| Finanças pública | `FinancePage`, imagens, blocos de planos e ligação à demonstração | A galeria anterior ficou sem import ativo. A demonstração segue como entrada própria. |
| Licitações pública | `TendersPage`, vídeo, planos e ações de entrar e cadastrar | Vídeos atuais e fluxo de retorno do Google têm consumidores ativos. |
| Sobre | `AboutPage`, blocos institucionais, âncoras e layout comum | Mantida com a mídia ativa da versão V5. |
| Contato | `ContactPage`, formulário, links e mensagens | Campos só com espaços podem ser recusados sem mensagem. Registrado para revisão de formulários. |
| Termos e privacidade | `LegalPage`, `TermosModal`, parser, aviso de cookies e convite PWA | O modal legal só prende e devolve foco no fluxo de Licitações. A gravação do aceite pode falhar quando o armazenamento está bloqueado. |
| Entrada dos produtos | `LoginPage`, `LoginModal`, recuperação, alteração de senha, cadastro, Google e controle de sessão | Alterar o CNPJ válido no cadastro pode conservar campos manuais da empresa anterior. Manter máscaras e regras de senha existentes. |
| Vitrine e catálogo legado | `StorefrontPage`, layout, catálogo, cards, imagens, compartilhamento e painel de produto | O painel tem papel de modal sem gerenciamento de foco. A rota legada usa o catálogo atual. |
| Sacola | `StorefrontCartPage`, quantidade, estoque, resumo e WhatsApp | Sem armazenamento disponível, a sacola se perde entre páginas da vitrine. |
| Checkout e pedido | `StorefrontCheckoutPage`, `CheckoutFields`, resumo, Pix, cartão, consulta de CEP e acompanhamento | Checkout e pedido usam a mesma sacola por loja. Preservar validações, pagamento, atualização do pedido e recuperação. |
| Rastreador e entrada | Rotas, telas de acesso, sidebar, cabeçalho, notificações, tema, conta e esfera | As consultas e seus escopos seguem os caminhos atuais. |
| Início do Rastreador | `DashboardScreen`, publicações, filtros de esfera, barras, funil e atividade | Quatro cards sem consumidor ativo. Uma falha técnica de coleta altera o indicador público da atualização. |
| Editais | `SearchScreen`, busca, filtros responsivos, chips, sugestões, ordenação, paginação, cards e tabela | O painel responsivo já compartilha uma única árvore. Valores mínimos e máximos têm tratamento semelhante ao de Contratos. |
| Detalhe do edital | `NoticeScreen`, `NoticeDetailView`, histórico, arquivos, linha do tempo, status e observações | Mensagens da API ainda usam Pipeline. Validação de identificador varia entre acesso direto e painel. |
| Contratos a vencer | `ContractsScreen`, filtros, controles de data, paginação, indisponibilidade e lista | Mantidos filtros, data de referência, estado retido e regra de atualização do armazém. |
| Detalhe do contrato | `ContractScreen`, `ContractDetailView`, histórico, anexos de origem, aditivos, vigência e valores | Preservados download arquivado, origem oficial e distinção entre acréscimo, redução e total. |
| Concorrentes | `CompetitorsScreen`, formulário, tabela, ordenação, avisos e painel por empresa | Indicadores carregam de forma independente. Aditivos municipais distinguem parcial de sem conferência. |
| Concorrente e CNPJ | `CompetitorScreen`, `CnpjScreen`, abas de fornecedor e órgão, cobertura, atalhos e listagens | Consultas incluem a esfera. Preservadas as distinções entre cobertura e ausência de dados. |
| Buscas salvas | `SavedSearchesScreen`, formulário, prévia, alternância de avisos, exclusão e navegação | Os campos do formulário e erros de servidor têm validações próprias. A prévia usa atraso e chave de critérios. |
| Meus editais | `TrackingScreen`, quadro, tabela, menu de mover, atalho de teclado, observações e atualização otimista | A navegação usa o nome atual. A chave de preferências antiga é persistida e precisa ser preservada. |
| Documentação | `DocumentationScreen`, cofre, documentos anteriores, pessoas, sanções, formulários e ações de arquivo | Acesso a pessoas condicionado à permissão. Arquivos e metadados têm fluxos próprios de erro e disponibilidade. |
| Configurações | `SettingsModal`, Perfil, Receita, Usuários, foto, Assinatura, Notificações, Coleta e Contas habilitadas | A aba Coleta usa a permissão de Contas habilitadas, embora a API já envie uma permissão própria. |
| Rota desconhecida | `NotFoundScreen` e limites de navegação do app | Mantidos o tratamento e os links de retorno. |
| Recursos estáticos e métricas | `screenAccess`, `ConfigPanel`, perfil da API, rotas de analytics e `SiteApp` | Identificador pessoal embutido no código distribuído. Analytics do site coleta antes do aceite e envia a query da URL. |

## Escopo e impacto

- Site e UI compartilhada. Remover o conjunto anterior de 16 módulos do site, sete arquivos de mídia e respectivos créditos legados. Preservar créditos no histórico e mídia V5 publicada. Remover exportações e dependências diretas sem consumidor e atualizar as referências correspondentes no teste de fronteiras.
- Site e vitrine. Vincular os dados digitados da empresa ao CNPJ válido, respeitar consentimento da página e compartilhar o gerenciamento de foco entre os modais existentes. Manter a sacola da visita ao navegar quando a gravação persistente falhar.
- Finanças. Acrescentar ao perfil autenticado a capacidade de ver métricas já calculável pelo usuário autenticado. Usar a mesma regra no servidor para perfil e rota protegida. Da URL de métricas, persistir somente o caminho. Remover a declaração direta de `node-fetch` se o lock continuar resolvendo suas dependências transitivas.
- Licitações. Remover quatro cards órfãos com os formatadores exclusivos, apresentar só a data da última atualização no Início, usar a permissão de consulta para Coleta e atualizar os textos da API para Meus editais.
- Banco e infraestrutura. Sem mudanças de esquema, migrations, ambiente, trabalho do coletor ou armazenamento. Preservar a telemetria administrativa e contratos de resposta existentes.
- Registrar para revisão específica a equivalência de filtros monetários, validação de IDs, tratamento de erro em formulário de contato e duplicação de ordenação em escritores de manifestos. A cobertura desta auditoria é o site público e Licitações, com verificação pontual de Finanças para as métricas expostas e a vitrine.

## Estratégia de implementação

1. Confirmar ausência de usos dos módulos, mídias legadas, constantes e dependência direta antes de remover. Conservar o registro histórico no Git.
2. Centralizar a autorização de métricas na API atual, permitindo que o perfil devolva apenas uma capacidade adicional. Revisar testes e verificar o bundle sem imprimir o identificador.
3. Restringir telemetria de navegação ao consentimento analítico, tolerar armazenamento bloqueado e normalizar o caminho no serviço da API inclusive para clientes antigos.
4. Trocar os campos manuais de cadastro quando mudar a identificação da empresa. Reutilizar a lógica de foco para aviso legal e vitrine. Garantir que o carrinho em memória fique restrito à loja da visita.
5. Remover componentes mortos do Início e corrigir alerta visível, palavras da API e permissão da seção Coleta preservando chaves, rotas, consultas e telemetria.
6. Rodar os testes e builds existentes, incluindo casos novos de contexto do CNPJ, consentimento, sacola, permissão e compatibilidade do perfil. Conferir mídia ativa e build combinado e por produto com os testes dos artefatos.

## Regras de negócio e segurança

- Verificar acesso a métricas pela identidade autenticada e pelo mesmo critério de administração existente. O booleano de UI somente decide a exibição.
- Separar dados por conta, esfera e CNPJ nos fluxos existentes. A sacola de uma loja não pode aparecer em outra.
- No cadastro, dados manuais antes do primeiro CNPJ válido são aceitos. Voltar ao mesmo CNPJ após corrigir dígitos mantém o preenchimento.
- A identificação de falha de coleta continua acessível na seção administrativa.
- Preservar histórico versionado, planos ativos, arquivos de ambiente e dados persistentes.

## Validações e critérios de aceite

- Validar `npm test`, builds do frontend e `npm run typecheck` na raiz. Validar build e testes das duas APIs. Testes de banco e validação pelo navegador ficam fora desta execução.
- Verificar que o build mantém a mídia atual e deixa de carregar o conjunto anterior, que o identificador fica fora do JavaScript público e que os textos dos erros usam Meus editais.
- Reproduzir em testes a troca de CNPJ, consentimento essencial/analítico, normalização de URL, sacola sem armazenamento e permissões independentes de Coleta e Contas.
- Preservar sincronização, pagamento, regras de dados e navegação atuais.

## Riscos e observações para implementar

- Durante a publicação do perfil, o frontend exige capacidade explícita para mostrar o item de métricas. Publicar a API antes do frontend evita uma janela em que o item fica temporariamente oculto.
- O acesso ao ambiente remoto e a navegação autenticada em produção não integram a validação desta tarefa.
- Nenhuma pergunta em aberto para a implementação local autorizada. Encerrar com o resultado dos checks e o commit revisado.
