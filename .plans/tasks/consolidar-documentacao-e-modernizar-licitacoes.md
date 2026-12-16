# Task: Consolidar a documentação e modernizar Licitações

## Contexto

A área Documentação é o local de trabalho para organizar os arquivos usados em uma licitação. A empresa, os sócios e os dependentes têm cadastros próprios para os respectivos arquivos. Também é possível anexar documentos diretamente nas abas de Documentação. O catálogo definido em [Reorganizar catálogo de documentos de Licitações](reorganizar-catalogo-de-documentos-de-licitacoes.md) já estabelece as classificações e os locais de cadastro.

## Problema

A grade de Documentos de habilitação exibe apenas parte do acervo e exige que a equipe abra outras telas para localizar documentos cadastrados nos perfis. Na ficha do dependente, Documento pessoal e Procuração compartilham um seletor, e a validade aparece depois da escolha do arquivo. A leitura automática atual cobre apenas a certidão federal, a certidão trabalhista e o certificado de regularidade do FGTS. Os botões variam de formato entre as telas, e a abertura de anexos nem sempre permite conferir o conteúdo dentro do sistema.

## Objetivo

Reunir na área Documentação os arquivos que a equipe usa para habilitação, facilitar o preenchimento e a conferência das datas e uniformizar os botões de Licitações. Permitir a pré-visualização de anexos em PDF e imagem na própria tela.

## Escopo

### Dentro do escopo

1. Consolidar em Documentos de habilitação os arquivos de habilitação cadastrados nos perfis da empresa, dos sócios e dos dependentes, mais os anexos inseridos diretamente na aba. Preservar as classificações acordadas e as abas próprias de Declarações e Proposta de preço. Exibir o nome da pessoa nos documentos pessoais e manter o vínculo com o cadastro de origem. Cada arquivo continua com um único cadastro. Novos anexos, substituições e correções de datas aparecem na grade usando esse mesmo registro, inclusive para documentos já cadastrados.
2. Exibir Documento pessoal e Procuração em duas linhas sempre visíveis no formulário de cadastro e edição de dependentes. Cada linha tem sua ação Anexar. A linha da Procuração tem o campo Válido até, e a data salva aparece na coluna Validade da procuração da grade de Dependentes. Manter identificáveis os arquivos que já pertencem à ficha.
3. Executar a leitura de datas ao anexar ou substituir arquivos de qualquer tipo documental aceito em PDF, JPG ou PNG. Ler a camada de texto quando disponível e usar OCR em imagens e páginas digitalizadas. Preencher Emitido em e Válido até quando as datas forem identificadas com segurança e permitir conferência e correção antes de salvar. Disponibilizar Ler datas na edição de um documento já cadastrado, usando o arquivo armazenado. Se apenas uma data for identificada, preencher apenas o campo correspondente. Em certidão sem validade expressa, sugerir Revisar em a partir de 60 dias após a emissão confirmada, como prazo de revisão interna.
4. Modernizar os botões de todo o módulo de Licitações. Revisar Início, Editais, Contratos, Concorrentes, Meus editais, Documentação e Configurações, incluindo cabeçalhos, grades, menus e modais. Adotar um padrão comum de altura, espaçamento, cantos arredondados, peso de texto, ícones e estados de interação. Usar a cor da marca nas ações principais, borda discreta nas secundárias, área de toque adequada e nome acessível para ações com ícone e destaque próprio para ações destrutivas.
5. Oferecer Pré-visualizar em um modal centralizado para PDFs e imagens de Documentação, dos perfis e dos anexos disponíveis de Editais e Contratos, incluindo os arquivos do histórico quando disponíveis. Manter a ação Baixar acessível e o contexto da tela ao fechar a prévia.

### Fora do escopo inicial

- Alterações nos botões de Finanças e do site público.
- Mudanças no catálogo de tipos e classificações ou nas permissões de acesso.
- Geração de PDFs, emissão automática de certidões, envio a órgãos e ampliação da coleta de arquivos nas fontes oficiais.

## Impacto Previsto

### Frontend

- Grade consolidada com as classificações e os filtros da área Documentação.
- Cadastro de dependentes, campos de datas, leitura de arquivos locais e armazenados, pré-visualização e download.
- Padronização dos controles de ação de Licitações, com verificação em desktop e celular.

### Backend

- Avaliar se a listagem atual do cofre entrega todos os metadados necessários para indicar a origem dos arquivos na grade.
- Verificar como reutilizar o acesso autorizado aos arquivos armazenados e aos anexos oficiais para a leitura e a prévia.

### Banco de Dados

- Sem alteração de banco identificada inicialmente. Reutilizar os vínculos, os registros e os campos de datas existentes.

### Infra/Deploy

- Sem alteração de infraestrutura identificada inicialmente. A publicação no Render exige autorização explícita.

## Segurança e Dados

- Manter as permissões atuais e o isolamento entre contas tanto na grade quanto na leitura, na prévia e no download. A referência ao arquivo na grade usa o registro autorizado do cadastro de origem.
- Preservar o caráter privado dos documentos da empresa e das pessoas. A leitura aproveita o processamento local de arquivos e o acesso autenticado disponível no sistema.
- Preservar as datas salvas até a confirmação do usuário na edição. Diferenciar a data de validade informada no documento da data de revisão interna.
- Mudanças em `.env`, secrets e execução de migrations exigem autorização explícita.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/screens/DocumentationScreen.tsx`
- `apps/tenders/web/src/components/DocumentationFilesTab.tsx`
- `apps/tenders/web/src/components/DocumentFormDialog.tsx`
- `apps/tenders/web/src/components/PersonFormDialog.tsx`
- `apps/tenders/web/src/components/settings/DependentsSection.tsx`
- `apps/tenders/web/src/components/settings/CompanyProfileSection.tsx`
- `apps/tenders/web/src/components/settings/ProfilePersonDocumentsDialog.tsx`
- `apps/tenders/web/src/components/TenderDocumentList.tsx`
- `apps/tenders/web/src/utils/certificateReader.ts`
- `apps/tenders/web/src/utils/certificateDates.ts`
- `apps/tenders/web/src/hooks/useVault.ts`
- `apps/tenders/web/src/controls.css`
- `packages/ui/src/components/button.tsx`, referência do componente compartilhado
- `apps/tenders/api/src/domains.ts`, referência do catálogo
- `apps/tenders/api/src/routes/vault.ts` e `apps/tenders/api/src/services/vaultDocuments.ts`, caso a API precise de ajuste

## Critérios de Aceite

- Um documento da empresa, um de sócio, um de dependente e um anexado diretamente aparecem na Documentação com a classificação correta. Os documentos pessoais identificam seu titular. Um arquivo aparece uma vez, inclusive se a pessoa tiver mais de um papel.
- A grade reflete a substituição e a alteração de validade feitas na origem. As abas de Declarações e Proposta de preço mantêm suas funções.
- O mesmo formulário de cadastro e edição do dependente oferece linhas independentes para Documento pessoal e Procuração. A validade salva da procuração aparece na grade de Dependentes.
- Ao anexar ou substituir documentos de diferentes classificações, um PDF com texto, um PDF digitalizado e uma imagem com datas claras geram sugestões editáveis. Documentos ilegíveis ou com datas conflitantes mantêm disponíveis os campos manuais. A edição de arquivo existente permite reler as datas sem reenviar o arquivo.
- Uma certidão com vencimento expresso apresenta essa data em Válido até. Uma certidão sem vencimento expresso, após confirmação da emissão, oferece somente o prazo interno em Revisar em. Com apenas uma data reconhecida, apenas seu campo é preenchido automaticamente.
- As ações equivalentes usam os mesmos componentes e estados em todas as áreas do módulo. Os controles funcionam com teclado e toque, têm foco visível e cabem nos modais e nas grades em desktop e celular.
- PDFs com várias páginas e imagens abrem no modal, sem iniciar download. Baixar continua disponível. Fechar a prévia devolve o usuário ao mesmo contexto. Um arquivo indisponível recebe uma mensagem adequada.
- Uma conta só lista, lê, pré-visualiza e baixa os arquivos aos quais a sessão tem acesso.

## Perguntas Para o Planejamento

- Quais metadados da origem e do titular já estão disponíveis para renderizar e filtrar a grade consolidada, inclusive para documentos existentes?
- O mesmo acesso autorizado atende à pré-visualização e à leitura de arquivos já salvos em cada origem? Verificar as diferenças entre o cofre e os anexos oficiais.
- Como estender o componente visual de botões ao módulo inteiro e preservar o comportamento de menus, abas e outras ações existentes?
- Qual é a cobertura prática da leitura em arquivos digitalizados e multipágina dentro dos formatos aceitos?

## Instruções Para /planejar

- Usar esta task como especificação de entrada. Ler `AGENT.md`, `CLAUDE.md` e a task anterior do catálogo.
- Inspecionar os fluxos de cada origem, o catálogo, as permissões, a leitura atual e os componentes de botão antes de propor mudanças.
- Registrar o plano em `.plans/` conforme a skill. Reservar a implementação para a etapa autorizada.
