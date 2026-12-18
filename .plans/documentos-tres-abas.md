# Plano de reorganização de Documentos em três abas

## Origem

- Pedido de Rodrigo em 17/12/2026 para reunir a documentação de Licitações em uma única tela, preservar os documentos e vínculos e discutir cada aba separadamente depois.
- Classificação **fullstack**. Predomina a reorganização do frontend de Licitações. A API trata a classificação antes da paginação e os destinos dos alertas.
- Referência conferida em `main` no commit `0267de47`. Este plano atualiza a navegação descrita em [Preparação inteligente de licitações](preparacao-inteligente-licitacoes.md). Continuam válidas a preparação única por edital e as proteções do editor e do acervo.
- Aprovados o registro do plano e do checklist, a primeira aba e o atalho após salvar a pessoa. A implementação local foi solicitada depois da aprovação do plano, com testes sem banco e simulações.

## Resumo

**Licitação → Documentos** abre direto nas três abas abaixo. **Proposta de preços** é a inicial quando não há um destino específico. O usuário pode chegar pelo edital ou pela aba e retomar a mesma preparação, com os mesmos arquivos e revisões.

| Aba | O que o usuário encontra | Como começa |
|---|---|---|
| Proposta de preços | Propostas, rascunhos, versões originais e readequadas, emissões e ficha cadastral do fornecedor | Escolhe um edital de **Vou participar** ou continua o edital recebido. Propostas antigas sem edital permanecem acessíveis. |
| Documentos de habilitação | Documentos da empresa, sócios, administradores, representantes e procuradores, com titular, validade e histórico | Consulta e atualiza o acervo sem precisar de edital. Na preparação, usa a versão adequada para a exigência. |
| Declarações | Declarações anexadas, rascunhos, emitidas e respectivos registros de assinatura | Retoma uma declaração ou usa o modelo e o contexto do edital quando aplicáveis. |

## Escopo

### Dentro do escopo

- Uma entrada na sidebar, três abas, sem página intermediária. Reutilizar o componente de abas existente e carregar apenas a área ativa.
- Retirar **Documentos da empresa** do menu de Configurações e a gestão de arquivos pessoais da ficha de Dependentes, depois de garantir as operações equivalentes em Habilitação.
- Preservar em Dependentes os dados pessoais, funções, poderes, validade da procuração e acessos. Depois de salvar, oferecer **Anexar documento** como atalho opcional para Habilitação com a pessoa selecionada. Salvar a ficha continua suficiente para concluir o cadastro.
- Manter Modelos de documentos e Timbrados em Configurações. Usar o editor nas ações que produzem um documento. A criação genérica deixa de ser a entrada comum às três abas. Preservar a abertura de documentos existentes e os fluxos de criação iniciados por uma exigência.
- Manter **Meus editais → Preparar licitação**, revisão, pendências, confirmação e ZIP. Os dois caminhos usam a mesma preparação.

### Fora do escopo

Redesenhar grades, campos, filtros, assistentes ou regras de uma aba específica. Alterar preços, cálculos, Orçamentos do Comercial, modelos, conteúdo dos PDFs, assinaturas, critérios de validade ou análise de editais. Criar novas categorias persistidas, recadastrar, migrar, copiar ou excluir arquivos. Modificar outras áreas, dados reais ou produção.

## Leitura de contexto

- `DocumentsScreen` atende também Modelos e Timbrados. Aplicar as abas somente ao modo de documentos. O código de compatibilidade em `legacyTarget` hoje consome o parâmetro `aba` de Documentos, inclusive quando não reconhece o valor.
- `CompanyDocuments` reúne entrada de arquivos, sanções, habilitação, declarações, ficha do fornecedor e exercícios contábeis. A grade de habilitação já lê pessoas e empresa. Seu botão de inclusão hoje parte de um documento da empresa. Transferir também a inclusão de documentos pessoais e procurações, com seleção do titular.
- `PersonFormDialog` hoje guarda anexos pendentes e os envia após salvar a pessoa. O novo atalho deve usar o identificador da pessoa salva. Preservar alterações pendentes em sessões abertas e não descartar arquivos silenciosamente.
- O editor registra o PDF emitido no acervo e guarda o vínculo em `documentId`. A consulta do editor pagina por 20 registros e filtra um tipo por vez. Filtrar uma página já recebida esconderia resultados.
- A preparação já encaminha edital, exigência, proposta, tipo, modelo oficial e anonimato ao editor. O retorno atual pode focar a exigência de origem.

## Impacto por área

### Frontend

Manter uma única tela em `/documentos`. Usar `?aba=proposta`, `?aba=habilitacao` e `?aba=declaracoes` para links diretos e navegação do navegador. Preservar o contexto válido de edital, pesquisa, página, seleção e foco ao voltar. Evitar pedir de novo o edital, a proposta ou o titular já conhecidos.

### Backend

Acrescentar ao serviço atual do editor um filtro opcional por grupo, validado para documentos e aplicado antes de ordenar e paginar. Preservar chamadas antigas, histórico por identificador, modelos e timbrados. Usar o catálogo de tipos existente também para apontar novos alertas de documentos à aba correta. Manter as regras atuais de autorização e gravação.

### Banco de dados

Nenhuma alteração de esquema ou migração prevista. A classificação é de leitura. Os IDs, versões, vínculos e objetos armazenados permanecem onde estão. A mudança não exige regravação de notificações antigas.

### Infra e publicação

Sem mudanças de dependências, R2, configuração, `.env` ou Render. Publicação depende de autorização posterior. Em eventual implantação, manter a API compatível com a interface anterior e verificar o novo filtro antes de disponibilizar a interface.

## Arquivos provavelmente afetados

Caminhos relativos a `apps/tenders/`. Confirmar o menor conjunto necessário na implementação.

| Área | Arquivos verificados |
|---|---|
| Navegação e compatibilidade | `web/src/TendersApp.tsx`, `web/src/utils/settings.ts`, `web/src/screens/DocumentsScreen.tsx` |
| Configurações e pessoas | `web/src/components/settings/CompanyWorkspace.tsx`, `web/src/components/settings/CompanyProfileSection.tsx`, `web/src/components/settings/DependentsSection.tsx`, `web/src/components/PersonFormDialog.tsx` |
| Acervo e editor | `web/src/components/DocumentationFilesTab.tsx`, `web/src/components/DocumentFormDialog.tsx`, `web/src/components/documents/NewDocument.tsx`, `web/src/components/documents/studio.ts` |
| Integração com a preparação | `web/src/screens/PreparationScreen.tsx`, `web/src/components/ProposalDraftsTab.tsx`, `web/src/components/LegacyProposals.tsx` |
| Consulta e alertas | `api/src/services/documentStudio.ts`, `api/src/collector/documentNotifications.ts` |
| Testes | `web/src/utils/settings.test.ts`, `web/src/components/DocumentationFilesTab.test.ts`, `api/src/services/documentStudio.db.test.ts`, `api/src/collector/documentNotifications.test.ts` |

Referências para reutilização e conferência de contratos em `web/src/components/Tabs.tsx`, `web/src/components/NoticeDetailView.tsx`, `web/src/layout/TendersShell.tsx`, `web/src/components/settings/DocumentIntake.tsx`, `api/src/domains.ts`, `api/src/routes/documentStudio.ts` e `api/src/services/vaultDocuments.ts`. Usar os controles de `packages/ui/src` e os recursos atuais de `public/` na raiz. Nenhuma mudança compartilhada prevista.

## Estratégia de implementação

1. **Mapear os registros antes da troca.** Preparar casos fictícios com documentos anexados, emitidos, antigos, sem edital, sem tipo e com histórico. Registrar os identificadores e vínculos esperados para comparação.
2. **Definir o destino de cada registro.** Usar a categoria de proposta e a identificação de declarações do catálogo. Encaminhar os demais documentos à habilitação. Manter itens sem classificação acessíveis para revisão nessa aba, sem classificá-los como prova válida, alterar o tipo ou atribuir um edital. Manter separadas a função do documento e a identidade do titular.
3. **Integrar as três abas.** Reaproveitar os componentes e ações existentes. Relacionar editor e acervo pelo identificador do documento na conta. Mostrar uma emissão uma vez, com acesso ao PDF e ao histórico. Nunca deduplicar pelo título ou ocultar revisões distintas. Preservar o acesso aos rascunhos de proposta sem PDF.
4. **Centralizar a habilitação.** Cobrir inclusão, consulta, substituição, histórico, leitura de arquivos, sanções, exercícios contábeis e vínculos de atestados a contratos. Permitir escolher pessoa já cadastrada e anexar mais de uma procuração. Ao chegar pelo atalho, validar o titular na conta. Falha de anexo permite nova tentativa sem recriar a pessoa.
5. **Conectar as entradas e retirar duplicações.** Conferir o percurso a partir de Meus editais e de Documentos antes de remover menus e controles substituídos. Preservar a seleção ao voltar do editor e evitar que trocar de aba ou abrir um link crie rascunho, vínculo ou emissão.
6. **Retestar e registrar resultados.** Verificar as três abas e a preparação integrada, comparar vínculos e registrar o que ficou pendente. Encerrar a reorganização antes de aprofundar cada aba.

### Compatibilidade de links

| Origem | Destino esperado |
|---|---|
| Documentos da empresa, configuração antiga equivalente e cofre | Habilitação, respeitando a área solicitada quando for Declarações ou Sanções |
| Documentação antiga com edital, proposta ou exigência | Mesma preparação e foco original, sem exigir outra seleção |
| Documentação antiga sem edital | Aba correspondente. Manter o acesso às propostas sem vínculo |
| Modelos, timbrados, variáveis, edição e emissão | Destino atual do recurso, com os parâmetros de origem preservados |
| Links gerais de pessoa, perfil ou contratos | Preservar a função original. Quando um alerta antigo só identifica a página geral, oferecer acesso contextual sem presumir qual arquivo venceu |

## Segurança, dados e isolamento por conta

- Derivar a conta da sessão validada. Usar Drizzle e filtrar por conta nas consultas e relações. Não confiar em identificadores recebidos pela URL.
- Manter permissões de consulta, alteração, acesso a documentos pessoais, emissão e download. Não mostrar dados, nomes ou ações de outra conta após troca de sessão. Validar também no servidor.
- Preservar as referências ao titular, edital, exigência, modelo, proposta, assinatura, revisão, contrato e arquivo privado. A substituição de uma certidão não pode trocar silenciosamente a versão já usada em uma participação concluída.
- Manter links assinados temporários e não expor chaves de armazenamento. Preservar as restrições de edital anônimo e de modelo oficial obrigatório.

## Validações necessárias

Na implementação, verificar os scripts disponíveis com Node 22.17.0 e npm 10.9.2. Rodar `npm run typecheck`, `npm test`, `npm run build:tenders`, `npm run test:build`, `npm --prefix apps/tenders/api run build`, `npm --prefix apps/tenders/api test` e `git diff --check`. Para testes de banco, obter autorização específica e confirmar PostgreSQL descartável, dados fictícios e arquivos simulados antes de `npm --prefix apps/tenders/api run test:tenders-db`.

## Testes recomendados

| Cenário | Resultado esperado |
|---|---|
| Abrir, atualizar, trocar aba por teclado e usar Voltar nos temas claro e escuro em desktop | Aba correta, foco visível e nenhuma perda de contexto. A linha abre uma vez e respeita os controles secundários. |
| Abrir a mesma participação pelos dois caminhos | Mesmos IDs, exigências e versão da proposta. Retorno ao item de origem e mesmo conjunto de arquivos no ZIP. |
| Consultar mais de 20 documentos intercalados entre as categorias | Busca e paginação completas, sem misturar abas ou ocultar itens antigos. |
| Abrir uma emissão também registrada no acervo, um anexo independente e um rascunho | Cada item aparece uma vez e mantém as operações correspondentes, inclusive assinatura e histórico quando disponíveis. |
| Salvar dependente, anexar procurações e substituir uma certidão vencida | Titular correto, validade e versões preservadas, inclusive após falha e nova tentativa. |
| Acessar um alerta, link antigo ou documento de edital anônimo ou com modelo oficial | Destino correto, sem ciclo de redirecionamento e com as restrições originais. |
| Alternar contas e tentar abrir um arquivo de outra conta com perfis diferentes | Nenhuma divulgação indevida pela lista, cache, API, prévia ou download. |

## Riscos e pontos de atenção

O mesmo PDF pode estar no editor e no acervo. Algumas propostas ainda não possuem edital, e nem todo alerta antigo identifica o documento. Evitar cópias, associações automáticas e redirecionamentos indiscriminados. Proteger edições em andamento e não remover um acesso antes de testar seu substituto.

## Perguntas em aberto

Não há decisão pendente para registrar a estrutura. Ficam para conversas individuais a apresentação da proposta e de suas versões, a organização dos filtros e pendências de habilitação e a escolha de modelos e ações de declarações.

## Critérios de aceite e checklist

- [x] DOC-01 — Conferir os tipos, acessos, permissões e vínculos existentes com os casos de teste.
- [x] DOC-02 — Entregar as três abas em ordem, com Proposta de preços como padrão, links diretos e retorno preservado.
- [x] DOC-03 — Garantir classificação antes da paginação, sem perda ou duplicação de documentos e históricos.
- [x] DOC-04 — Centralizar o acervo e a inclusão de arquivos pessoais em Habilitação. Validar o atalho após salvar o dependente e retirar os dois acessos de gestão substituídos.
- [x] DOC-05 — Confirmar a preparação única, os atalhos, os alertas, as rotas antigas e a manutenção de Modelos e Timbrados.
- [x] DOC-06 — Executar as verificações autorizadas, comparar os vínculos antes e depois e registrar resultados e pendências.

## Instruções para /implementar

Ler este plano e as regras do projeto, revisar o estado do Git e preservar alterações paralelas. Executar o checklist em ordem, testando cada parte antes de avançar. Registrar evidências neste arquivo. Restringir a entrega à reorganização aprovada. Se surgir necessidade de modificar dados ou esquema, documentar o motivo e pedir autorização específica. Não iniciar o redesenho das abas, commit ou publicação nesta etapa.
## Registro da implementação local em 17/12/2026

A autorização abrange somente testes sem banco e simulações. Os itens assinalados consideram esse limite. A implementação não requer migração nem reorganização dos arquivos armazenados.

- **DOC-01** — Mapeados os tipos e vínculos no catálogo e nas consultas de leitura. As simulações usam duas procurações da mesma pessoa, uma certidão, uma declaração emitida e outra anexada, uma proposta emitida e uma ficha. Incluem rascunho sem tipo, proposta sem edital e 25 minutas para conferir a segunda página. Sem consulta a fichas reais.
- **DOC-02** — A tela de Documentos usa abas com endereço próprio. A preparação reconhece a origem Documentos e mantém o retorno a Meus editais para o percurso habitual. O editor preserva a página de origem. Um teste detectou perda do foco ao fechar o editor. Após o ajuste, o foco retornou à linha da minuta na página 2.
- **DOC-03** — O filtro de grupo é aplicado no serviço do editor antes do limite e do deslocamento. A consulta de histórico continua usando o identificador. A API relaciona os arquivos da conta com as emissões atuais pelo ID. A grade exclui apenas os IDs já representados no editor, com acesso aos dados e à assinatura pela linha da emissão. O histórico do acervo distingue edital, tipo e pessoa. Consultas verificadas com Drizzle simulado.
- **DOC-04** — Retirados o item Documentos da empresa das Configurações e o envio embutido em Dependentes. O atalho depois de salvar leva à pessoa da conta. Na simulação, o primeiro envio falhou e a segunda tentativa manteve o arquivo e o titular, com uma única gravação simulada da ficha. Um lote pendente sobreviveu à troca de aba. A substituição simulada da certidão vinculada manteve a via anterior acessível.
- **DOC-05** — A preparação do edital fictício 44 solicitou a revisão 8 com os arquivos 2 e 4 pelos dois caminhos. O navegador recebeu o mesmo ZIP simulado. A exigência com modelo oficial e anonimato conservou os avisos e o tipo fixo. Links antigos, Modelos, Timbrados e destinos de alertas foram conferidos por navegação simulada ou testes unitários.

- **DOC-06** — Repetidas as verificações com Node 22.17.0 e npm 10.9.2, com testes de banco desativados. Em desktop a 1440 × 900, os 11 cenários abaixo passaram nos temas claro e escuro. As 22 execuções usaram Chromium isolado, respostas HTTP simuladas e dados fictícios.

### Verificações finais

| Verificação | Resultado |
|---|---|
| `npm run typecheck` | Passou |
| `npm test` | 719 testes passaram nos workspaces e na verificação de limites do frontend |
| `npm run build:tenders` | Passou com aviso de pacotes acima de 500 kB |
| `npm run test:build` | 3 testes passaram |
| `npm --prefix apps/tenders/api run build` | Passou |
| `npm --prefix apps/tenders/api test` | 870 testes passaram. As 45 suítes de banco e o ensaio de volume ficaram desativados |
| `git diff --check` | Passou |

O projeto não oferece script de lint para essa etapa. Corrigidos o esquema que faltava no simulador Drizzle durante a primeira verificação de tipos e a regressão no filtro de categoria de Habilitação identificada pela suíte do frontend. As repetições finais passaram.

| Caso simulado | Conferência |
|---|---|
| Abas | Ordem, setas, recarga e ausência de gravações automáticas |
| Proposta | Original e readequada pelos IDs esperados, retorno com edital, busca e foco |
| Declarações | Assinatura, histórico, PDF sem abertura dupla, tipos do formulário, pesquisa e paginação |
| Editor | Abertura por teclado e retorno à linha da segunda página |
| Rotas | Configurações antigas, cofre, proposta sem vínculo, Modelos e Timbrados |
| Preparação | Exigência, foco, anonimato, modelo oficial e seleção do ZIP por dois caminhos |
| Lote | Arquivo mantido ao trocar de aba e removido somente por ação do usuário |
| Dependentes | Salvamento, titular, nova tentativa de anexo e pessoa inexistente |
| Certidão | Troca do arquivo, histórico e manutenção do ID original na participação simulada |
| Perfil restrito | Conta simulada sem acesso à gestão ou à pessoa da outra conta |
| Habilitação | Consulta de sanções indisponível, exercício contábil, contrato vinculado a atestado e seletor de outro contrato |

### Limites

O banco, o armazenamento e as credenciais reais ficaram fora dos testes. Permanecem sem validação de integração a persistência dos vínculos e versões, o isolamento efetivo das permissões por conta no servidor, o conteúdo gerado pelo serviço de ZIP e a leitura de arquivos privados. A suíte de banco e a publicação não foram executadas. A revisão individual da interface de cada aba fica para a próxima conversa.
## Ajuste aprovado da aba Proposta de preços em 18/12/2026

Rodrigo aprovou abrir a tabela na própria aba ao escolher um edital, seguir o padrão de Orçamentos e retirar a ficha do fornecedor dessa tela. Este ajuste atualiza a apresentação prevista no plano original.

- [x] Abrir a grade compartilhada ao selecionar o edital ou um rascunho, sem botão de preparação nem mudança de tela. Usar os dados do seletor de participação. Carregar a proposta já salva e disponibilizar a readequada quando aplicável.
- [x] Iniciar itens manuais com mês e quantidade 12 editáveis. Preservar unidades e quantidades da importação. Verificar o descarte antes de sair da proposta alterada pela troca de aba ou de edital.
- [x] Manter Pré-visualizar e Salvar rascunho no rodapé. O PDF de conferência identifica o rascunho e usa os valores da versão salva. A emissão oficial e a ficha do fornecedor continuam em Meus editais. Anexos de propostas já cadastradas permanecem acessíveis.
- [x] Validar sem banco. Passaram o typecheck, o build de Licitações, 720 testes do projeto, três testes de build e dez execuções no navegador em desktop nos temas claro e escuro. Conferidos importação, desconto, remoção e desfazer, falha e nova tentativa, versão readequada, troca de contexto, rascunho incompleto e retorno ao checklist. O PDF gerado para 12 meses a R$ 33 mostrou R$ 396,00. O build manteve o aviso de tamanho dos pacotes. A persistência foi simulada.
