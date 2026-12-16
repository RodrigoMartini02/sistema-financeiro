# Plano: Consolidar a documentação e modernizar Licitações

## Origem

- Task de origem em [Consolidar a documentação e modernizar Licitações](tasks/consolidar-documentacao-e-modernizar-licitacoes.md).
- Classificação `fullstack`. A interface concentra a mudança. A API pode precisar de um acesso autorizado ao conteúdo do cofre para leitura no navegador.
- Plano aprovado no chat.

## Resumo

Reunir os arquivos de habilitação em Documentação com a classificação existente e a identificação do titular. O registro continua vinculado ao local em que foi cadastrado. Expor Documento pessoal e Procuração em linhas distintas, estender a leitura de emissão e validade aos formatos aceitos e abrir PDFs e imagens em um modal de pré-visualização. Usar um padrão de botões em todo o módulo de Licitações.

## Escopo

### Dentro do escopo

- Grade de Documentos de habilitação com os arquivos dos cadastros da empresa, dos sócios e dos dependentes, os documentos de habilitação cadastrados pelo fluxo de Contratos e os anexos adicionados diretamente na aba.
- Classificações, busca, filtro de categoria, situação, prazo e versão do documento. As abas Declarações e Proposta de preço mantêm suas funções.
- Linhas de Documento pessoal e Procuração no formulário unificado de dependentes. A validade salva na procuração alimenta a coluna correspondente da grade de Dependentes.
- Leitura de emissão e validade ao anexar ou substituir PDF, JPG ou PNG, além da ação Ler datas na edição de um arquivo existente.
- Botões de Início, Editais, Contratos, Concorrentes, Meus editais, Documentação e Configurações, incluindo ações de cabeçalho, menus, grades e modais.
- Pré-visualização de PDFs e imagens nos documentos do cofre e nos anexos disponíveis de Editais e Contratos, incluindo arquivos do edital de origem e do histórico contratual.

### Fora do escopo

- Botões de Finanças e do site público.
- Novos tipos documentais, classificações, permissões ou regras de acesso.
- Emissão automática de certidões, geração de PDFs, envio de documentos a órgãos e ampliação de cobertura da coleta oficial.

## Leitura de Contexto

- `DocumentationScreen` abre `DocumentationFilesTab` em modo de cadastro da empresa. O componente filtra o acervo por titularidade e categoria. Dados societários, documentos contábeis e habilitação técnica são consultados em modos próprios desse mesmo componente.
- O cofre devolve identificador, tipo, pessoa vinculada, situação, versão, exercício e datas. Os nomes dos sócios e dependentes já estão disponíveis na listagem de pessoas. O frontend invalida as consultas do cofre quando um arquivo ou cadastro é alterado.
- O formulário de dependentes usa um seletor único de tipo, anexa os arquivos ao salvar a ficha e registra a validade por documento. A grade exibe a validade da procuração selecionada pela regra de vigência existente.
- `DocumentFormDialog` aciona a leitura só para três tipos de certidão. O leitor já extrai texto de PDF e usa OCR em português para imagens e páginas digitalizadas. O caminho de anexos do formulário de dependentes ainda não usa esse leitor.
- Os arquivos privados ficam no R2 e o cofre emite links assinados de curta duração. Editais e Contratos usam rotas autenticadas de download, inclusive para documentos do edital de origem e dos termos contratuais.
- Licitações usa `Button` da biblioteca comum, regras de `controls.css` e controles com estilos definidos nas próprias telas. Os estilos da nova aparência devem alcançar também os modais renderizados fora do contêiner principal.

## Impacto por Área

### Frontend

- Ajustar a composição da grade a partir do catálogo e das consultas atuais do cofre.
- Integrar formulário, leitura de datas e estado do arquivo selecionado nos dois fluxos de cadastro.
- Reaproveitar o modal comum para o visualizador de PDFs e imagens. Manter o contexto e o foco de origem ao fechar.
- Revisar os pontos de entrada de ações padrão, secundárias, compactas e destrutivas usando as variantes comuns de Licitações.

### Backend

- Reutilizar a listagem e as permissões atuais. Verificar se a leitura no navegador funciona com os links assinados existentes.
- Se o navegador precisar de uma rota própria para acessar os bytes, usar o mesmo filtro de conta e a mesma autorização da rota do cofre. Ler o objeto armazenado com limite e cancelamento, entregar o tipo de arquivo validado e evitar cache compartilhado.
- Reutilizar os caminhos autenticados de download dos anexos oficiais para obter o conteúdo que o visualizador aceita.

### Banco de Dados

- Reutilizar cadastros, vínculos, versões, exercício, emissão, validade e revisão interna existentes. A mudança está planejada sem migração.

### Infra/Deploy

- Manter o armazenamento e os serviços atuais. Validar localmente antes de finalizar. Publicação no Render depende de autorização explícita.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/screens/DocumentationScreen.tsx`
- `apps/tenders/web/src/components/DocumentationFilesTab.tsx`
- `apps/tenders/web/src/components/DocumentFormDialog.tsx`
- `apps/tenders/web/src/components/PersonFormDialog.tsx`
- `apps/tenders/web/src/components/settings/DependentsSection.tsx`
- `apps/tenders/web/src/components/settings/CompanyProfileSection.tsx`
- `apps/tenders/web/src/components/settings/CompanyPartners.tsx`
- `apps/tenders/web/src/components/settings/ProfilePersonDocumentsDialog.tsx`
- `apps/tenders/web/src/components/TenderDocumentList.tsx`
- `apps/tenders/web/src/components/ContractAttachmentsDialog.tsx`
- `apps/tenders/web/src/components/NoticeFilesTab.tsx`
- `apps/tenders/web/src/utils/certificateReader.ts`, `apps/tenders/web/src/utils/certificateDates.ts` e `apps/tenders/web/src/utils/certificateOcr.ts`
- `apps/tenders/web/src/hooks/useVault.ts`
- `apps/tenders/web/src/services/vaultService.ts` e `apps/tenders/web/src/services/tendersApi.ts`
- `apps/tenders/web/src/controls.css`, `apps/tenders/web/src/layout/TendersShell.tsx` e demais telas com ações próprias
- `packages/ui/src/components/button.tsx` e `packages/ui/src/components/dialog.tsx`, conforme a revisão do padrão compartilhado
- `apps/tenders/api/src/domains.ts`, referência do catálogo e das regras de revisão
- `apps/tenders/api/src/routes/vault.ts`, `apps/tenders/api/src/services/vaultDocuments.ts` e `apps/tenders/api/src/objectStorage.ts`, se houver ajuste para ler arquivos salvos

## Estratégia de Implementação

1. Criar um modo consolidado para a grade de habilitação. Combinar os registros do cofre, do catálogo e das pessoas por identificador. Usar a categoria do tipo e apresentar Documento pessoal e Procuração na classificação de documentos pessoais. Mostrar a pessoa vinculada quando houver e preservar a categoria societária dos tipos já cadastrados dessa forma. Exibir um registro por arquivo, manter arquivos anteriores no histórico e manter exercícios contábeis identificáveis. Reaproveitar o filtro de categoria e permitir localizar pelo nome do titular ou do arquivo. O cadastro existente continua como fonte para salvar mudanças e a grade se atualiza pela invalidação do cofre.
2. Trocar o seletor único do dependente por duas linhas com ações de anexo independentes. Ligar cada data ao arquivo correspondente, inclusive quando mais de uma procuração estiver na ficha. Mostrar Válido até na linha da procuração, usar a regra atual para escolher qual validade aparece na grade e manter acesso aos anexos anteriores.
3. Estender o leitor para selecionar datas pelo contexto de emissão e vencimento. Manter as verificações específicas das certidões já cobertas e testar formatos e rótulos comuns em outros documentos. Ler o texto do PDF e usar OCR nas páginas digitalizadas ou nas imagens. Limitar o processamento por tempo e recursos, contemplar PDFs de várias páginas e descartar o resultado se o usuário trocar de arquivo ou fechar a edição. Preencher os campos reconhecidos, preservar alterações manuais e oferecer conferência pelo trecho que fundamentou a sugestão. Datas conflitantes ou ilegíveis deixam o campo disponível para preenchimento manual. Na releitura de arquivo salvo, usar o documento existente e persistir os campos apenas ao salvar. Respeitar as regras de datas e de assinatura de documentos legados. Em certidões sem validade expressa, usar a emissão confirmada para sugerir Revisar em após 60 dias.
4. Construir um visualizador reutilizável no modal do sistema. Renderizar arquivos suportados sob demanda e permitir percorrer as páginas de PDF no desktop e no celular. Usar o acesso autenticado para os arquivos do cofre e as rotas existentes para anexos oficiais. Exibir estados de carregamento e erro, manter Baixar acessível e liberar os recursos do arquivo ao fechar. Preservar o download para os demais formatos que a fonte disponibiliza.
5. Definir o padrão de botões de Licitações a partir do componente existente. Aplicar cor da marca às ações principais, contorno discreto às secundárias, estilo próprio para controles compactos e destaque para exclusões. Usar cantos arredondados, peso moderado de texto, ícones coerentes e estados de foco, seleção, espera e indisponibilidade. Revisar componentes com regras locais, incluindo os que aparecem em portais de modal. Preservar semântica, navegação e comportamento de cada controle.

## Segurança, Dados e Multi-Tenant

- Derivar a conta da sessão autenticada. Listagem, leitura, prévia e download seguem a mesma autorização do cofre.
- Manter chaves privadas de armazenamento fora da API pública e evitar cache compartilhado de documentos privados.
- Processar texto e OCR no navegador, com limites de tempo e memória. Tratar o arquivo como conteúdo e renderizar somente os formatos aceitos.
- Preservar arquivos, vínculos, datas confirmadas e versões existentes. As sugestões de leitura são editáveis antes de salvar.
- Se houver consulta nova, usar Drizzle e filtrar explicitamente pela conta da sessão.

## Validações Necessárias

- Rodar a checagem de tipos, os testes do frontend e o build de Licitações. Se a API mudar, rodar o build e a suíte aplicável da API.
- Verificar desktop e celular, incluindo PDF de múltiplas páginas, navegação por teclado, abertura e fechamento de modais e foco nos botões.
- Conferir o comportamento em duas contas fictícias se houver alteração de acesso ao conteúdo do cofre. Usar o ambiente de testes autorizado pelo projeto.

## Testes Recomendados

- Documentos da empresa, do sócio, do dependente e anexados na própria aba. Confirmar classificação, titular, busca e ausência de duplicação quando a mesma pessoa possui mais de um papel.
- Substituição e edição de validade no cadastro de origem, conferindo a atualização na grade e a identificação da versão anterior.
- Datas explícitas em PDF textual, PDF digitalizado e imagem. Incluir data só de emissão, validade explícita, datas que conflitam, imagem ilegível, troca rápida de arquivo e releitura de arquivo já salvo.
- Certidão sem validade expressa com emissão confirmada. Conferir a sugestão em Revisar em e preservar a diferença entre revisão interna e vencimento.
- Prévia de um arquivo privado, de um edital, de um contrato e de um termo do histórico. Conferir formato indisponível, falha de leitura, múltiplas páginas e a ação Baixar.
- Botões em tema claro e escuro, em grades, cabeçalhos e modais. Verificar foco visível, rótulo acessível de ícones e área de toque no celular.

## Riscos e Pontos de Atenção

- Agrupar documentos somente pelo tipo pode misturar titulares, exercícios e versões. A grade deve aproveitar as relações e o agrupamento do cofre.
- Datas como nascimento, início de vigência e assinatura podem aparecer junto à emissão e ao vencimento. Usar rótulos e contexto, com preenchimento manual quando a leitura for duvidosa.
- Arquivos digitalizados longos podem demorar. Carregar o OCR quando necessário e manter cancelamento e feedback junto ao formulário.
- Os links privados expiram e o acesso por script depende do comportamento do navegador e do armazenamento. Testar com um arquivo fictício no fluxo autorizado antes de decidir se a API precisa de uma rota de leitura.
- A biblioteca de interface também atende Finanças e o site. Delimitar a nova aparência a Licitações, incluindo modais e menus que usam portal.

## Perguntas em Aberto

- Confirmar durante a implementação se os links assinados permitem leitura dos bytes no navegador. Caso precisem de uma alternativa, reutilizar a autorização e a leitura de objetos do cofre.

## Critérios de Aceite

- A grade de habilitação mostra os arquivos cadastrados nos perfis e os inseridos diretamente na aba, com a classificação aprovada e o nome da pessoa quando aplicável. Alterações são refletidas no mesmo registro.
- Documento pessoal e Procuração têm entradas independentes no formulário de dependentes. A validade registrada aparece na grade.
- Emissão e vencimento reconhecidos aparecem como campos editáveis para todos os tipos de anexo aceitos. Ler datas funciona na edição de arquivos existentes e datas duvidosas podem ser informadas manualmente.
- Os botões seguem o mesmo padrão nas telas, cabeçalhos, grades e modais de Licitações.
- PDFs e imagens suportados abrem no modal centralizado sem iniciar download. A ação Baixar segue disponível.
- Usuários acessam apenas os arquivos autorizados para a conta. Os fluxos existentes de Declarações e Proposta de preço continuam operando.

## Instruções Para /implementar

- Usar este plano e a task de origem como especificação. Conferir `AGENT.md` e `CLAUDE.md` antes de alterar código.
- Reaproveitar os componentes, consultas e validações existentes. Fazer alterações locais e verificar os fluxos descritos.
- Encaminhar a revisão e o commit local para `/finalizar`. Alterações de banco, segredos, configuração ou publicação seguem as autorizações específicas do projeto.
