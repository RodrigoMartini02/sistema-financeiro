# Comercial de Licitações

## Fluxo

1. Na ficha de Clientes, preencha a população, o ano e a fonte se disponíveis. Zero é uma população válida. Deixe o campo vazio em caso de dúvida.
2. Em Materiais comerciais, cadastre os arquivos privados. Um folder pode servir a vários produtos. O limite é de 10 MB por arquivo ou 25 MB para vídeo MP4.
3. Em Produtos e serviços, defina código, unidade, descrição, funcionalidades, cobrança, vínculos e materiais. Identifique os itens já rateados como inclusos para evitar duplicidade.
4. Cadastre uma tabela da conta com vigência, faixas, bases, tarifas, arredondamento e acréscimo. O simulador aceita a população e a duração. Uma mudança na tabela cria nova versão com cópia dos produtos. Na mesma data, prevalece a maior versão vigente.
5. Na ficha salva, use Novo orçamento ao lado do nome do cliente. Também é possível começar em Orçamentos. Selecione setor, contato e, quando aplicável, unidade vinculada. O edital é opcional. Se houver mais de uma tabela vigente, escolha a que deseja usar. A composição admite módulos mensais separados ou agrupados. Os serviços e as duas modalidades de hora têm linhas próprias.
6. Informe objeto e pagamento. Abra as seções de textos adicionais e anexos quando precisar. Cada salvamento cria uma revisão. Uma revisão pendente pode ser salva e precisa de correção antes da emissão.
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

## Revisão posterior ao commit `f093ef25`

As linhas da tabela se referem à versão anterior às correções, no módulo `apps/tenders`. A revisão cobriu o Comercial e o comportamento das linhas nas bibliotecas do editor. O adendo de planejamento em paralelo ficou fora das alterações.

| Severidade | Confiança | Categoria e origem | Evidência | Correção aplicada |
| --- | --- | --- | --- | --- |
| Alta | Confirmado | Preços · `api/src/services/commercialPricing.ts:186` | O simulador tratava horas em branco como zero e ignorava a quantidade na mensalidade. | Uma quantidade ausente deixa o cálculo pendente. Somente zero explícito em horas com tarifa é uma cotação. A mensalidade usa a quantidade e o mesmo cálculo de linha do orçamento. |
| Média | Confirmado | Anexos · `web/src/components/commercial/QuoteForm.tsx:374` | O atalho de materiais cortava a seleção após o centésimo ID sem avisar. | O formulário explica o limite quando a união excede 100 e mantém a seleção individual. |
| Média | Confirmado | Destinatário · `web/src/components/commercial/QuoteForm.tsx:167` | A ficha reabria a busca do cliente e oferecia como unidade qualquer outro cliente ativo. A API recusava vínculos incorretos apenas ao salvar. | O formulário oferece a troca explícita. A consulta de unidades aplica conta e entidade principal antes da paginação e omite o campo se a consulta retorna vazia. |
| Média | Confirmado | Acesso às linhas · `web/src/screens/DocumentsScreen.tsx:315` e `web/src/components/commercial/Kit.tsx:22` | Só o título e os botões abriam o editor. O catálogo tratava o clique na linha, sem foco próprio nem teclado. | As telas compartilham as regras de ListView para foco, clique, Enter e Espaço. Links conservam navegação nativa. Seleção e controles internos ficam independentes. Tabelas de valores continuam informativas. |
| Média | Confirmado | Retorno · `web/src/screens/CustomersScreen.tsx:94` e `web/src/screens/QuotesScreen.tsx:127` | A desmontagem apagava os filtros e o orçamento voltava à lista geral mesmo se iniciado pelo cliente. | Busca, página e situação ficam no cache em memória por conta e lista. A origem acompanha a revisão e permite voltar à ficha. |
| Baixa | Confirmado | Formulário · `web/src/components/commercial/QuoteForm.tsx:105`, `:346` e `web/src/components/commercial/QuoteList.tsx:54` | Mesmo com uma única tabela vigente era necessário escolhê-la. O atalho da ficha ficava após o cadastro e os campos opcionais ocupavam a tela inteira no celular. | O atalho fica no topo da ficha salva. A única tabela vigente é selecionada automaticamente. O resumo acompanha os itens e o rodapé mantém o total, pendências e erros de cálculo ou gravação visíveis. Textos opcionais e anexos expandem sob demanda. Havia uma única ação Cancelar e ela foi mantida. |
| Baixa | Confirmado | Duplicação · `web/src/screens/CustomersScreen.tsx:72` e `api/src/services/commercialSnapshot.ts:24` | Clientes duplicava a paginação e a busca. O orçamento repetia a leitura de cliente e unidade já coberta por testes de destinatário. | Clientes reutiliza o cabeçalho, filtros e paginação do Comercial. A captura da revisão chama a função de leitura e validação exercitada pelos testes. |

Sete achados confirmados e corrigidos. Nenhuma suspeita pendente no escopo revisado.

### Evidências da segunda validação

- A API passou em 860 testes, com o teste opcional de volume de contratos ignorado. A raiz passou em 697 testes, incluindo 284 da interface de Licitações. Os tipos, os builds da API e dos dois frontends e a conferência do diff passaram. O Vite avisou sobre pacotes acima de 500 kB após minificação. Não há script de lint nos pacotes verificados.
- Em uma instância descartável do PostgreSQL 18, as três suítes de Clientes, Catálogo e Orçamentos passaram com tabelas sintéticas derivadas dos modelos Drizzle. Dez criações simultâneas produziram dez números distintos. Duas revisões concorrentes da mesma origem produziram um sucesso e um conflito HTTP 409. Acesso cruzado foi recusado. A revisão antiga preservou cliente e arquivo após substituição.
- Em Chromium com 1440 × 940 e 390 × 844, com toque emulado, as oito listagens aceitaram clique ou toque em área livre, foco visível, Enter e Espaço. A conferência incluiu histórico, duplicação, edital, timbrado padrão, nova versão, download e preservação da busca. Nas bibliotecas do editor, com respostas fictícias, a seleção de texto e os controles de teste inseridos na linha não abriram o registro.
- O fluxo comercial usou a API local, sessão fictícia e PostgreSQL isolado. A composição de 12 meses fechou em R$ 42.800 e a revisão de seis meses em R$ 27.800. Em ambos os tamanhos, foram comparados os bytes baixados com os gravados e extraídos os textos dos dois formatos. O PDF teve duas páginas A4. Destinatário, setor, contato, subtotais, valor por extenso, validade e referência ao folder constavam nos arquivos.
- A alteração de população na ficha foi reutilizada após salvar. Cancelar o novo orçamento retornou à ficha. Uma troca de cliente limpou unidade, setor e contato. Com 300.001 habitantes, o preço pendente permitiu salvar rascunho e impediu a emissão. A nova revisão com valor negociado liberou a prévia.
- O adaptador S3 do projeto usou credenciais fictícias e um servidor HTTP local em memória. Foram verificados upload, presença de assinatura e prazo de 120 segundos no download, remoção do arquivo temporário após falha e preservação dos anexos antigos. O servidor simulado não valida criptograficamente as assinaturas.

### Limites e próxima instalação

A análise estática das migrações 0024 a 0026 encontrou nove tabelas, sete índices explícitos e três blocos de permissões condicionais. Nenhum arquivo de migração foi executado. As tabelas de teste não comprovam todas as restrições e permissões do SQL de instalação. Ainda é preciso conferir o histórico até 0023 no destino, validar os três arquivos em ordem em ambiente autorizado, verificar os papéis da aplicação e repetir o ciclo de arquivos em R2 isolado antes da publicação. A verificação de produção permanece pendente.
