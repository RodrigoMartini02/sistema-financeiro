# Plano: Ajustar o perfil da empresa em Licitações

## Origem

- Solicitação no chat sobre o calendário da data de abertura, o acesso do titular e o limite do logo da empresa.
- Classificação `fullstack`.
- Plano e limite de 5 MB aprovados em 15/12/2026.

## Resumo

Posicionar o calendário dentro do campo de data, exibir o acesso do titular na aba Dados da empresa e ampliar o limite do logo de 500 KB para 5 MB.

## Escopo

### Dentro do escopo

- Ajustar o campo Data de abertura no modal Editar dados da empresa.
- Mostrar o nome do titular, o e-mail de login e a ação Alterar senha na aba Dados da empresa. Abrir o modal Meus dados por essa ação.
- Aceitar logos JPG e PNG de até 5 MB. Otimizar a imagem no navegador mantendo a proporção e, quando houver, a transparência do PNG. Exibir mensagens específicas para tamanho, formato e arquivo inválido.

### Fora do escopo

- Transferência de titularidade, alteração de e-mail de login e liberação de acesso para dependentes são decisões separadas.
- Cadastro de novas contas, novos formatos de logo e alterações em outros produtos são escopos futuros.

## Leitura de Contexto

- O modal Editar dados da empresa usa um portal. A regra CSS do botão de calendário depende do ancestral `.tenders-controls`, ausente no portal. O `IsoDateField` tem posicionamento próprio quando usado sem uma classe personalizada no botão.
- A aba Dados da empresa exibe os dados cadastrais da conta. O menu de usuário já carrega o perfil titular e abre o modal Meus dados, que inclui a alteração de senha.
- A identificação do titular na interface vem do vínculo autorizado da conta. Uma ficha de representante legal sem usuário vinculado fica em Dependentes.
- A interface e o serviço de logo rejeitam imagens acima de 500 KB. Os logos são armazenados no R2 com chave privada por conta. A API já verifica o formato do arquivo enviado.

## Impacto por Área

### Frontend

- Usar o posicionamento do componente de data ou um estilo aplicado diretamente no campo do modal. Reservar espaço no lado direito do input e manter foco e área de clique adequados.
- Adicionar uma seção de acesso do titular com e-mail apenas para leitura. Reutilizar a consulta do perfil e o modal Meus dados. Tratar carregamento e erro sem bloquear os dados da empresa.
- Atualizar os textos do upload. Validar o arquivo de entrada antes de processá-lo e otimizar imagens grandes no navegador sem ampliar imagens pequenas. Preservar proporção, transparência e legibilidade do logo.

### Backend

- Aplicar o limite de `5 * 1024 * 1024` bytes ao logo recebido. Validar formato e tamanho antes de gravar no armazenamento atual.
- Reutilizar os endpoints de perfil e senha já autorizados. O caminho novo na interface passa pelo mesmo fluxo de atualização de sessão.

### Banco de Dados

- O escopo usa os registros atuais e dispensa migrations. Aplicar somente as operações normais de leitura do perfil e edição autorizada quando acionadas pelo usuário.

### Infra/Deploy

- Usar a configuração existente de armazenamento. Na publicação autorizada, disponibilizar o limite da API antes de a interface exibir o limite novo.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/components/settings/CompanyDetailsDialogs.tsx`
- `apps/tenders/web/src/components/settings/CompanyProfileSection.tsx`
- `apps/tenders/web/src/components/settings/CompanyWorkspace.tsx`
- `apps/tenders/web/src/components/settings/SettingsModal.tsx`
- `apps/tenders/web/src/layout/TendersUserMenu.tsx`
- `apps/tenders/web/src/layout/TendersShell.tsx`
- `apps/tenders/api/src/services/companyLogo.ts`
- `apps/tenders/api/src/services/companyLogo.test.ts`

## Estratégia de Implementação

1. Corrigir o uso do botão de calendário no modal com o menor ajuste que funcione dentro do portal.
2. Exibir a identidade do titular e conectar a ação Alterar senha ao fluxo existente de Meus dados. Manter o foco previsível ao abrir e fechar o modal.
3. Aumentar o limite na API e na seleção do arquivo. Otimizar o logo no navegador e verificar que o resultado respeita o limite de envio. Manter o logo exibido até o servidor confirmar a troca.
4. Validar os três fluxos em Licitações. Preparar a revisão local para `/finalizar`.

## Segurança, Dados e Multi-Tenant

- Restringir a exibição e as ações aos titulares autorizados. Obter a identidade e o escopo da conta pelo fluxo autenticado existente.
- Manter a senha somente no fluxo dedicado de alteração. Usar os controles atuais de acesso e renovação de sessão.
- Validar os bytes do arquivo na API mesmo após a validação no navegador. Usar a chave e o fluxo de leitura privada existentes do R2.

## Validações Necessárias

- Executar `npm run typecheck`, `npm run build:tenders` e os testes da API de Licitações.
- Verificar em desktop e celular o ícone dentro do input, a digitação da data, a abertura do calendário e a ausência de cortes no modal.
- Confirmar com perfis de teste que o titular vê o e-mail correto e abre Meus dados, e que o dependente fica sem acesso à seção e às operações do titular.
- Confirmar no navegador que um PNG transparente e um JPG acima de 500 KB são aceitos, e que o logo se mantém após reabrir a tela. Conferir as mensagens de formato, imagem inválida e tamanho excedido.

## Testes Recomendados

- Cobrir o novo limite no teste existente do serviço de logo, com arquivo aceito acima do limite anterior e rejeição acima de 5 MB.
- Conferir que uma tentativa com arquivo inválido preserva o logo da conta e que o isolamento entre contas continua coberto pelo teste existente.

## Riscos e Pontos de Atenção

- A decodificação de imagens com dimensões grandes pode pressionar a memória do celular. Limitar as dimensões da imagem de saída e tratar falhas de decodificação ou otimização.
- O modal de senha precisa manter a relação de foco correta com Configurações, inclusive ao fechar pelo teclado.
- Uma interface publicada antes da API poderia anunciar 5 MB enquanto o servidor ainda aplica o limite anterior. A publicação no Render exige autorização explícita.

## Perguntas em Aberto

- Nenhuma para iniciar a implementação. O limite de 5 MB está aprovado.

## Critérios de Aceite

- O ícone do calendário está dentro do campo Data de abertura, à direita e centralizado verticalmente.
- A aba Dados da empresa identifica o titular e seu login. Alterar senha abre o modal Meus dados existente e o acesso respeita a permissão da conta.
- É possível enviar um logo JPG ou PNG de até 5 MB. A interface explica os erros de arquivo e preserva o logo atual quando o novo arquivo é rejeitado.

## Instruções Para /implementar

- Ler este plano e revisar os padrões existentes antes das mudanças. Trabalhar em Licitações e usar dados de teste na validação.
- Entregar as três alterações e suas verificações locais. Encaminhar a revisão para `/finalizar`.
