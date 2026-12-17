# Task — Clientes, editais e variáveis no Fin-Gerence Licitações

## Contexto
O editor já usa dados da empresa licitante e do edital. A Aether precisa reutilizar também os dados do órgão comprador, inclusive em futuros orçamentos sem edital. O catálogo de editais é compartilhado e os dados comerciais são privados de cada conta.

## Problema
O preenchimento repetido de órgão e destinatário gera divergências. Modelos com prefixo fixo de prefeitura também podem duplicar o nome do órgão ou identificar incorretamente câmaras e fundações.

## Objetivo
Cadastrar o cliente uma vez, associar seus editais e gerar documentos com os dados corretos da empresa e do destinatário.

## Escopo
### Dentro do escopo
- Tela Clientes com pesquisa, filtros, cadastro, edição, arquivamento e reativação. Incluir razão social, nome fantasia, tipo de entidade, CNPJ, endereço completo, telefone, e-mail, site, setores e contatos com função.
- Permitir consulta por CNPJ e revisão antes de salvar. Manter clientes com CNPJs distintos independentes e permitir indicar a entidade principal.
- Vincular editais a partir do cliente ou do edital. Mostrar histórico dos editais e documentos vinculados. Tratar CNPJ ausente ou divergente sem associação automática indevida.
- Selecionar cliente, edital quando aplicável, modelo e signatário. Resolver variáveis de cliente, licitação e empresa separadamente. Oferecer seleção de setor e contato quando necessário.
- Manter as variáveis dos modelos antigos, a prévia sem gravação de dados de teste e os documentos emitidos. Não reintroduzir objeto obrigatório em declarações.
- Prever documentos vinculados apenas ao cliente para permitir orçamentos em etapa posterior.

### Fora do escopo inicial
Catálogo de produtos e serviços, cálculos e emissão de orçamentos, conversão em proposta, automação de pacotes de habilitação, alterações de paginação e integração com Finanças.

## Impacto previsto
### Frontend
Menu e tela de clientes, detalhes de edital, seleção e preenchimento no editor. Reutilizar componentes visuais existentes.
### Backend
Cadastro e contatos por conta, vínculos, busca paginada, consulta cadastral e validação de documentos.
### Banco de dados
Estruturas privadas do produto Licitações e índices de unicidade por conta. Avaliar RLS. Preservar o catálogo compartilhado.
### Infra/Deploy
Sem serviço novo previsto. Não executar migrações nem publicar sem autorização específica.

## Segurança e dados
Validar conta e permissões no servidor, inclusive em consultas, vínculos, geração e exportação. Limitar dados pessoais ao necessário. Não alterar arquivos de ambiente nem acessar dados de Finanças.

## Arquivos provavelmente afetados
- apps/tenders/web/src/TendersApp.tsx
- apps/tenders/web/src/layout/TendersSidebar.tsx
- apps/tenders/web/src/components/documents/NewDocument.tsx
- apps/tenders/web/src/components/documents/WritingEditor.tsx
- apps/tenders/web/src/components/documents/variables.ts
- apps/tenders/api/src/db/schema.ts
- apps/tenders/api/src/services/companyLookup.ts
- apps/tenders/api/src/services/documentInput.ts
- apps/tenders/api/src/services/documentStudio.ts

## Critérios de aceite
- Duas contas podem cadastrar o mesmo CNPJ sem compartilhar contatos ou vínculos. Dentro da mesma conta, um CNPJ identifica uma ficha, com múltiplos setores.
- Um cliente pode ter vários editais. Vincular, corrigir ou desfazer um vínculo não altera nem exclui o edital do catálogo.
- A seleção de um edital preenche os dados disponíveis e limita edições manuais a campos que realmente precisam de informação. A troca de cliente descarta dados incompatíveis.
- O nome do órgão aparece uma única vez. A empresa licitante continua identificada na assinatura.
- Um documento sem edital pode usar variáveis do cliente. A prévia não fixa dados de teste no modelo. Emissões anteriores permanecem inalteradas.
- Falha de consulta externa não impede cadastro manual. Usuários sem permissão não podem consultar ou alterar registros de outra conta.

## Perguntas para o planejamento
- Como reutilizar os dados cadastrais e os vínculos existentes mantendo a separação entre catálogo público e histórico privado?
- Como evitar conflitos com as mudanças em curso no editor e preservar modelos existentes?

## Instruções para /planejar
Usar esta tarefa como entrada. Ler AGENT.md e CLAUDE.md, conferir caminhos e mudanças locais, apresentar plano preliminar e obter aprovação antes de gravá-lo em .plans/. Não implementar nesta etapa. Não assumir PR ou staging.