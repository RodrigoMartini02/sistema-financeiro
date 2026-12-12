# Plano: Refazer a tela de Documentação de Licitações

## Origem

- [Task para refazer Documentação](tasks/refazer-documentacao-licitacoes.md)
- [Protótipo HTML fornecido pelo usuário](<C:/Users/rodri/Downloads/index (11).html>)
- Classificação fullstack, com alteração aditiva no banco de Licitações.

## Resumo

Substituir o conteúdo de `/documentacao` pelas três abas do protótipo. Usar o menu, o cabeçalho e a sessão do app de Licitações. Guardar rascunhos e metadados por conta no PostgreSQL e arquivos privados no R2. Dar a Pessoas e Sanções páginas próprias e preservar os destinos dos links antigos.

## Escopo

### Dentro do escopo

- Proposta de preço com rascunhos independentes, preenchimento manual dos itens, cálculo de preços e desconto percentual, salvamento e reabertura.
- Documentos de habilitação com grade, busca, filtros por categoria e situação, detalhe pela linha inteira, upload, substituição e abertura de arquivos. Incluir os documentos existentes e o histórico disponível.
- Declarações com upload, abertura e confirmação manual de assinatura vinculada ao arquivo.
- Páginas próprias para Pessoas e Sanções, com acesso conforme as permissões atuais.
- Remoção dos componentes exclusivos da interface anterior que ficarem sem consumidores após a substituição.

### Fora do escopo

- Vínculo com editais, importação automática de itens e seleção de documentos por edital.
- Geração de PDF, assinatura eletrônica, confirmação ou envio em portais e emissão automática de certidões.
- Exclusão em massa, migração destrutiva e reprocessamento de arquivos e cadastros existentes.

## Leitura de Contexto

- A rota atual escolhe entre Cofre, Pessoas e Sanções por parâmetro de URL. O acesso a Pessoas e seus documentos é exclusivo do titular. Em Sanções, os colaboradores com acesso ao módulo podem consultar a empresa e o titular também pode consultar as pessoas cadastradas.
- O cofre oferece listagem, upload, substituição e abertura por link assinado de curta duração. A validação dos arquivos aceita PDF, JPEG e PNG até 10 MiB. Uma resposta de listagem indica a disponibilidade do armazenamento e os metadados podem continuar acessíveis quando o armazenamento está indisponível.
- A situação de um documento vem da validade e da data de referência. Alguns tipos mantêm o arquivo mais recente em destaque e os anteriores no histórico. Os avisos de vencimento de empresa hoje apontam para `/documentacao` e os de pessoa para `/documentacao?aba=pessoas`.
- O protótipo usa empresa e datas de demonstração, exemplos de editais e armazenamento no navegador. Sua grade financeira permite informar o preço unitário ou o total da linha, com desconto percentual e arredondamento em centavos. O projeto tem componentes de abas, tabela, formulário e diálogo que podem ser usados com essa referência visual.
- A origem das falhas relatadas na tela atual ainda precisa ser isolada. A presença das rotas e dos testes existentes confirma que há um fluxo implementado no código, e a validação integrada vai determinar quais partes são aproveitáveis.

## Impacto por Área

### Frontend

Refazer a tela e as três abas usando React e os componentes existentes de Licitações e de `packages/ui`. Adaptar a grade a teclado e telas estreitas. A linha inteira abre o detalhe e os botões de ação continuam operando individualmente. Abrir Proposta de preço como aba inicial. Abrir Documentos de habilitação ao seguir um aviso relativo a um documento da empresa.

### Backend

Implementar a leitura e a gravação de rascunhos com seus itens e a confirmação manual de assinatura. Verificar o fluxo existente do cofre desde o upload até a abertura autorizada. Reaproveitar as partes verificadas e corrigir as falhas identificadas na integração. Manter os serviços que ainda atendem Pessoas, Sanções e notificações.

### Banco de Dados

Adicionar estruturas de rascunho e itens com vínculos pela conta e ordem persistida das linhas. Guardar os valores decimais sem perda de precisão e salvar o rascunho e seus itens em uma transação. Reaproveitar o registro de documento do cofre para os arquivos de declarações, com tipo próprio e metadados de confirmação vinculados ao arquivo. Tratar os registros anteriores na leitura e avaliar RLS ao definir o novo esquema. Elaborar migração aditiva para o banco de Licitações, com execução sujeita a autorização específica.

### Infra/Deploy

Validar o fluxo com arquivos de teste e armazenamento privado do ambiente autorizado. Verificar o destino da conexão de banco e do armazenamento antes de qualquer operação. A execução da migração e a publicação no Render exigem confirmações próprias no fluxo do projeto.

## Arquivos Provavelmente Afetados

- Tela e navegação em `apps/tenders/web/src/screens/DocumentationScreen.tsx`, `apps/tenders/web/src/TendersApp.tsx` e `apps/tenders/web/src/utils/navigation.ts`.
- Abas e grade em `apps/tenders/web/src/components/Tabs.tsx` e `apps/tenders/web/src/components/ListView.tsx` como referências de reaproveitamento.
- Cofre em `apps/tenders/web/src/components/VaultDocumentsTab.tsx`, `apps/tenders/web/src/components/DocumentFormDialog.tsx`, `apps/tenders/web/src/hooks/useVault.ts`, `apps/tenders/web/src/services/vaultService.ts` e `apps/tenders/web/src/utils/vault.ts`.
- Pessoas e Sanções em `apps/tenders/web/src/components/VaultPeopleTab.tsx` e `apps/tenders/web/src/components/SanctionsTab.tsx`.
- Destinos de avisos em `apps/tenders/web/src/utils/notifications.ts` e `apps/tenders/api/src/collector/documentNotifications.ts`.
- API e dados em `apps/tenders/api/src/routes/vault.ts`, `apps/tenders/api/src/services/vaultDocuments.ts`, `apps/tenders/api/src/services/documentUpload.ts`, `apps/tenders/api/src/services/vaultFiles.ts`, `apps/tenders/api/src/domains.ts` e `apps/tenders/api/src/db/schema.ts`.
- Novas rotas e serviços de propostas e migração aditiva a identificar na implementação.

## Estratégia de Implementação

1. Verificar a listagem e a disponibilidade do armazenamento, a validação do upload, a gravação no banco e no R2 e a abertura por link assinado. Exercitar a troca de arquivo e os erros de permissão e do armazenamento. Usar os resultados para decidir quais partes do cofre entram na nova tela.
2. Implementar a persistência de propostas e itens por conta. A grade aceita entrada em português do Brasil, quantidades fracionárias, preço unitário e desconto percentual. Calcular e arredondar o total de cada linha em centavos e somar as linhas. Ao editar o total, calcular o preço unitário correspondente e tratar explicitamente o caso de desconto de 100%. Aplicar a mesma regra na prévia e na gravação. Manter o formulário editável quando uma gravação falhar e detectar atualização concorrente antes de sobrescrever alterações.
3. Construir as grades de Documentos de habilitação e Declarações. Mostrar estado de carregamento, lista vazia, falha e nova tentativa. Na habilitação, separar os documentos atuais dos anteriores conforme a regra dos tipos existentes. A confirmação manual de uma declaração fica associada ao arquivo confirmado. Uma nova versão começa pendente e a informação da via anterior permanece com ela.
4. Mover Pessoas e Sanções para páginas próprias, acessíveis a partir da navegação de Licitações conforme o perfil. Direcionar os endereços antigos `?aba=pessoas` e `?aba=sancoes` para as novas páginas. Normalizar os avisos de vencimento já gravados e emitir novos avisos com destino específico. Conferir consumidores e testes antes de remover a antiga interface do cofre.

## Segurança, Dados e Multi-Tenant

- Resolver a conta pelo middleware autenticado. Filtrar todas as operações de propostas, itens, declarações e documentos por conta e validar a autorização também no conteúdo das rotas.
- Preservar as restrições dos documentos pessoais e das consultas de sanções por perfil. Limpar ou separar os caches da interface por conta.
- Usar Drizzle, com integridade referencial que impeça vínculos entre contas. Validar os campos de proposta, o tipo e o tamanho do arquivo antes de gravar.
- Guardar metadados no PostgreSQL e arquivos privados no R2. Gerar links temporários apenas após autorizar a abertura. Tratar falhas parciais de gravação e manter a versão anterior utilizável se a substituição falhar.
- Preservar os dados existentes, conferir o ambiente alvo antes dos ensaios e solicitar aprovação própria antes de executar migração ou publicar.

## Validações Necessárias

- Conferir as três abas com sessão autenticada, navegação por teclado, tema do app e largura de tela reduzida.
- Criar, editar, salvar e reabrir dois rascunhos independentes e conferir ordem, quantidades, descontos e totais.
- Anexar, localizar, substituir e abrir um documento de teste. Conferir histórico, validade e mensagem quando o armazenamento estiver indisponível.
- Anexar uma declaração, registrar a assinatura, recarregar, trocar de arquivo e verificar o status da nova via.
- Verificar isolamento com duas contas, regras de titular e colaborador, links antigos e notificações existentes.

## Testes Recomendados

- Regras de cálculo com quantidades fracionárias, arredondamento por linha, edição de total e desconto de 100%.
- API de propostas e itens com escopo de conta, transação, edição concorrente e tentativa de abrir registro de outra conta.
- Upload, abertura e troca de arquivo com armazenamento de teste, extensão inválida, falha do R2 e link expirado.
- Navegação e notificações com links antigos e novos, incluindo a página de Pessoas para cada perfil autorizado ou bloqueado.
- Typecheck, testes e builds de Licitações pelos comandos existentes do projeto.

## Riscos e Pontos de Atenção

- A troca de layout só resolve a parte visual. O diagnóstico integrado vai revelar se há correção pendente em upload, API, permissões ou armazenamento.
- Cálculo e gravação devem concordar ao alternar entre valor unitário e total. A operação precisa preservar os dados quando houver falha ou edição concorrente.
- O histórico de documentos e os avisos de vencimento dependem do tipo, da conta e do destinatário. A nova navegação precisa atender aos links já existentes.
- A migração deve ser compatível com dados existentes e validada antes da publicação da interface que depende dela.

## Perguntas em Aberto

- Quais falhas do cofre são reproduzidas no teste integrado e em qual etapa?
- Que ambientes de banco e armazenamento de teste estarão disponíveis para a validação integrada?

## Critérios de Aceite

- A rota Documentação exibe as três abas do protótipo e permite usar os três fluxos sem selecionar edital.
- Os rascunhos são salvos e reabertos pela conta com seus itens, preços, descontos e totais íntegros.
- A grade mostra os documentos de habilitação com busca, situação e validade. Arquivos autorizados abrem e a nova interface mantém o acesso ao histórico.
- Uma declaração anexada abre e sua confirmação manual é recuperada após recarregar. A confirmação fica associada à via correspondente.
- Pessoas e Sanções estão em páginas próprias. As permissões, os avisos e os links antigos continuam direcionando ao acesso correto.
- Os testes de isolamento por conta e perfil passam e os dados anteriores continuam disponíveis após a transição.

## Instruções Para /implementar

- Ler a task, o protótipo, `AGENT.md` e `CLAUDE.md`.
- Começar pela verificação do cofre, implementar a persistência e as três abas e conferir os links de Pessoas, Sanções e notificações.
- Registrar validações e pendências para `/finalizar`. Aplicar migração e publicar somente com as confirmações específicas do projeto.

## Validação da implementação

- Compilação da API, typecheck e build de Licitações aprovados. Os testes dos workspaces de frontend e de fronteira entre projetos passaram. A suíte da API passou com 791 testes e um teste pulado, usando a opção que desativa os testes com escrita no banco.
- No Chrome local, com a API simulada, foram conferidos o cálculo da proposta, a gravação, a reabertura, o conflito de edição, a repetição de upload após falha, a abertura por link, o registro de assinatura, a troca de via e os links antigos. O papel de colaborador foi testado na rota Pessoas.
- A leitura do PostgreSQL local em modo somente leitura encontrou zero documentos, sem a tabela de rascunhos. A configuração local não habilita o armazenamento R2. A migração preparada em `0012_documentation_workspace.sql` precisa ser autorizada e aplicada antes da validação dos fluxos de persistência. Os testes de banco para revisão, isolamento de conta e troca de via foram adicionados para essa validação.
- Pessoas e Sanções abriram em rotas próprias. Os avisos de vencimento novos e os links antigos encaminham para a seção de habilitação ou para Pessoas, de acordo com o documento.
