# Comercial de Licitações

## Fluxo

1. Na ficha de Clientes, preencha a população, o ano e a fonte se disponíveis. Zero é uma população válida. Deixe o campo vazio em caso de dúvida.
2. Em Materiais comerciais, cadastre os arquivos privados. Um folder pode servir a vários produtos. O limite é de 10 MB por arquivo ou 25 MB para vídeo MP4.
3. Em Produtos e serviços, defina código, unidade, descrição, funcionalidades, cobrança, vínculos e materiais. Identifique os itens já rateados como inclusos para evitar duplicidade.
4. Cadastre uma tabela da conta com vigência, faixas, bases, tarifas, arredondamento e acréscimo. O simulador aceita a população e a duração. Uma mudança na tabela cria nova versão com cópia dos produtos. Na mesma data, prevalece a maior versão vigente.
5. Inicie o orçamento na ficha ou em Orçamentos. Selecione setor, contato e, quando aplicável, unidade vinculada. O edital é opcional. Escolha a tabela vigente. A composição admite módulos mensais separados ou agrupados. Os serviços e as duas modalidades de hora têm linhas próprias.
6. Informe objeto e pagamento, revise as condições e selecione anexos. Cada salvamento cria uma revisão. Uma revisão pendente pode ser salva e precisa de correção antes da emissão.
7. Confira a prévia A4 e emita PDF e Word. Baixe os arquivos e os anexos separadamente. A situação de enviado é manual. Nenhuma mensagem sai do sistema. Use nova revisão para retomar uma oferta encerrada.

## Cálculo e histórico

A API usa centavos, fatores em décimos de milésimo e percentuais em pontos-base. Primeiro arredonda cada módulo ao múltiplo configurado, com empate para cima. Aplica o acréscimo avulso depois do arredondamento. Uma seleção parcial recebe preço avulso por padrão. A tabela pode autorizar preço de pacote parcial.

Um preço negociado substitui a referência da linha. O desconto explícito incide uma vez sobre o produto do preço pela quantidade. O subtotal mensal arredondado é multiplicado pela duração. Produção exige volume mínimo e tarifa sem escala populacional. Horas apenas cotadas têm quantidade zero e tarifa visível. Ausência de faixa ou valor exige consulta ou preço negociado.

A primeira gravação reserva o próximo número do ano da proposta em uma transação por conta. A revisão mantém esse número e o ano original. Cada gravação, emissão e mudança de situação avança um contador, usado para rejeitar alterações concorrentes. A validade inclui a data final, calculada a partir da data da oferta. O vencimento considera o dia de Brasília e preserva aprovações e recusas.

O conteúdo de cada revisão reúne a entrada original, os itens calculados, as variáveis resolvidas do cliente e da empresa, o timbrado personalizado, a versão da tabela e os metadados dos anexos. O modelo comercial reutiliza a paginação e os exportadores do editor. O navegador produz os dois arquivos a partir da mesma prévia. A API recalcula os preços e confere a revisão, o formato e os limites dos arquivos. Ela não interpreta o conteúdo textual dos binários para autenticar o documento. O Word é editável e pode repaginar conforme a instalação. O PDF emitido preserva o layout.

O download usa o arquivo original com link assinado por 120 segundos após conferência da conta. Substituir ou arquivar um material preserva os arquivos já referenciados. Não há exclusão definitiva pela tela. O isolamento segue as demais rotas de Licitações, com conta da sessão, filtros Drizzle e chaves compostas por conta. Não foram introduzidas políticas RLS.

## Dependências para uma futura instalação

Confirmar o histórico do banco alvo, inclusive a presença de `0023_customers.sql`. A população usa o perfil JSONB existente. As próximas migrações foram apenas preparadas.

| Ordem | Arquivo | Objetos |
| --- | --- | --- |
| 1 | `0024_commercial_catalog.sql` | Arquivos, materiais, produtos e vínculos |
| 2 | `0025_commercial_prices.sql` | Tabelas comerciais versionadas |
| 3 | `0026_commercial_quotes.sql` | Sequência anual, orçamentos, revisões e eventos |

Antes de disponibilizar o módulo, revisar as permissões dos papéis do ambiente e o armazenamento privado de arquivos de Licitações. A emissão requer nome empresarial e CNPJ. Não há carga automática de catálogo, preços ou documentos da Aether. Nenhum serviço externo novo é necessário.

## Validação local reproduzível

Usar os comandos abaixo na raiz, com os testes de banco desativados.

```powershell
$env:TENDERS_DB_TESTS = '0'
npm --prefix apps/tenders/api run build
npm --prefix apps/tenders/api test
npm --prefix apps/tenders/web run typecheck
npm --prefix apps/tenders/web test
npm run build:tenders
git diff --check
```

Os testes `commercialPricing.test.ts` e `commercialQuote.test.ts` cobrem oito faixas e os exemplos da task. Os testes de acesso interceptam o SQL e a assinatura de links sem conexão. O teste `quoteDocument.test.ts` confere a composição do modelo e a assinatura institucional.

| Caso fictício | Resultado esperado |
| --- | --- |
| 15 mil habitantes | R$ 18.000 mensais em pacote, R$ 27.000 avulsos e R$ 216.000 em 12 meses de pacote |
| Três módulos agrupados, implantação e horas | R$ 42.800 |
| Horas apenas cotadas | R$ 59.000 |
| Duas mensalidades, implantação e horas | R$ 294.400 |
| Implantação inclusa | R$ 62.400 |

Na conferência manual, iniciar pela ficha de um município fictício com 15 mil habitantes. Agrupar três módulos e negociar R$ 2.500 por mês por 12 meses. Adicionar implantação de R$ 5.000, 30 horas presenciais a R$ 160 e 20 remotas a R$ 150. Selecionar um folder compartilhado, conferir os R$ 42.800 na prévia e nos dois arquivos e registrar o envio. Criar a segunda revisão com seis meses. Conferir R$ 27.800 e reabrir a primeira pelo histórico. Verificar o valor e os arquivos originais.

A conferência em Chromium usou API e armazenamento simulados em 1440 × 940 e 390 × 844, temas claro e escuro. Incluiu os cadastros, simulador, estados vazio e de erro, geração de PDF e DOCX e comparação dos downloads. Foram consultados em leitura a planilha comercial, os 13 folders e os quatro documentos de referência indicados na task.

Ficam pendentes para ambiente isolado e autorizado a aplicação das migrações, a execução das suítes de banco, a concorrência entre conexões, os vínculos entre contas e o ciclo real de arquivos no R2. Não usar uma base real para esses testes.
