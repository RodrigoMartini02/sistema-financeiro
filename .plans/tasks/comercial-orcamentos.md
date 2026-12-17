# Task — Comercial do FinGerence, do catálogo ao orçamento

## Contexto

A Aether vende soluções para municípios. Uma proposta pode combinar vários módulos em uma linha, ter implantação inclusa ou cobrada à parte e apresentar horas técnicas opcionais. O FinGerence Licitações já tem Clientes, propostas de licitação e editor de documentos. Conferir o estado atual do repositório antes de trabalhar, inclusive alterações simultâneas no editor.

## Problema

Hoje há cálculos e textos repetidos em arquivos separados. Um orçamento antigo indica R$ 5.500 por 12 meses e total de R$ 64.800, quando a multiplicação resulta em R$ 66.000. Preço, total numérico e valor por extenso precisam ter a mesma origem. Um folder divulga uma solução e pode abranger vários produtos.

## Objetivo

Permitir emitir e revisar um orçamento comercial sem depender de edital, com preços sugeridos, negociação, anexos e histórico por cliente. Manter o fluxo de licitação existente.

## Escopo

### Dentro do escopo

Uma única fila, com uma etapa ativa por vez. Os itens abaixo descrevem resultados esperados. Após aprovação do plano integrado, concluir e validar cada etapa antes de passar à seguinte. Não pedir nova aprovação entre etapas já cobertas, salvo exigência do projeto ou mudança de escopo.

- [x] **COM-001 — Área Comercial e Clientes.** Dar acesso a Clientes, Produtos e serviços, Materiais comerciais, Tabelas de preços e Orçamentos. Reutilizar cadastro, entidade principal, setor e contato. Registrar população do município com ano e fonte quando disponíveis. Permitir iniciar orçamento pela ficha do cliente sem edital. Aceite quando o mesmo cadastro puder ser usado nos dois fluxos e clientes de outra conta permanecerem inacessíveis.
- [x] **COM-002 — Catálogo e materiais.** Cadastrar, pesquisar, editar e arquivar produtos e serviços com código, nome, categoria, unidade, descrição comercial, descrição técnica e funcionalidades. Distinguir mensalidade, serviço único, hora e produção. Associar vários folders, apresentações, vídeos ou manuais a vários produtos. Permitir selecionar os materiais de cada orçamento. Aceite quando for possível associar um mesmo folder a dois produtos, agrupar módulos e preservar o histórico após arquivamento.
- [x] **COM-003 — Tabelas e simulador.** Configurar versões, vigência, faixas sem sobreposição, fatores, arredondamento, preço avulso e preço de pacote. Simular população e duração, exibindo faixa, preço de cada módulo, mensalidade e total do período. Guardar a versão de referência. Aceite quando os exemplos de cálculo abaixo forem reproduzidos, inclusive limites das faixas e casos sob consulta.
- [x] **COM-004 — Orçamento e documentos.** Selecionar cliente, destinatário, itens agrupados ou separados, duração, serviços, preços negociados, descontos, validade e condições comerciais. Separar preço de referência e preço final. Distinguir serviço incluso, cobrado e apenas cotado. Permitir versões, pesquisa e histórico por cliente com estados de rascunho, enviado, em negociação, aprovado, recusado e vencido. Gerar prévia, PDF e Word pelo editor existente. Aceite quando os exemplos comerciais abaixo fecharem e uma nova versão preservar integralmente a anterior.

### Fora do escopo inicial

CRM, automação de envio, assinatura digital, faturamento, integração com Finanças, conversão automática em proposta licitatória, cadastro de dados reais em lote, redesenho do editor e publicação.

## Referências comerciais

Consultar os arquivos locais em modo leitura. Se indisponíveis, usar os exemplos desta task e registrar o que ficou sem conferência. Não incorporar originais, dados pessoais ou informações bancárias ao repositório.

- E:\AETHER\Tabela de preço\tabela de preço.xlsx — abas Premissas, Tabela de Preços, Simulação TR e Referências de Mercado.
- E:\AETHER\Produtos\flders — 13 folders. Não criar um produto para cada imagem.
- E:\AETHER\Clientes\Governador Celso Ramos - SC\orçamento novo.docx — referência principal de estrutura e agrupamento.
- E:\AETHER\Clientes\Açailancia\orçamento novo.docx — horas apenas cotadas.
- E:\AETHER\Clientes\São Pedro de Alcântara - SC\cotação\orçamento SPMA.docx — duas mensalidades e serviços.
- E:\AETHER\Clientes\São Pedro de Alcântara - SC\Orçamentos 2026\Proposta_Sao_Pedro_IA.docx — implantação inclusa.

### Premissas de referência para COM-002 e COM-003

Valores mensais em reais por módulo no pacote, na faixa de 5.001 a 10.000 habitantes. São exemplos para validação e configuração por conta. Evitar preços fixos globais.

| Item TR | Módulo | Categoria | Base |
|---|---|---|---:|
| 4.3 | Protocolo e Processo Eletrônico | Principal | 1.700 |
| 4.4 | Licenciamento | Principal | 2.500 |
| 4.5 | Fiscalização | Principal | 2.500 |
| 4.6 | Regularização Fiscal | Principal | 4.200 |
| 4.7 | Atualização Cadastral | Apoio | 650 |
| 4.8 | Domicílio Tributário Eletrônico | Apoio | 400 |
| 4.9 | Autoatendimento – Gestão de Senhas | Apoio | 300 |
| 4.10 | Dashboard Gerencial (BI) | Apoio | 800 |
| 4.11 | Gestão Eletrônica de Documentos (GED) | Apoio | 800 |

Os itens 4.2 e 4.13 já estão rateados nos quatro principais. O apoio especializado à cobrança integra o 4.6. Evitar cobrança duplicada. O 4.12, Digitalização de Acervo, depende da produção mínima contratada. Não aplicar fator populacional. Tratar condições sobre IA, WhatsApp, totem e painel conforme cada proposta.

| Habitantes | Fator | Pacote mensal completo em R$ |
|---|---:|---:|
| 0–5.000 | 0,8 | 11.050 |
| 5.001–10.000 | 1 | 13.850 |
| 10.001–20.000 | 1,3 | 18.000 |
| 20.001–30.000 | 1,6 | 22.200 |
| 30.001–50.000 | 1,9 | 26.300 |
| 50.001–100.000 | 2,5 | 34.650 |
| 100.001–200.000 | 3 | 41.550 |
| 200.001–300.000 | 3,5 | 48.500 |

Multiplicar a base pelo fator e arredondar cada módulo ao múltiplo de R$ 50 mais próximo, com empate para cima. Depois, aplicar acréscimo de 50% ao avulso. Somar os itens já calculados. População desconhecida ou acima de 300 mil exige consulta. Não assumir a menor ou a maior faixa. Para pacote parcial, não conceder automaticamente o preço do pacote completo sem regra aprovada.

### Estrutura de referência para COM-004

Órgão e unidade solicitante, apresentação da empresa, objeto da proposta, descrição das soluções, tabela de sistemas continuados, tabela de serviços, subtotais, total do período e por extenso, condições de pagamento, validade e assinatura. Colunas de item, descrição, unidade, quantidade, valor unitário e global. Permitir validade editável, com referência de 60 dias. Não tornar objeto obrigatório em declarações. Manter assinatura da empresa e destinatário separados. A escolha de materiais não deve enviar mensagens ao cliente.

## Impacto previsto

### Frontend

Navegação comercial, ficha de cliente, catálogo, materiais, simulador, histórico e integração com os modelos, timbrados e exportações existentes.

### Backend

Autorizar por conta, validar preços, quantidades, revisões, vínculos e arquivos. Recalcular totais no servidor com precisão monetária. Preservar os dados e condições da versão emitida.

### Banco de dados

Avaliar estruturas do produto Licitações, vínculos, índices, histórico e necessidade de RLS. Verificar migrações existentes de Clientes sem assumir aplicação. Propor mudanças aditivas e revisáveis.

### Infra/Deploy

Reutilizar armazenamento privado do produto para materiais e documentos. Não criar serviço externo nesta etapa.

## Segurança e dados

Derivar a conta da sessão autorizada. Validar permissões em leitura, alterações, anexos, exportação e histórico. Usar Drizzle e testar acesso cruzado entre contas. Não tocar em Finanças, .env, segredos, dados reais ou arquivos de outros trabalhos. Não executar migrações, importar dados reais, fazer push ou publicar sem autorização específica.

## Arquivos provavelmente afetados

- apps/tenders/web/src/layout/TendersSidebar.tsx
- apps/tenders/web/src/utils/navigation.ts
- apps/tenders/web/src/TendersApp.tsx
- apps/tenders/web/src/screens/CustomersScreen.tsx
- apps/tenders/web/src/screens/DocumentsScreen.tsx
- apps/tenders/web/src/components/documents/NewDocument.tsx
- apps/tenders/api/src/routes/index.ts
- apps/tenders/api/src/db/schema.ts
- apps/tenders/api/src/services/customers.ts
- apps/tenders/api/src/services/proposalPricing.ts
- apps/tenders/api/src/services/documentFields.ts
- apps/tenders/api/src/objectStorage.ts

## Critérios de aceite

Além dos critérios por etapa, demonstrar com testes reproduzíveis e dados fictícios equivalentes aos exemplos abaixo.

- Para 15 mil habitantes, pacote mensal de R$ 18.000, soma avulsa de R$ 27.000 e pacote de 12 meses de R$ 216.000. Testar também 5.000, 5.001, 300.000, 300.001 e população ausente.
- Governador Celso Ramos — 12 × 2.500 + 5.000 + 30 × 160 + 20 × 150 = R$ 42.800. Mostrar vários módulos em uma linha de preço negociado.
- Açailândia — 12 × 4.500 + 5.000 = R$ 59.000. Horas com quantidade zero exibem tarifa e não aumentam o total.
- São Pedro — 12 × (5.500 + 14.500) + 30.000 + 50 × 200 + 80 × 180 = R$ 294.400.
- São Pedro IA — 12 × 5.200 = R$ 62.400. Implantação identificada como inclusa, sem cobrança adicional.
- Conferir que o valor por extenso acompanha o total, inclusive centavos. Prévia, PDF e Word devem refletir a mesma versão. Alterar cliente, preços ou catálogo depois da emissão não pode reescrever o histórico.
- Comprovar que outra conta não acessa orçamento, produtos, materiais ou arquivos por troca de identificador. Verificar regressões em Clientes, declarações e propostas de licitações.

## Perguntas para o planejamento

- Quais componentes atuais podem atender o Comercial sem duplicar cadastros ou alterar o comportamento das licitações?
- Como definir pacotes parciais, descontos e preço negociado sem aplicar o mesmo benefício duas vezes?
- Como identificar versões, validade, vigência e a regra de cobrança de produção mínima?

## Instruções para /planejar

Ler AGENT.md, CLAUDE.md e esta task. Conferir o repositório atual e os arquivos citados. Apresentar um único plano integrado cobrindo as quatro entregas, com decisões pendentes agrupadas e critérios de teste. Aguardar aprovação explícita antes de salvar o plano em .plans/ e iniciar /implementar. A criação desta task não autoriza código. Não assumir staging ou PR.

## Continuidade após aprovação

Durante /implementar, trabalhar em uma etapa por vez. Marcar a caixa somente após verificar o aceite. Registrar no quadro o que foi concluído, os testes executados, o que não foi validado e o próximo passo. Se houver interrupção, conferir o estado real do projeto e retomar a primeira etapa incompleta. Se surgir bloqueio, avançar nas verificações independentes permitidas e registrar a dependência, sem presumir aprovação. Ao final, seguir /finalizar e informar pendências antes de qualquer publicação.

| Etapa | Estado inicial | Evidências, pendências e próximo passo |
|---|---|---|
| COM-001 | Concluída localmente | População opcional, ano e fonte no perfil existente. 281 testes web e 843 API na etapa. Integração validada na COM-004 pelo atalho da ficha, setor, contato, população e histórico sem edital. Troca de IDs verificada com driver simulado. PostgreSQL pendente. |
| COM-002 | Concluída localmente | 0024 preparada. 281 testes web e 846 API na etapa. Tipos, builds, diff e Chromium com um folder em dois produtos. COM-004 confirmou anexo identificado e módulo agrupado. R2 e banco reais pendentes. |
| COM-003 | Validada localmente | Migration 0025 preparada. 281 testes web, 850 API aprovados e 1 ignorado, tipos, builds e diff OK. Oito faixas, versão, arredondamento e totais da task conferidos. Chromium com simulação, sob consulta, avulso e versão nova. Persistência real pendente. |
| COM-004 | Concluída localmente | 0026 preparada. Quatro totais conferidos. Chromium em desktop e celular com API e armazenamento simulados. Ficha, agrupamento, anexo, prévia A4, emissão, download e duas revisões conferidos. Na finalização passaram 859 testes da API, 1 ignorado, e 695 na raiz, incluindo 282 web de Licitações. Tipos, builds, diff e sintaxe dos três SQL conferidos. Próxima validação com PostgreSQL e R2 isolados, mediante autorização. Evidências em [Comercial](../../docs/licitacoes-comercial.md). |
