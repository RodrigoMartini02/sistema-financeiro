# Plano: Exibir o logo da empresa na barra de Licitações

## Origem

- Solicitação aprovada no chat para exibir o logo no quadrado do menu de usuário, no canto superior direito da área autenticada de Licitações.
- Classificação `fullstack`.

## Resumo

Mostrar o logo cadastrado da empresa no menu de usuário da barra superior. Atualizar o quadrado assim que a troca ou a remoção do logo for confirmada em Configurações.

## Escopo

### Dentro do escopo

- Reusar o quadrado atual do menu de usuário e exibir o logo inteiro, com a proporção preservada.
- Usar as iniciais da empresa enquanto a imagem carrega, quando não houver logo ou quando a imagem estiver indisponível.
- Permitir que o titular e os dependentes com acesso ativo consultem o logo da empresa à qual estão vinculados. Reservar a edição e a remoção ao titular.

### Fora do escopo

- Alterações na foto pessoal, nos dados cadastrais, no cadastro externo e em outros produtos são assuntos separados.

## Leitura de Contexto

- `TendersUserMenu` exibe as iniciais do usuário no quadrado e o nome da empresa abaixo do nome de usuário.
- Configurações já usa `useCompanyLogo`. A consulta tem chave por conta e a troca ou remoção atualiza o cache usado pela interface assim que a API confirma a operação.
- `GET /company/logo` resolve a conta pelo acesso autenticado. A proteção de titular aplicada ao roteador inteiro também restringe esse `GET`.
- As rotas da empresa passam pela autenticação e pelo controle de acesso de Licitações antes de chegar ao roteador da empresa.

## Impacto por Área

### Frontend

- Ler o logo no menu de usuário com o hook existente e a identidade da conta ativa.
- Reaproveitar a renderização de avatar de empresa para mostrar a imagem sem cortar. Manter as dimensões e a área clicável do botão.
- Usar o mesmo cache da edição em Configurações para refletir troca e remoção na aba atual sem recarregar a página.

### Backend

- Permitir `GET /company/logo` para membros autorizados da conta, sob a autenticação e a trava de acesso já existentes.
- Manter a proteção de titular nas demais rotas de `/company`, inclusive no envio e na remoção do logo. Reutilizar o serviço de leitura e o link privado existente.

### Banco de Dados

- A alteração usa a conta resolvida pelo mecanismo de acesso atual e o logo já armazenado no R2. O plano dispensa migration.

### Infra/Deploy

- Publicar primeiro a alteração de leitura da API e confirmar que está ativa antes de publicar a barra superior. O envio ao Render depende de autorização explícita.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/layout/TendersUserMenu.tsx`
- `apps/tenders/web/src/components/settings/UserAvatar.tsx`, se for preciso adaptar o avatar existente ao quadrado da barra
- `apps/tenders/api/src/routes/company.ts`
- `apps/tenders/api/src/routes/routes.db.test.ts`, caso a cobertura de acesso use a suíte de rotas com banco descartável

## Estratégia de Implementação

1. Configurar a leitura do logo no ponto do roteador que aceita qualquer membro com acesso válido à própria conta.
2. Conectar o menu da barra superior à consulta de logo existente e reutilizar o avatar de empresa. Manter as iniciais como alternativa imediata.
3. Validar carregamento, atualização, remoção, apresentação em celular e desktop e permissões de acesso.

## Segurança, Dados e Multi-Tenant

- Derivar a conta de `tenderAccessOf(req)` e manter o link assinado de curta duração e a resposta privada.
- Confirmar que cada membro recebe somente o logo da sua conta e que somente o titular pode substituir ou remover a imagem e acessar as demais rotas do perfil da empresa.

## Validações Necessárias

- Executar a checagem de tipos, o build de Licitações e os testes relacionados da API e da interface.
- Conferir a barra em desktop e celular com logo horizontal, logo transparente e empresa sem logo. Trocar e remover o logo em Configurações e observar a atualização na mesma aba.
- Conferir a leitura para titular e dependente autorizado, o bloqueio de escrita para dependente e a proteção da leitura para usuários sem acesso.

## Testes Recomendados

- Cobrir o acesso ao logo da própria conta e a preservação das permissões das demais rotas da empresa.
- Usar dados fictícios. Qualquer execução com escrita no banco requer autorização para o ambiente usado.

## Riscos e Pontos de Atenção

- O logo deve carregar em segundo plano para preservar a abertura da barra. Uma falha de rede ou de imagem deve exibir as iniciais sem interromper o menu.
- Preservar a proteção de titular ao registrar o `GET` separado das demais rotas da empresa.

## Perguntas em Aberto

- Nenhuma para esta implementação.

## Critérios de Aceite

- O quadrado da barra superior exibe a imagem cadastrada em Configurações, com a proporção preservada.
- O mesmo quadrado exibe as iniciais da empresa quando o logo estiver indisponível e reflete troca ou remoção na aba em uso.
- Titulares e dependentes autenticados com acesso à conta veem a imagem da própria empresa. A edição permanece disponível ao titular.

## Instruções Para /implementar

- Usar este plano e os componentes existentes no escopo de Licitações. Concluir os ajustes e as validações locais antes de `/finalizar`.
