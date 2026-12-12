# Plano de leitura de documentos e propostas por edital

## Origem

- Solicitação aprovada na conversa sobre leitura de arquivos anexados, controle de prazos e preparação de propostas.
- A [task anterior de Documentação](tasks/refazer-documentacao-licitacoes.md) descreve a base entregue. O vínculo com editais passa a fazer parte desta entrega.
- Classificação `fullstack` e `database`.

## Resumo

O usuário anexa os arquivos na Documentação. O sistema sugere as datas encontradas, pede conferência quando a leitura for incerta e acompanha os prazos confirmados. A partir de um edital na etapa Vou participar, a equipe abre o editor de proposta, aproveita os itens publicados quando disponíveis e seleciona os documentos de habilitação e as declarações da conta. Cada seleção guarda a versão do arquivo usada na proposta.

## Escopo

### Dentro do escopo

- Leitura local de PDFs com texto e OCR local de páginas escaneadas e imagens, inicialmente para certidão federal, CNDT e certificado de regularidade do FGTS. Cadastro manual disponível para os demais modelos e para arquivos cuja leitura seja inconclusiva.
- Conferência de emissão e validade no formulário de upload, com indicação da página e do trecho de origem quando disponíveis.
- Prazo interno inicial de revisão de 90 dias para certidões que não tragam validade expressa, contado da emissão confirmada e ajustável por documento. Balanços podem ser identificados pelo exercício e procurações podem usar o prazo expresso quando houver.
- Entrada em Meus editais para criar ou reabrir a proposta. Aproveitamento dos itens estruturados disponíveis e edição manual da grade.
- Seleção de arquivos da conta por proposta e conferência dos prazos segundo a data e as exigências informadas para o edital. Histórico e proteção da via selecionada.

### Fora do escopo

- Emissão ou renovação em portais, integração Gov.br e APIs pagas de certidões.
- Geração de PDFs, assinatura eletrônica e submissão a portais de compras.
- Interpretação automática das exigências de todo edital ou declaração automática de habilitação.

## Leitura de Contexto

- `DocumentationScreen` já reúne Proposta de preço, Documentos de habilitação e Declarações. O formulário já recebe emissão e validade e sugere datas por tipo. A seleção de arquivo valida o upload. O cálculo de situação e os avisos atuais usam a data cadastrada.
- `TrackingScreen` lista os editais acompanhados da conta. A etapa Vou participar e o detalhe do edital já existem. A API faz leitura de itens estruturados do PNCP quando identifica a compra. A disponibilidade desses itens varia por fonte.
- O rascunho atual guarda itens, preços, totais e revisão por conta. A API grava as linhas em transação e detecta edição concorrente. O rascunho ainda não registra edital nem seleção de documentos.
- A substituição atual de um arquivo comum pode remover do R2 o objeto que estava vinculado ao registro. O histórico de certidões usa a recência dos registros e o fluxo de declarações já tem tratamento próprio para nova via. Preservar o arquivo selecionado em uma proposta exige ajustar a substituição e a exclusão.
- As exigências de antiguidade variam por edital. Há exemplos oficiais de 30, 60 e 90 dias para certidões sem validade expressa. [Edital com 30 dias](https://camaradebaianopolis.ba.gov.br/wp-content/uploads/2025/04/AVISO-E-EDITAL-PP-01.2025.pdf#page=10) · [Edital com 60 dias](https://transparencia.guape.mg.gov.br/abrir_arquivo.aspx/Pregao_Eletronico_20_2025_PREGAO_ELETRONICO_020_2025?arquivo=%7B70A3BE7E-6CCC-DAED-CD1D-4A8ED0B3147D%7D.pdf&cdLicitacaoArquivo=92904&cdLocal=3#page=14) · [Edital com 90 dias](https://www.tce.ro.gov.br/Licitacao/arquivos/Edital/Edital_DISPENSA%20DE%20LICITA%C3%87%C3%83O_142024_12-06-24122735.pdf#page=24)

## Impacto por Área

### Frontend

- Reutilizar o formulário e a grade de Documentação e os componentes de diálogo, campos e botões de `packages/ui`. Carregar o leitor sob demanda e rodar a leitura fora da linha principal da interface. Informar o andamento e permitir preenchimento manual durante falha ou cancelamento.
- Mostrar validade oficial e revisão interna de forma identificável. Na proposta, apresentar as exigências e a situação de cada arquivo para a data de referência.
- Abrir pelo detalhe em Meus editais, reaproveitar o editor e destacar os documentos que precisam de substituição ou conferência. A ação de importar itens deve preservar as edições existentes e informar quando a fonte retornar dados incompletos.

### Backend

- Reutilizar as rotas autorizadas do cofre e do editor, as validações de datas e o cálculo de preços. Validar novamente os metadados recebidos do navegador.
- Ajustar a rotina de avisos de 30 e 7 dias para considerar a revisão interna quando aplicável, com mensagem que identifique revisão e sem duplicar avisos da mesma data.
- Validar o edital, as referências selecionadas, os papéis e a revisão do rascunho na gravação. Persistir dados e seleções da proposta em transação.

### Banco de Dados

- Preparar migração aditiva no banco de Licitações com prazo interno separado da validade, vínculo opcional do rascunho com o edital, dados da conferência por edital e registros da seleção de vias.
- Preservar rascunhos antigos com vínculo vazio e documentos existentes com as datas cadastradas. Evitar inferir origem, validade ou revisão de registros antigos. Usar chaves compostas por conta nos vínculos privados e avaliar índices de listagem por conta e edital.
- Persistir somente os metadados necessários e a referência privada da versão. Manter os arquivos no R2. Avaliar RLS para as tabelas tocadas, considerando o modelo atual de autorização pela aplicação e pelas chaves do banco.

### Infra/Deploy

- Reaproveitar a API de Licitações, o R2 privado e a rotina atual de avisos. Confirmar a compatibilidade das bibliotecas de leitura e OCR com a versão de Node do projeto e o impacto no bundle.
- Conferir banco, bucket e permissões do ambiente de validação antes de operar. A execução da migração e a publicação no Render exigem confirmações próprias.

## Arquivos Provavelmente Afetados

- Upload e lista em [DocumentFormDialog.tsx](../apps/tenders/web/src/components/DocumentFormDialog.tsx), [DocumentationFilesTab.tsx](../apps/tenders/web/src/components/DocumentationFilesTab.tsx), [vault.ts](../apps/tenders/web/src/utils/vault.ts) e [vaultService.ts](../apps/tenders/web/src/services/vaultService.ts).
- Entrada e editor em [TrackingScreen.tsx](../apps/tenders/web/src/screens/TrackingScreen.tsx), [NoticeDetailView.tsx](../apps/tenders/web/src/components/NoticeDetailView.tsx), [DocumentationScreen.tsx](../apps/tenders/web/src/screens/DocumentationScreen.tsx), [ProposalDraftsTab.tsx](../apps/tenders/web/src/components/ProposalDraftsTab.tsx) e [proposalDraftService.ts](../apps/tenders/web/src/services/proposalDraftService.ts).
- Regras e acesso em [domains.ts](../apps/tenders/api/src/domains.ts), [vaultInput.ts](../apps/tenders/api/src/services/vaultInput.ts), [vaultDocuments.ts](../apps/tenders/api/src/services/vaultDocuments.ts), [vaultFiles.ts](../apps/tenders/api/src/services/vaultFiles.ts), [documentStatus.ts](../apps/tenders/api/src/services/documentStatus.ts) e [documentNotifications.ts](../apps/tenders/api/src/collector/documentNotifications.ts).
- Propostas e banco em [rota proposalDrafts.ts](../apps/tenders/api/src/routes/proposalDrafts.ts), [serviço proposalDrafts.ts](../apps/tenders/api/src/services/proposalDrafts.ts), [schema.ts](../apps/tenders/api/src/db/schema.ts) e [migrations](../apps/tenders/api/migrations).
- [pncpDetails.ts](../apps/tenders/api/src/services/pncpDetails.ts) e [rota notices.ts](../apps/tenders/api/src/routes/notices.ts) como base para reaproveitar os itens publicados.

## Estratégia de Implementação

1. Ler primeiro a camada de texto. Quando a página for uma imagem, aplicar OCR local nas páginas necessárias. Usar rótulos e formatos conhecidos de cada emissor, validar a ordem das datas e conferir o CNPJ do documento quando houver cadastro disponível. Mostrar datas sugeridas de forma editável. Em leitura ilegível, ambígua ou com CNPJ divergente, pedir conferência. Se o arquivo selecionado mudar durante a leitura, descartar o resultado do arquivo anterior.
2. Armazenar emissão e validade confirmadas. Aplicar a revisão de 90 dias apenas quando o usuário confirmar que a certidão não traz prazo expresso e houver data de emissão. Emissão ilegível ou ausente exige conferência antes de calcular a revisão. Exibir o prazo interno e usar os avisos existentes para a data pertinente. Usar a validade oficial como fonte para a avaliação do documento no certame, em conjunto com a exigência específica registrada.
3. Criar a ação Montar proposta no detalhe do edital acompanhado. Abrir os rascunhos vinculados na Documentação e reaproveitar número, descrição, unidade e quantidade dos itens estruturados. O usuário escolhe as linhas e informa preços e descontos. Disponibilizar preenchimento manual quando a fonte estiver indisponível, incompleta ou sem itens estruturados.
4. Na proposta, permitir registrar o tipo exigido, o limite de dias desde a emissão quando houver e a data de referência. Usar a data disponível do edital como sugestão quando corresponder à etapa exigida e permitir confirmação ou ajuste. Calcular a pendência comparando a validade oficial e a antiguidade com essa data. Exigir conferência quando faltar uma informação necessária. Quando o prazo publicado mudar, sinalizar a revisão e recalcular os alertas com a data confirmada.
5. Relacionar cada escolha à via autorizada e preservar o objeto correspondente no R2 enquanto existir referência. A renovação oferece a via nova ao usuário, e a proposta reaberta mostra a que foi selecionada. Coordenar seleção, substituição e exclusão para evitar referência quebrada mesmo com operações concorrentes. A limpeza de objetos precisa respeitar todos os vínculos ativos.

## Segurança, Dados e Multi-Tenant

- Derivar a conta do acesso autenticado e aplicar `accountId` a propostas, seleções e arquivos. Usar Drizzle e chaves compostas para impedir relacionamento de registros privados entre contas.
- Aplicar a permissão atual dos documentos da empresa e de Pessoas também na listagem, seleção e abertura a partir da proposta. Um usuário sem acesso a determinada via não deve receber seus metadados ou link e uma edição que ele possa fazer preserva vínculos fora da sua autorização.
- Processar a leitura localmente e restringir logs aos dados operacionais. Gerar a abertura do arquivo por link temporário após autorização. Usar os limites de tipo e tamanho do cofre e limitar o tempo e as páginas processadas para manter o formulário utilizável.

## Validações Necessárias

- Conferir fluidez do formulário, navegação por teclado, abertura dos rascunhos existentes e comportamento sem dados estruturados do edital.
- Conferir com exemplos autorizados de cada emissor, incluindo arquivos com camada textual, escaneados, múltiplas datas, CNPJ divergente, data ausente e documentos de modelos desconhecidos. Medir acertos, sugestões indevidas e casos encaminhados para revisão antes de ampliar a cobertura.
- Conferir dois editais usando a mesma certidão e a proposta reaberta depois da renovação. Validar a data de referência do edital, o aviso antes do vencimento, a retificação de prazo e o uso do histórico.

## Testes Recomendados

- Regras de extração por emissor, datas de emissão e validade conflitantes, documento sem prazo expresso e leitura cancelada ao trocar o arquivo.
- Cálculo da revisão, regras de antiguidade na data do certame e avisos de 30 e 7 dias, incluindo registros anteriores e tipos sem prazo.
- Persistência dos vínculos, revisão concorrente do rascunho, substituição e exclusão de via referenciada, abertura histórica e tentativas de acesso entre duas contas.
- Migração em ambiente autorizado com rascunhos existentes, typecheck, testes e build pelos comandos atuais do projeto.

## Riscos e Pontos de Atenção

- Uma data errada pode fazer a equipe escolher um documento inadequado. Priorizar a precisão da sugestão e encaminhar casos duvidosos para conferência.
- O prazo interno indica necessidade de atualização. A decisão para o edital depende da data de referência, das datas oficiais e da exigência cadastrada para aquele processo.
- A substituição atual pode remover o arquivo anterior. O fluxo de versionamento e a limpeza precisam estar validados antes de habilitar a seleção por proposta.
- As fontes podem retornar itens em quantidade parcial ou alterar o edital depois da importação. A equipe precisa conseguir confirmar os dados e preservar o que já editou.

## Perguntas em Aberto

- Quais exemplos autorizados de arquivos escaneados estarão disponíveis para medir a precisão dos três leitores?
- Qual ambiente de banco e armazenamento será usado nos ensaios que precisam de escrita?

## Critérios de Aceite

- Um arquivo suportado sugere emissão e validade com evidência no formulário, e a ação de anexar continua possível por conferência manual.
- Uma certidão sem validade expressa e com emissão confirmada recebe a revisão interna de 90 dias, ajustável pelo usuário. A tela e os avisos identificam o tipo de prazo.
- Ao abrir um edital em Vou participar, a equipe consegue montar e reabrir a proposta com os itens publicados disponíveis ou com preenchimento manual.
- A equipe seleciona os arquivos exigidos, enxerga as pendências de prazo e mantém acesso à via selecionada após uma renovação.
- Os dados da conta ficam isolados, e os rascunhos anteriores podem ser reabertos com seus itens e valores.

## Instruções Para /implementar

- Ler este plano, `AGENT.md` e `CLAUDE.md`. Executar as etapas em ordem, começando pela leitura e pelo controle dos prazos.
- Preparar a migração aditiva e validar compatibilidade e permissões no ambiente autorizado. Solicitar aprovação específica antes de executar a migração ou publicar.
- Registrar os resultados da validação, os modelos testados e as pendências para `/finalizar`.

## Validação da implementação

- Passaram o typecheck dos workspaces, a compilação da API, os testes do frontend e os testes da API sem escrita no banco. Os builds do site e de Licitações também passaram. O modelo de português foi incluído nos arquivos locais do build e o leitor só carrega ao selecionar um arquivo de um tipo suportado.
- Os testes de extração cobrem os três modelos e os casos de datas conflitantes e CNPJ divergente. A leitura OCR reconheceu o CNPJ e as duas datas de uma CNDT sintética. A precisão com digitalizações reais variadas ainda precisa ser medida.
- A migração [0013](../apps/tenders/api/migrations/0013_document_review_and_proposals.sql) está preparada. O teste integrado de banco para renovação, preservação e troca da via selecionada depende da execução autorizada da migração no ambiente de teste. O navegador de automação estava indisponível para conferir o fluxo visual.
- A implementação usa autorização por conta na API e vínculos compostos no banco, seguindo o modelo existente. Todas as alterações permanecem locais.
