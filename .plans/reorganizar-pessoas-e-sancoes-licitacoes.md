# Plano de reorganização de Pessoas e Sanções em Licitações

## Origem

Ajustes solicitados na conversa sobre Pessoas e Sanções, após a entrega de [Documentação de Licitações](./refazer-documentacao-licitacoes.md). Classificação **frontend-only**, no módulo autenticado de Licitações. Plano aprovado na conversa.

## Resumo

Colocar **Sanções** ao lado de **Declarações** em Documentação, com os mesmos componentes de tabela, situação e detalhes. Colocar **Pessoas** no grupo **Empresa** de Configurações, junto de **Perfil**. Os atalhos atuais do menu lateral dão lugar a esses destinos.

## Escopo

### Dentro do escopo

- Em Documentação, apresentar Proposta de preço, Documentos de habilitação, Declarações e Sanções, nessa ordem.
- Em Sanções, apresentar as consultas da empresa e, conforme a permissão, das pessoas cadastradas. Reaproveitar a tabela compacta, os indicadores de situação, os botões, os avisos, os estados de carregamento e erro e o modal de detalhes.
- Em Configurações, apresentar **Perfil**, **Pessoas** e **Usuários** no grupo **Empresa**. Pessoas reúne o cadastro e os documentos de sócios, representantes, procuradores e responsáveis técnicos. O titular pode cadastrar a si próprio ou outra pessoa vinculada à empresa e anexar RG, CNH, procuração e os demais tipos já disponíveis.
- Encaminhar endereços antigos e avisos de vencimento aos novos destinos.

### Limites da mudança

A entrega usa o cofre, as permissões, as consultas e os arquivos que o módulo já oferece. As alterações se concentram na navegação e na apresentação do frontend de Licitações.

## Leitura de contexto

- A tela de Documentação já usa as abas de Licitações. Documentos de habilitação e Declarações usam a mesma tabela compacta e abrem os detalhes pela linha.
- Configurações usa um modal comandado pelo parâmetro ?config=. O Perfil faz parte do grupo Empresa e a lista de seções é calculada com as permissões de GET /access.
- Pessoas já usa o formulário de pessoa e o de documentos do cofre. O serviço permite cadastrar o próprio titular, pois a pessoa é identificada pelo CPF dentro da conta.
- As consultas de Sanções já distinguem o CNPJ da empresa do CPF de uma pessoa. Os avisos de documentos pessoais gravam /pessoas. A interface também reconhece o formato histórico /documentacao?aba=pessoas.

## Impacto por área

### Frontend

Documentação ganha a aba Sanções, com carregamento sob demanda, e Configurações ganha a seção Pessoas com o padrão de navegação atual. O menu lateral apresenta Documentação e Configurações como pontos de entrada.

### Backend

Os fluxos continuam consumindo os endpoints existentes de acesso, cofre e sanções. O direcionamento dos avisos é resolvido no frontend.

### Banco de dados

Os cadastros, documentos, consultas e avisos são lidos dos registros atuais. A compatibilidade dos links é tratada na navegação.

### Infraestrutura e publicação

A publicação usa o build estático de Licitações. A autorização para publicar será tratada na finalização.

## Arquivos provavelmente afetados

- Abas e navegação de Licitações em [DocumentationScreen.tsx](../apps/tenders/web/src/screens/DocumentationScreen.tsx), [TendersApp.tsx](../apps/tenders/web/src/TendersApp.tsx) e [navigation.ts](../apps/tenders/web/src/utils/navigation.ts).
- Apresentação de consultas em [SanctionsTab.tsx](../apps/tenders/web/src/components/SanctionsTab.tsx) e [SanctionSubjectTable.tsx](../apps/tenders/web/src/components/SanctionSubjectTable.tsx). Tomar como referência [DocumentationFilesTab.tsx](../apps/tenders/web/src/components/DocumentationFilesTab.tsx) e reaproveitar o CompactTable de [ListView.tsx](../apps/tenders/web/src/components/ListView.tsx).
- Seção Pessoas em [SettingsModal.tsx](../apps/tenders/web/src/components/settings/SettingsModal.tsx), [settings.ts](../apps/tenders/web/src/utils/settings.ts) e [VaultPeopleTab.tsx](../apps/tenders/web/src/components/VaultPeopleTab.tsx).
- Destinos e testes de navegação em [notifications.ts](../apps/tenders/web/src/utils/notifications.ts), [notifications.test.ts](../apps/tenders/web/src/utils/notifications.test.ts), [settings.test.ts](../apps/tenders/web/src/utils/settings.test.ts) e [tendersUtils.test.ts](../apps/tenders/web/src/utils/tendersUtils.test.ts).

## Estratégia de implementação

1. Registrar Sanções como a aba sancoes de Documentação. Buscar os resultados quando a aba for aberta e usar o estado de consulta já existente.
2. Exibir uma linha por base consultada, agrupando as linhas pela empresa ou pessoa. Mostrar base, situação, data e indicação de consulta antiga quando aplicável. Quando houver registros, abrir os detalhes pelo clique na linha ou por Enter ou Espaço. Usar o modal centralizado já usado em Documentação e incluir o tipo, órgão, período e demais detalhes disponíveis. Preservar **Consultar agora** por assunto, **Consultar todos** para quem já tem a ação, os avisos de falha parcial, indisponibilidade e os resultados armazenados. Conferir o atalho existente para o Perfil.
3. Inserir Pessoas após Perfil em Configurações, usando a permissão manageVaultPeople. Quando as configurações forem abertas a partir da interface, usar o mecanismo existente de ?config=pessoas sobre a página atual. Adaptar o conteúdo do cofre ao espaço do modal e manter as ações de cadastrar e editar pessoas, anexar, abrir, baixar, substituir e excluir documentos, com as confirmações existentes. Quando houver um formulário ou uma confirmação sobre as configurações, somente a camada ativa trata o teclado e o fechamento.
4. Retirar os atalhos Pessoas e Sanções do menu lateral. Redirecionar /sancoes para /documentacao?aba=sancoes. Levar /pessoas e /documentacao?aba=pessoas à seção Pessoas, com /?config=pessoas como destino direto para quem tem permissão. Para o colaborador, usar Documentos de habilitação como destino de um link antigo de Pessoas. Aceitar também o formulário direto ?config=pessoas pelo controle de permissões de Configurações. Os links já gravados no sino, com ou sem o prefixo do app, passam pelo mesmo encaminhamento.
5. Conferir os usos dos componentes substituídos e retirar as renderizações das páginas antigas. Manter as rotas antigas como encaminhamentos para links salvos.

## Segurança, dados e acesso por conta

Usar as permissões existentes na navegação e conservar as verificações da API por conta. Somente o titular acessa Pessoas, os documentos pessoais e as consultas individuais. Colaboradores com acesso ao módulo podem consultar a empresa. No modal de Sanções, apresentar os dados já devolvidos pela consulta e preservar a proteção do CPF.

## Validações necessárias

- Conferir a ordem das abas e se Sanções é acessível pela aba e por endereço direto. Conferir os estados de consulta completa, parcial, indisponível, antiga e com registros.
- Abrir a linha de uma base por clique e por teclado. Conferir modal, rolagem e o retorno do foco. Validar desktop e celular.
- Abrir Pessoas como titular em Configurações. Cadastrar ou editar uma pessoa, anexar RG ou CNH e procuração, abrir e baixar os arquivos. Conferir cancelamento, confirmações e a tecla Esc. Verificar que a troca de conta apresenta os dados da conta em uso.
- Como colaborador, testar o menu, os endereços antigos, a abertura direta de Configurações e as consultas de Sanções para a empresa.
- Testar avisos pessoais nos dois formatos de link. Os avisos da empresa continuam levando a Documentos de habilitação. Conferir o link do Perfil em Sanções e o retorno de cobrança via Configurações.

## Testes recomendados

Atualizar os testes existentes de rotas, Configurações e notificações para os novos destinos e perfis. Executar os testes afetados, a verificação de tipos e o build de Licitações. Conferir em navegador os casos de teclado, modais e documentos pessoais.

## Riscos e pontos de atenção

- O modal de Configurações e os formulários de pessoa e documento tratam o teclado. Verificar o foco, a tecla Esc e a rolagem quando houver sobreposição de camadas.
- Links de vencimento já persistidos precisam ser testados junto dos novos. O redirecionamento deve respeitar a conta ativa e a permissão do titular.
- A tabela de Sanções precisa preservar a distinção entre sem registros, resultado antigo e consulta incompleta. Abrir Documentação deve ser suficiente para navegar entre as abas, com a consulta carregada ao abrir Sanções.

## Perguntas em aberto

A aprovação confirmou os destinos, o padrão visual e a manutenção dos anexos pessoais. A publicação será decidida na finalização.

## Critérios de aceite

- Sanções fica ao lado de Declarações com a tabela, os controles e o modal de detalhes no padrão de Documentação.
- Pessoas fica junto de Perfil no grupo Empresa de Configurações. O titular cadastra pessoas e gerencia seus documentos no novo local.
- Cada perfil mantém acesso às operações que sua conta autoriza. Os links antigos e os avisos chegam ao destino esperado.
- A navegação, os modais e as tabelas funcionam em desktop, celular e por teclado.

## Instruções para implementar

Começar pelos destinos e permissões, depois reaproveitar os componentes de Documentação e mover o conteúdo de Pessoas para Configurações. Atualizar os redirecionamentos e seus testes junto das rotas. Validar os fluxos de ponta a ponta antes da finalização.
