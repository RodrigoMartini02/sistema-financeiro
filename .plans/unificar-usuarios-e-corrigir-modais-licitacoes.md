# Plano de unificação de Usuários e correção dos modais de Licitações

## Origem

Plano aprovado na conversa após a publicação da [reorganização de Pessoas e Sanções](./reorganizar-pessoas-e-sancoes-licitacoes.md). O usuário relatou modais cortados, pediu que Usuários reunisse as funções de Pessoas e autorizou remover a troca de conta, com entrada pela regra atual de empresa padrão.

Classificação **fullstack e database**, no ambiente autenticado de Licitações.

## Resumo

Corrigir primeiro os modais cortados. Depois, reunir dados pessoais, anexos e acesso ao sistema em **Configurações → Empresa → Usuários**. A sessão de Licitações passa a abrir na empresa que a API resolve pelo login.

## Escopo

### Dentro do escopo

- Corrigir **Meus dados** e os modais de Licitações afetados pelo mesmo problema, inclusive formulários abertos sobre Configurações. Garantir área visível, rolagem interna e controles acessíveis.
- Consolidar em **Usuários** as funções de cadastro, papéis na empresa, gestão de documentos pessoais e acesso a Licitações. A ficha do titular também pode receber documentos pessoais.
- Preservar RG, CNH, procuração e os demais documentos pessoais existentes, com emissão, validade, revisão e histórico. Reaproveitar as ações de anexar, abrir, baixar, substituir e excluir com confirmação.
- Encaminhar os links de Pessoas e os avisos de vencimento para Usuários. Atualizar o atalho correspondente em Sanções.
- Remover **Trocar de conta** e as partes da interface de Licitações que abrem, executam ou persistem a seleção. Desconsiderar as escolhas antigas do seletor gravadas no navegador.

### Limite do escopo

A mudança se concentra em Licitações. A API e o banco desse produto mantêm os mecanismos próprios de identidade, autorização e cobrança. Sanções continua acessível em Documentação, e Perfil continua reunindo os dados da empresa.

## Leitura de contexto

- O recorte de **Meus dados** foi reproduzido no site publicado, com respostas de API simuladas, em Chromium desktop e em viewport de iPhone. O cabeçalho usa desfoque de fundo e contém o modal de posição fixa. Mover o modal para a raiz da página, durante a inspeção no navegador, eliminou o recorte nos dois tamanhos.
- Usuários já exibe o titular e os colaboradores. O backend cria o login e o vínculo de colaborador e controla a liberação ao módulo. Os papéis do cofre e os documentos pessoais estão ligados à ficha em Pessoas.
- O CPF é único por conta no cofre. O CPF do usuário pode estar ausente, e o titular pode ter um CNPJ como documento de login. A relação entre os cadastros precisa contemplar essas situações.
- Documentos, sanções e propostas usam identificadores existentes. Por exemplo, os documentos pessoais e as consultas de sanções referenciam a ficha de pessoa, e a proposta referencia o documento selecionado.
- A API resolve o colaborador pela conta do vínculo. Para o titular, a regra atual prioriza a conta padrão entre as empresas elegíveis. Hoje, a opção de troca também guarda uma escolha por aba e a envia nas requisições.

## Impacto por área

### Frontend

- Tirar o modal de **Meus dados** do contexto de posicionamento do cabeçalho. Reusar a solução já aplicada aos formulários do cofre quando for adequada. Revisar altura disponível, margens e rolagem dos diálogos sobre a página e sobre Configurações.
- Fazer de **Usuários** a entrada única. Exibir uma ficha por pessoa vinculada, com dados, papéis, documentos e estado de acesso. Exibir os cadastros documentais antigos ainda pendentes de login como **Sem acesso** dentro da mesma tela, permitindo ao titular resolver o vínculo.
- Retirar Pessoas do menu depois de incorporar suas ações em Usuários. Encaminhar /pessoas, /documentacao?aba=pessoas, ?config=pessoas e avisos já gravados. O colaborador que abrir um link antigo segue para uma tela autorizada.
- Retirar o seletor de conta, seu diálogo, a chamada de troca e a preferência antiga. Usar a empresa devolvida pela API para mostrar o contexto atual e para identificar os dados em memória.

### Backend

- Reaproveitar a criação de usuários, a gestão de acesso e a cobrança existentes. Validar o vínculo documental no servidor, a partir da conta autenticada e da identificação do titular ou colaborador pertencente àquela conta.
- Expor o vínculo entre usuário e pessoa nas leituras necessárias à ficha de Usuários. Vincular de forma transacional ao criar um acesso para um cadastro documental existente. Tratar repetição, concorrência e conflito de identificação sem duplicar cadastros ou liberações.
- Conferir os consumidores do parâmetro de conta antes de retirar dependências do seletor. Cobrança, retorno de pagamento e operações administrativas continuam usando seus identificadores e verificações próprias.

### Banco de dados

- Criar uma migration aditiva para persistir a associação entre o usuário e a ficha do cofre no contexto da empresa. Garantir unicidade por usuário e por ficha dentro da mesma conta, com integridade referencial para a ficha da conta e verificação do pertencimento do usuário pelo serviço.
- Usar o CPF válido como critério de correspondência inequívoca dentro da conta. CPF ausente, divergente ou ambíguo exige revisão do titular. CNPJ, nome e e-mail sozinhos ficam fora dos critérios de correspondência.
- Preservar os identificadores de pessoa e documento usados por anexos, sanções e propostas. A associação de cadastros existentes preserva os acessos e as permissões. O fluxo atual de habilitação cuida de criar um novo acesso quando o titular solicitar.
- Avaliar as permissões do novo vínculo conforme o modelo atual de Licitações. Validar o isolamento com a conta autenticada em todas as consultas e mutações em Drizzle. Rever a necessidade de RLS ao definir o schema, considerando que o isolamento atual é aplicado pela API.

### Infraestrutura e publicação

Testar a migration em banco isolado com dados representativos. Após autorização própria para produção, aplicar a migration antes de publicar a API que usa o novo vínculo. Publicar a interface quando a API estiver validada. A correção dos modais pode ser validada e publicada separadamente mediante autorização.

## Arquivos provavelmente afetados

- Modais e abertura em [TendersUserMenu.tsx](../apps/tenders/web/src/layout/TendersUserMenu.tsx), [OwnerProfileDialog.tsx](../apps/tenders/web/src/components/settings/OwnerProfileDialog.tsx), [MemberFormDialog.tsx](../apps/tenders/web/src/components/settings/MemberFormDialog.tsx) e [dialog.tsx](../packages/ui/src/components/dialog.tsx).
- Ficha de Usuários e componentes do cofre em [UsersSection.tsx](../apps/tenders/web/src/components/settings/UsersSection.tsx), [VaultPeopleTab.tsx](../apps/tenders/web/src/components/VaultPeopleTab.tsx), [SettingsModal.tsx](../apps/tenders/web/src/components/settings/SettingsModal.tsx), [settings.ts](../apps/tenders/web/src/utils/settings.ts) e [SanctionsTab.tsx](../apps/tenders/web/src/components/SanctionsTab.tsx).
- Destinos e contexto da conta em [TendersApp.tsx](../apps/tenders/web/src/TendersApp.tsx), [notifications.ts](../apps/tenders/web/src/utils/notifications.ts), [session.ts](../apps/tenders/web/src/services/session.ts) e [tendersApi.ts](../apps/tenders/web/src/services/tendersApi.ts).
- Vínculo e acesso na API em [schema.ts](../apps/tenders/api/src/db/schema.ts), [team.ts](../apps/tenders/api/src/services/team.ts), [vaultPeople.ts](../apps/tenders/api/src/services/vaultPeople.ts), [accountMemberCreation.ts](../apps/tenders/api/src/services/accountMemberCreation.ts), [rotas da equipe](../apps/tenders/api/src/routes/team.ts) e [access.ts](../apps/tenders/api/src/services/access.ts).

## Estratégia de implementação

1. Reproduzir e corrigir o corte de **Meus dados**. Validar o modal de perfil, Configurações, os formulários de usuário e documentos e os diálogos de confirmação. O título, o botão de fechar e as ações devem continuar alcançáveis. Quando houver um formulário sobre Configurações, Esc deve fechar a camada ativa e devolver o foco ao controle de origem.
2. Modelar e testar o vínculo da ficha documental ao login. Desenhar a resolução dos cadastros antigos antes de liberar a unificação da interface. Um vínculo inequívoco mantém a ficha já existente. Casos pendentes continuam acessíveis em Usuários para revisão, preservando arquivos e consultas.
3. Incorporar à ficha de Usuários os formulários e ações do cofre. Associar os anexos à mesma ficha quando um cadastro documental receber acesso. Colocar as ações de autenticação e de liberação na própria ficha, conforme as permissões atuais do titular.
4. Atualizar navegação, avisos, consulta de sanções e consumidores de Pessoas. Retirar a seção antiga após conferir a cobertura das funções na nova tela.
5. Retirar o seletor de conta e o código de troca em Licitações. Confirmar a entrada pela regra já aplicada pela API, inclusive com uma preferência antiga no navegador e com mais de uma empresa elegível. Conferir que as operações de cobrança ficam no contexto autorizado.

## Segurança, dados e acesso por conta

O titular continua gerenciando os dados pessoais e documentos da empresa. O servidor valida conta e permissão em cada operação, inclusive quando a interface recebe um identificador de usuário, pessoa ou documento. Habilitar ou desabilitar o login e excluir arquivos são ações independentes. O vínculo deve conservar documentos, propostas, consultas e histórico quando o acesso ao módulo mudar.

## Validações necessárias

- Abrir e fechar Meus dados, Configurações, formulários e confirmações em desktop, tela estreita, janela baixa e zoom elevado. Conferir rolagem, teclado, foco e fechar a camada ativa com Esc.
- Cadastrar usuário, editar a ficha existente, vincular cadastro documental sem login e manter acessíveis RG, CNH e procuração. Conferir anexos com vigência, revisões, versões anteriores e documentos já selecionados em propostas.
- Testar cadastros com CPF coincidente, ausente, divergente e conflitante. Repetir a operação e conferir concorrência e isolamento entre empresas. Validar que migrar um cadastro documental preserva o estado de acesso e a cobrança.
- Testar titular e colaborador, permissões de documentos pessoais, Sanções, alertas e caminhos antigos. Validar entrada com empresa padrão, seletor ausente e retorno da cobrança.

## Testes recomendados

Usar as suítes de frontend e API existentes. Cobrir os casos novos de associação e isolamento no banco e verificar, no navegador, cadastro, anexos, foco dos modais, avisos antigos e entrada com a conta padrão. Conferir a migration em banco isolado e executar a verificação de tipos e os builds afetados.

## Riscos e pontos de atenção

- Uma correspondência errada pode ligar documentos pessoais ao login de outra pessoa. Exigir correspondência inequívoca ou confirmação do titular com validação na API.
- A cobrança usa as liberações de acesso. Preservar o estado dos usuários existentes e confirmar o efeito financeiro somente nos fluxos de habilitação e revogação já previstos.
- Retirar a escolha no navegador muda o ponto de entrada de titulares que alternavam entre empresas. Conferir a regra de empresa padrão aprovada e o tratamento de escolhas antigas gravadas.
- Diálogos sobre Configurações precisam respeitar ordem visual, foco e rolagem. Validar os casos de formulário sobre modal e confirmação sobre formulário.

## Perguntas em aberto

Os três ajustes e a regra de entrada pela empresa padrão foram aprovados. A aplicação da migration e a publicação terão confirmações próprias.

## Critérios de aceite

- Meus dados e os demais modais de Licitações ficam inteiros na área visível, com rolagem interna quando necessário.
- **Usuários** reúne cadastro, documentos pessoais e acesso ao sistema. Pessoas sai de Configurações e os links existentes continuam chegando ao cadastro ou à seção correta.
- Um cadastro documental sem login pode ser associado a um acesso sem perder anexos, versões, consultas ou referências em propostas.
- A opção **Trocar de conta** deixa de existir na interface e no código de seleção de Licitações. A entrada usa a empresa resolvida pela API.
- Os testes confirmam permissões por perfil, isolamento por empresa, documentos existentes e a cobrança.

## Instruções para implementar

Começar pela correção de posicionamento dos modais. Em seguida, entregar o vínculo e a unificação de Usuários junto da preservação dos dados existentes. Por fim, retirar a troca de conta e conferir os links e o fluxo de cobrança. Validar tudo localmente ou em banco isolado antes da finalização.
