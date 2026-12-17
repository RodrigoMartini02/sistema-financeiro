# Plano — Comercial do FinGerence

## Origem

- Task de referência e checklist de execução em [.plans/tasks/comercial-orcamentos.md](tasks/comercial-orcamentos.md). Ler os dois arquivos integralmente.
- Classificação fullstack e banco de dados no produto Licitações.
- Aprovação explícita em 17/12/2026 para salvar o plano e implementar localmente as quatro etapas COM-001 a COM-004 em sequência. A autorização inclui a revisão e o commit local com /finalizar após validações bem-sucedidas. Não inclui publicação nem execução de migrações.
- Estado inicial do plano aprovado. Implementação pendente. Usar o quadro da task como registro único de progresso.

## Resumo

Permitir que a equipe comercial parta de uma ficha de cliente, escolha produtos e materiais, simule preços, negocie e emita um orçamento versionado em PDF e Word, com ou sem edital. A composição interna pode incluir vários módulos na mesma linha apresentada ao cliente. A proposta licitatória existente continua com suas próprias regras.

## Escopo

### Dentro do escopo

- COM-001 — Área Comercial, navegação, população e histórico por cliente.
- COM-002 — Produtos, serviços, funcionalidades, agrupamentos e materiais comerciais.
- COM-003 — Tabelas versionadas, faixas, fatores de escala, pacotes e simulador.
- COM-004 — Orçamentos, negociação, revisões, situação, timbrado, anexos e exportação.

### Fora do escopo

CRM e oportunidades, contratos, faturamento, Finanças, automação de envio ou assinatura, conversão automática em proposta licitatória, importação em massa, carga de dados reais e reformulação do editor. Sem alterações de infraestrutura, segredos, CI/CD ou produção.

## Leitura de contexto

Conferir AGENT.md, CLAUDE.md, a task, os manifests e o estado atual do Git antes de editar. Na revisão inicial, main incluía Clientes em d7c8ce14 e o editor A4 em f5a0b9e8. Havia alterações locais adicionais no editor, inclusive em documentFields.ts, NewDocument.tsx e DocumentsScreen.tsx. Reavaliar o diff antes de cada integração. Preservar o trabalho paralelo e evitar reformatação ampla. A presença de 0023_customers.sql no repositório não comprova aplicação em nenhum banco.

A task contém os valores de referência, fórmulas, exemplos e caminhos locais da Aether. Consultar os originais somente para leitura quando disponíveis. Usar dados fictícios equivalentes nos testes. A pasta de folders contém materiais promocionais distintos do catálogo de produtos.

## Impacto por área

### Frontend

Usar React, TypeScript, Vite e Tailwind no app de Licitações, aproveitando os controles de packages/ui/src e a identidade existente. Garantir navegação por teclado, rótulos, telas menores, tema claro e escuro e estados de carregamento, vazio e erro. Preservar links antigos. Materiais privados ficam fora de public/.

### Backend

Estender a API autenticada de Licitações. Criar operações por domínio para catálogo, materiais, tabelas, simulação, orçamento e revisões. Separar validação de entrada, cálculos, persistência e geração documental. Reutilizar a validação de acesso, o cadastro de clientes, os cálculos monetários compatíveis e os serviços de documentos.

### Banco de dados

Usar PostgreSQL e Drizzle no schema de Licitações. Preparar migrações aditivas no próximo número disponível, sem executar e sem editar migrações anteriores. Prever dados populacionais opcionais, catálogo, relações de materiais e produtos, tabelas com versões e faixas, orçamentos, revisões, itens e histórico de situação. Preservar os vínculos por conta. Avaliar índices por conta, cliente, situação, vigência e número. Garantir unicidade de número por conta e ano, inclusive em operações concorrentes. Manter códigos de produto únicos dentro da conta.

### Infra/Deploy

Reutilizar a infraestrutura privada de arquivos do produto. Não criar serviços nem gravar binários permanentes no disco do servidor ou dentro de JSON. Preparar uma lista de dependências e migrações pendentes para revisão posterior. Nenhum push ou deploy.

## Arquivos provavelmente afetados

Pontos de integração verificados. Identificar arquivos novos conforme as convenções vigentes.

- apps/tenders/web/src/TendersApp.tsx
- apps/tenders/web/src/layout/TendersSidebar.tsx
- apps/tenders/web/src/utils/navigation.ts
- apps/tenders/web/src/screens/CustomersScreen.tsx
- apps/tenders/web/src/screens/DocumentsScreen.tsx
- apps/tenders/web/src/components/documents/NewDocument.tsx
- apps/tenders/api/src/routes/index.ts
- apps/tenders/api/src/db/schema.ts
- apps/tenders/api/src/services/customerInput.ts
- apps/tenders/api/src/services/customers.ts
- apps/tenders/api/src/services/proposalPricing.ts
- apps/tenders/api/src/services/documentFields.ts
- apps/tenders/api/src/objectStorage.ts

## Estratégia de implementação

### COM-001 — Área Comercial e Clientes

1. Criar a seção Comercial com Clientes, Produtos e serviços, Materiais comerciais, Tabelas de preços e Orçamentos. Habilitar os destinos à medida que ficarem funcionais. Reutilizar a rota atual de Clientes e manter o acesso pelos fluxos existentes.
2. Acrescentar população inteira não negativa, ano de referência e fonte opcionais. Diferenciar dado ausente de zero. Preservar fichas antigas e permitir edição sem exigir população.
3. Preparar a entrada de orçamento pela ficha com cliente, unidade, setor e contato. Verificar pertença dos dados no servidor. Definir a integração do histórico e completar o fluxo com a persistência de COM-004, sem criar uma segunda ficha.
4. Validar navegação, leitura de cadastros antigos, alteração de população e isolamento. Registrar a prova de ponta a ponta do atalho como dependência de COM-004.

### COM-002 — Produtos, serviços e materiais

1. Implementar pesquisa paginada, criação, edição, arquivamento e reativação. Registrar código, nome, categoria, unidade, descrição comercial, descrição técnica, funcionalidades e produtos relacionados.
2. Distinguir mensalidade, hora, serviço único e produção. Permitir marcar o serviço como incluído na composição comercial. Separar tarifa e quantidade de horas presenciais e remotas. Permitir selecionar vários módulos para compor uma solução sem somar duas vezes.
3. Criar biblioteca de folders, apresentações, vídeos e manuais com vínculo de muitos para muitos. Permitir seleção independente no orçamento. Validar tipo, tamanho, titularidade e acesso aos arquivos. Preservar referências históricas ao arquivar ou substituir material.
4. Testar um folder em dois produtos, vários folders em um produto, agrupamento e acesso negado entre contas. Os nove módulos e os 13 folders são referências de comportamento, sem carga automática.

### COM-003 — Tabelas de preços e simulador

1. Criar tabelas por conta com nome, versão, vigência e parâmetros editáveis. Validar limites inclusivos, sobreposição, valores, fatores e seleção da versão aplicável. Criar nova versão para mudanças que afetariam uma referência já utilizada.
2. Usar as oito faixas, nove bases e fatores da task para testes. Na regra de referência, multiplicar a base individual pelo fator, arredondar ao múltiplo de R$ 50 mais próximo com empate para cima e só então aplicar 50% de acréscimo ao avulso. Somar os valores calculados por módulo. Tratar moeda com precisão decimal ou centavos e manter a API como fonte do cálculo.
3. Não cobrar novamente os itens 4.2 e 4.13 já rateados nem o apoio incluído no 4.6. Digitalização de acervo depende da produção mínima contratada. Quando faltar o volume ou a tarifa, sinalizar preço pendente. População desconhecida ou superior a 300 mil fica sob consulta na tabela de referência.
4. Para seleção parcial, sugerir valores avulsos salvo regra explícita de pacote. Permitir preço negociado preservando a referência. Evitar que o mesmo desconto seja aplicado ao grupo e aos componentes. Mostrar faixa, versão, valores por módulo, subtotal mensal, duração e total do período.
5. Validar os limites e resultados da task, inclusive pacote completo e soma dos avulsos em 15 mil habitantes. As regras comerciais são configuráveis por conta.

### COM-004 — Orçamentos, revisões e documentos

1. Criar lista pesquisável e histórico na ficha. Permitir iniciar sem edital, escolher cliente, secretaria, contato, responsável comercial, data, validade inicial editável de 60 dias, duração e tabela. Adotar numeração sequencial anual por conta. Manter o número nas revisões e identificar cada versão.
2. Oferecer linhas agrupadas ou separadas, descrição personalizável, unidade, quantidade, preço sugerido, preço negociado, desconto e total. Exibir separadamente mensalidades, implantação, conversão, treinamento, horas e produção. Distinguir cobrado, incluso sem custo adicional e apenas cotado com tarifa visível e quantidade zero. Aplicar a duração somente aos itens recorrentes. Nunca transformar preço pendente em gratuidade.
3. Recalcular no servidor e validar subtotais, total e valor por extenso. Um valor final negociado substitui a sugestão. Qualquer desconto adicional deve ser explícito e aplicado uma única vez. Impedir que alterações concorrentes sobrescrevam uma revisão silenciosamente.
4. Controlar rascunho, enviado, em negociação, aprovado, recusado e vencido. Enviado registra uma situação manual, sem disparar mensagens. Calcular vencimento pela validade sem alterar aprovações ou recusas já concluídas. Preservar histórico de alterações e permitir nova revisão sem sobrescrever a emitida.
5. Integrar ao editor atual com modelo comercial e variáveis próprias. Reutilizar timbrado, assinatura da empresa e destinatário do cliente. Separar objeto comercial das regras de declarações. Incluir apresentação, objeto, soluções, tabelas, subtotais, total por extenso, pagamento, validade e assinatura. Preservar a paginação A4, cabeçalho e rodapé.
6. Gerar prévia, PDF e Word a partir da mesma revisão. Associar os materiais selecionados como anexos identificados, sem envio automático. Preservar os dados da emissão, itens, preços, condições, referências de materiais e arquivos emitidos mesmo quando o cliente, o modelo ou a tabela mudarem.
7. Concluir o atalho e histórico de COM-001. Validar o percurso completo a partir da ficha e os quatro exemplos comerciais da task.

## Segurança, dados e multi-tenant

Derivar conta e usuário da sessão do produto. Validar permissões e escopo em cada operação, inclusive relações, relatórios, downloads e exportações. Usar chaves compostas e filtros por conta em joins. Avaliar RLS conforme a estratégia do projeto, que atualmente aplica o isolamento no servidor. Evitar expor identificadores de armazenamento, dados pessoais e comerciais em logs. Usar acesso privado de curta duração. Não acessar Finanças.

## Validações necessárias

Confirmar scripts nos manifests antes de rodar. Executar verificações focadas em cada etapa e, ao final, as aplicáveis entre npm --prefix apps/tenders/api run build, npm --prefix apps/tenders/api test, npm --prefix apps/tenders/web run typecheck, npm --prefix apps/tenders/web test, npm run build:tenders e git diff --check. Verificar que testes comuns não ativam acesso ao banco. Não executar testes que precisem de banco ou de gravações reais sem autorização específica. Preparar esses testes e informar o que ficou pendente.

## Testes recomendados

- Limites de população em 5.000, 5.001, 300.000 e 300.001 habitantes, população ausente e faixas sobrepostas. Para 15 mil habitantes, R$ 18.000 mensais no pacote, R$ 27.000 na soma dos avulsos e R$ 216.000 por 12 meses no pacote.
- Governador Celso Ramos, R$ 42.800. Açailândia, R$ 59.000. São Pedro, R$ 294.400. São Pedro IA com implantação inclusa, R$ 62.400. Usar as composições detalhadas da task.
- R$ 5.500 por 12 meses deve resultar em R$ 66.000. Conferir centavos, quantidades, desconto, horas sem consumo e duração diferente de 12 meses.
- Troca de cliente sem resíduos de contatos, tentativa de acesso cruzado, concorrência na numeração e revisão, materiais arquivados e alteração de preço após emissão.
- Prévia, PDF e Word com várias páginas, descrições extensas e totais coerentes. Regressão de propostas licitatórias, modelos e declarações sem objeto obrigatório.

## Riscos e pontos de atenção

Há alterações paralelas no editor. Não sobrescrever, reverter ou incluir trabalho alheio no commit. Conferir a base atual antes de aplicar mudanças, especialmente em arquivos compartilhados. Não copiar documentos reais para testes. Não confundir geração local de arquivos de migração com autorização para executá-los. A configuração pode apontar para produção.

## Perguntas em aberto

Nenhuma decisão comercial bloqueia o início. Premissas iniciais aprovadas incluem validade de 60 dias, sequência anual e liberdade de negociação. Confirmar posteriormente o ambiente de migração e a publicação. Não presumir que totem, painel ou consumo de IA e WhatsApp estão inclusos em toda proposta. Manter essas condições editáveis.

## Critérios de aceite

- As quatro entregas funcionam em conjunto, com acesso pela ficha do cliente, sem depender de edital.
- O simulador reproduz as oito faixas e os quatro exemplos comerciais fecham. A API valida os valores independentemente da interface.
- As versões emitidas permanecem consultáveis e os documentos refletem a mesma composição financeira e comercial.
- Clientes, declarações, propostas e editor existentes continuam compatíveis. A conta de outro usuário não obtém dados ou arquivos privados.
- Apresentar evidências das validações e distinguir testes executados, bloqueados e pendentes. Não declarar validado o que depende de banco ou ambiente indisponível.

## Instruções para /implementar

Executar COM-001, COM-002, COM-003 e COM-004 nessa ordem, uma por vez, sem nova aprovação entre etapas já aprovadas. Atualizar o checklist e o quadro da task com resultados, validações e próximo passo. Registrar dependências entre etapas e voltar a elas antes de fechar o trabalho. Se ocorrer interrupção, conferir o estado real e retomar a primeira pendência. Se surgir bloqueio, continuar o trabalho independente autorizado, sem simular sucesso nem ampliar o escopo.

Seguir /implementar sem commit. Ao concluir as quatro etapas, usar /finalizar para revisar o diff, repetir verificações e criar o commit local somente se as validações passarem e o escopo estiver isolado. Seguir a skill caso haja falhas. Não executar migrações, seeds, alterações em .env, mudanças no banco, push, merge ou deploy. Encerrar com resumo por etapa, arquivos relevantes, testes, pendências, riscos e hash do commit se criado.
