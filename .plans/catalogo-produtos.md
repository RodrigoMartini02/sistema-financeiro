# Plano de simplificação do catálogo de Produtos

## Origem

- Rodrigo definiu em 17/12/2026 que Produtos representa o catálogo da empresa. A ficha reúne nome, descrição e materiais. O código comercial foi dispensado, inclusive a geração automática.
- A solicitação atual revisa o cadastro previsto em COM-002 de `.plans/tasks/comercial-orcamentos.md`. O checklist anterior permanece intacto.
- Classificação **fullstack e banco de dados**, no produto Licitações.
- Aprovação recebida para salvar somente este plano de Produtos. A adaptação de Tabelas de preços fica pendente para outra etapa. Implementação, execução de migrações e publicação não foram autorizadas.

## Resumo

A pessoa abre **Produtos**, escolhe **Adicionar produto**, informa o nome, descreve a solução e anexa os materiais que quiser. Salva uma única ficha. Para criar um produto parecido, usa **Clonar** na lista. A proposta é exigir somente o nome.

## Escopo

### Dentro do escopo

- Renomear **Produtos e serviços** para **Produtos**. Remover a entrada e a tela independente de **Materiais comerciais**. Redirecionar o endereço antigo de materiais para a lista de produtos.
- Seguir o cadastro de Clientes. Lista com busca por nome, arquivados, paginação, coluna Produto, quantidade de materiais e ação Clonar. Abrir a ficha pela linha inteira. Preservar busca, página, foco e posição ao voltar.
- Exibir a seta de retorno à esquerda e uma ficha única com **Nome**, **Descrição**, **Materiais** e **Salvar**. Arquivar ou reativar na edição. Sem abas, seções recolhíveis ou seletores permanentemente abertos.
- Retirar da ficha código, categoria, cobrança, unidade, tipo de serviço, indicação de rateio, descrição técnica separada, funcionalidades separadas e produtos relacionados. Não gerar códigos ou sequências. Manter o identificador interno de cada registro.
- Em **Anexar**, abrir diretamente o seletor nativo do computador. Mostrar nome, tamanho e ações de abrir quando compatível, baixar e desvincular na grade após a seleção. Sem modal intermediário, busca ou opção de reutilizar na ficha, conforme a orientação final de Rodrigo.
- Limpar referências exclusivas da tela substituída. Preservar os recursos compartilhados em uso e os dados cadastrados.

### Fora do escopo

- Adaptar Tabelas de preços ou definir cobrança, serviços associados, tarifas, unidades, isenções, rateio e regras de pacote. Também ficam fora simulador, reformulação de orçamentos, modelos, editor, gestão de contratos e alterações em Clientes.
- Reescrever tabelas vigentes, revisões anteriores, documentos emitidos, arquivos reais ou registros da Aether. Não importar catálogos, apagar dados, alterar configurações ou publicar.
- A revisão em celular permanece para outra etapa, conforme orientação de Rodrigo.

## Leitura de contexto

Foram revisados `AGENT.md`, `CLAUDE.md`, a tarefa comercial, o fluxo de Clientes e o código de catálogo, anexos, preços e orçamentos de Licitações. A unidade E não estava disponível nesta sessão. O planejamento usa a tarefa como referência para o caso de um folder compartilhado por vários produtos. Nenhum arquivo real é necessário para os testes propostos.

O cadastro atual exige código e categoria. A aplicação também lê dados de cobrança da ficha. Os vínculos de materiais usam os identificadores internos de produto, material e conta. Uma versão da tabela de preços guarda uma cópia dos produtos. A emissão usa a versão selecionada e preserva a revisão do orçamento.

## Impacto por área

### Frontend

Concentrar a edição e os anexos em Produtos. Reutilizar os controles e o comportamento de lista existentes. Manter Salvar como ação principal. Explicar falhas junto ao campo ou arquivo afetado, sem limpar o restante do formulário.

### Backend

Separar os dados aceitos do catálogo dos dados antigos usados pelos cálculos. Validar nome, descrição, revisão e materiais no servidor. Na edição, preservar os campos antigos omitidos pela nova interface. Consultar materiais em lote e conferir a conta antes de vincular, abrir, baixar ou copiar vínculos.

### Banco de dados

A migração existente `0024_commercial_catalog.sql` exige código e impõe unicidade por conta. Planejar uma nova migração para permitir código nulo mantendo os valores antigos e sua unicidade quando presentes. A chave interna continua sendo o identificador do produto dentro da conta. Não alterar migrações anteriores, criar código fictício ou converter registros em massa. A estrutura atual de vínculos já permite compartilhar arquivos.

### Infra/Deploy

Reutilizar o armazenamento privado de Licitações. Não criar serviços nem alterar o Render, o ambiente ou os segredos. Qualquer aplicação de migração ou publicação futura depende de autorização específica e da conferência da compatibilidade com preços.

## Arquivos provavelmente afetados

| Área | Arquivos verificados | Finalidade |
|---|---|---|
| Navegação em `apps/tenders/web/src` | `TendersApp.tsx`, `layout/TendersSidebar.tsx`, `utils/navigation.ts` | Nome do menu, retirada da tela e redirecionamento |
| Telas em `apps/tenders/web/src/screens` | `ProductsScreen.tsx`, `MaterialsScreen.tsx` | Ficha única, lista e retirada da tela independente |
| Componentes em `apps/tenders/web/src` | `components/commercial/Catalog.tsx`, `components/commercial/Kit.tsx`, `services/commercial.ts` | Reutilização dos controles, anexos e acesso à API |
| API em `apps/tenders/api/src` | `routes/commercial.ts`, `services/commercialInput.ts`, `services/commercialCatalog.ts`, `services/commercialFiles.ts` | Contrato do catálogo, preservação de fichas e arquivos privados |
| Persistência em `apps/tenders/api` | `src/db/schema.ts`, `migrations/` | Código opcional em nova migração a preparar |
| Testes em `apps/tenders/api/src/services` | `commercialCatalog.test.ts`, `commercialCatalog.db.test.ts`, `commercialAccess.test.ts` | Cobertura do catálogo, upload e isolamento |

Referências visuais verificadas em `CustomersScreen.tsx`, `CustomerList.tsx`, `ListView.tsx`, `listActions.ts` e `packages/ui/src/components/button.tsx`. Não há previsão de alterar a interface comum, os arquivos de `public/`, o site ou Finanças.

## Estratégia de implementação

1. **Preservar o catálogo existente.** Cobrir fichas antigas e novas com dados fictícios. Permitir novos registros sem código comercial. Preservar código, dados técnicos, funcionalidades, vínculos e parâmetros de cobrança antigos ao editar nome ou descrição. Não incluir automaticamente anotações técnicas internas em textos comerciais.
2. **Simplificar a navegação e a ficha.** Aplicar o padrão de Clientes. Clonar em novo registro com nome em branco, descrição e referências dos materiais ativos. Permitir retirar anexos da cópia. Não copiar código, histórico, arquivamento, identificador ou revisões da origem. Cancelar antes de salvar não cria produto.
3. **Incorporar materiais.** Usar o nome do arquivo sem pedir outro título. Identificar o formato pelo conteúdo validado. Um PDF pode ser manual, folder ou apresentação, portanto não exigir nem adivinhar sua finalidade. Manter as classificações antigas. Preservar os arquivos anteriores, o acesso aos já vinculados e a seleção de materiais em Orçamentos.
4. **Proteger compartilhamento e histórico.** Desvincular remove somente a associação com a ficha atual. Para trocar o arquivo de uma ficha, vincular a nova versão sem substituir o arquivo dos demais produtos. Tratar cancelamento, erro parcial e nova tentativa sem duplicar vínculos nem deixar uploads temporários abandonados.
5. **Revisar dependências e limpar.** Remover a tela antiga, os controles e as consultas que perderam o único uso. Verificar usos compartilhados antes de remover qualquer seletor ou serviço. Manter o acesso aos materiais utilizados por Orçamentos. Validar cada etapa antes de avançar.

## Segurança, dados e multi-tenant

- Usar Drizzle e a conta derivada da sessão autorizada em todas as leituras, gravações, associações, cópias e downloads. Rejeitar identificadores de outra conta.
- Preservar a conferência de revisão para evitar que uma aba antiga sobrescreva alterações. Evitar criar duplicatas acidentais ao salvar duas vezes. Não impor nova unicidade por nome sem avaliar homônimos e registros existentes.
- Manter arquivos privados no R2, com links assinados de curta duração. Validar conteúdo, extensão, limites e nome seguro. Manter os formatos atuais de PDF, JPG, PNG, DOCX e PPTX até 10 MB e MP4 até 25 MB por arquivo. Respeitar os limites da requisição e de 100 vínculos.
- O isolamento atual é feito pela aplicação. Avaliar RLS na revisão do esquema. Tornar o código opcional não muda o proprietário dos dados nem exige novas tabelas. Preservar as chaves compostas e os filtros por conta.

## Validações necessárias

- Executar tipos e testes da raiz, compilação e testes da API de Licitações, builds geral, principal e de Licitações e a verificação de distribuição após os builds. Conferir o diff e excluir alterações de outros trabalhos.
- Usar armazenamento simulado e navegador isolado em desktop nos temas claro e escuro. Testar banco somente em PostgreSQL descartável confirmado e com autorização específica para migrações. Não usar dados reais.
- Validar que as tabelas existentes continuam legíveis e os totais de referência continuam iguais. Conferir anexos, prévia, PDF e Word de uma revisão anterior com dados de teste.

## Testes recomendados

- Cadastrar pelo nome, salvar sem anexo, editar descrição longa, clonar, arquivar, reativar, buscar, paginar e voltar. Conferir teclado, foco visível, clique fora do texto e independência do botão Clonar.
- Vincular o mesmo folder a dois produtos, removê-lo de um e conferir o outro e uma revisão de orçamento. Testar arquivo desvinculado, arquivado, inválido ou grande demais, falha de armazenamento e nova tentativa.
- Criar duas fichas sem código na mesma conta, editar uma ficha antiga sem perder dados, testar conflito de revisão e tentar acessar produto ou arquivo com outra conta.
- Verificar seleção de produtos antigos, horas, produção, mensalidade e itens já rateados. Usar os quatro totais da tarefa comercial como referência de regressão.

## Riscos e pontos de atenção

**Pendência separada de preços.** Hoje `PriceForm.tsx`, `commercialPrices.ts` e `commercialPricing.ts` leem cobrança e unidade da ficha. O seletor e `QuoteItems.tsx` ainda exibem código. Um produto novo sem esses dados não está automaticamente pronto para cotação. A adaptação de preços não integra este plano. Não preencher lacunas com mensalidade, unidade, gratuidade ou valores inventados. Antes de liberar o catálogo, verificar se os consumidores existentes aceitam a nova estrutura sem erro. Se houver incompatibilidade, registrar a dependência e manter a publicação pendente.

As cópias existentes de produtos em tabelas e orçamentos devem permanecer intactas. A atualização de textos e de anexos sugeridos em versões futuras será discutida na etapa de preços. O plano não altera a composição de propostas.

## Perguntas em aberto

- Na etapa futura de Tabelas de preços, em que momento serão definidos cobrança, unidade e rateio dos novos produtos e como serão incorporadas atualizações do catálogo?
- Para o catálogo, a proposta é exigir apenas nome e reaproveitar os vínculos ativos ao clonar. Registrar eventual ajuste dessas escolhas antes de implementar.

## Critérios de aceite

- [x] Produtos é a única entrada de catálogo no menu. O endereço antigo de Materiais continua navegável por redirecionamento.
- [x] A ficha mostra apenas Nome, Descrição e Materiais, sem código manual ou automático.
- [x] A lista segue o padrão de Clientes e preserva o contexto. Clonar cria uma ficha independente.
- [x] Anexar abre direto o seletor de arquivos, sem cadastro separado nem busca na ficha. Desvincular não altera outros produtos, arquivos compartilhados ou orçamentos anteriores.
- [x] Dados anteriores e limites entre contas permanecem preservados. Testes e dependências de preços estão documentados.

## Instruções para /implementar

Implementação local solicitada em 17/12/2026 com `/implementar`. Rodrigo autorizou testar migrações exclusivamente em PostgreSQL descartável com dados fictícios e armazenamento simulado. Trabalhar apenas no escopo de Produtos e materiais vinculados, preservar alterações paralelas e atualizar este checklist com evidências de cada etapa. Não modificar o checklist comercial anterior. Manter a adaptação de preços como pendência separada. Não executar migrações, alterar dados reais, modificar o ambiente, criar commits ou publicar com base na aprovação deste plano.

## Progresso da implementação local em 17/12/2026

- [x] Etapa 1. No PostgreSQL 18 descartável em loopback, o teste criou a estrutura até 0027, inseriu uma ficha fictícia arquivada e comparou todos os campos antes e depois da 0028. A ficha permaneceu idêntica, o código duplicado foi rejeitado e dois produtos puderam ser criados sem código. As chaves compostas e a separação por conta na aplicação continuam em vigor, sem alteração em RLS ou permissões.
- [x] API do catálogo. Compilação aprovada e 21 testes comerciais passaram com PostgreSQL descartável e armazenamento em memória. A seleção para preços continua limitada a fichas com parâmetros anteriores. Conferidos os quatro totais de referência, histórico de orçamento, vínculo compartilhado, acesso de outra conta, concorrência e falha parcial com nova tentativa.

- [x] Etapa 2. Acesso antigo redireciona para Produtos. Em desktop, conferidos busca, segunda página, tecla Enter, Espaço, clique fora do texto, retorno, posição, foco e botão de clone independente. A ficha exige nome e começa sem código. O clone preservou descrição e referência ao mesmo anexo.
- [x] Etapas 3 e 4. Teste no Chrome com a API do catálogo, PostgreSQL descartável e armazenamento simulado. Cancelar antes de salvar não gravou arquivos. Upload inválido manteve a ficha. A primeira execução detectou uma gravação duplicada por clique duplo. Após a trava síncrona, o mesmo teste gerou uma única gravação. Prévia de imagem, download idêntico ao original, desvinculação, arquivar e reativar passaram.

- Ajuste solicitado por Rodrigo na revisão. Removidos o modal intermediário e a ação de reutilizar arquivo. A ficha não consulta a biblioteca de materiais. O vínculo de uma cópia continua apontando para o mesmo arquivo e desvincular não apaga arquivos utilizados por outros registros.

- [x] Etapa 5. No Chrome isolado em desktop, temas claro e escuro, o clique em Anexar abriu diretamente o seletor de múltiplos arquivos. Sem consulta à biblioteca na ficha. Verificados PDF, JPG, PNG, DOCX, PPTX e MP4, incluindo prévia de PDF, imagens e vídeo. Conferidos a seleção de itens antigos no simulador, a emissão de PDF e Word de teste e o download dos arquivos e anexo arquivado em revisão anterior simulada. A edição de um orçamento real e a revisão em celular ficaram fora do teste.
- [x] Validações. Tipos da raiz e API aprovados, 708 testes na raiz, 863 testes da API e 384 no banco descartável passaram. Sem falhas. O ensaio de volume opcional e quatro casos de banco sem os respectivos pré-requisitos foram pulados. Builds geral, principal, Licitações e três verificações de distribuição aprovados. O Vite apontou pacotes grandes. Não existe script de lint na raiz ou em Licitações.
- [x] Auditoria de Produtos e anexos em aberto, sem o checklist paralelo. Um achado confirmado em `apps/tenders/web/src/services/commercial.ts` e nenhum suspeito. Após autorização, removida a reexportação de FileInfo e mantidos Product e ProductSummary internos ao módulo. Tipos, 295 testes web de Licitações, build do produto e três testes da distribuição passaram de novo. Rodrigo autorizou o commit local desta etapa, sem publicação.
- Pendente a adaptação de preços dos produtos novos. A 0028 foi testada apenas no ambiente descartável. Uma futura publicação precisa considerar as abas antigas, que ainda enviam o formato anterior, e a migração antes das gravações pelo novo formulário.
