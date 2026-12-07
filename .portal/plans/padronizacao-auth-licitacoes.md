# Plano de implementação dos modais de acesso a Licitações

## Origem

- Especificação “Ajuste: telas Entrar e Criar conta (Fin-Gerence Licitações)”, enviada na conversa, com medições de 06/12/2026.
- Planejamento e aprovação em 07/12/2026. Base `e2e7f41e`.
- Classificação **fullstack**. Os modais públicos vivem no site. O cadastro vai precisar de uma consulta cadastral de leitura na API de Licitações.

## Resumo

Padronizar tamanho, espaçamento, acessibilidade e preenchimento automático de Entrar e Criar conta em `/licitacoes/`. Criar a base de tokens do Bloco 3 com aplicação opt-in na interface de Licitações, reaproveitar os componentes do sistema e preencher dados públicos da empresa ao informar um CNPJ válido.

## Escopo

### Dentro do escopo

- Modais Entrar e Criar conta de Licitações, com integração dos estados de erro, autenticação social, links de troca de modo e controles de senha e data.
- Tokens reutilizáveis de controle. Aplicação inicial no contexto Licitações e preparação para reaproveitamento posterior no Bloco 3.
- Consulta cadastral de CNPJ anterior ao cadastro, usando a mesma fonte e normalização do Perfil e retornando só os três campos necessários.
- Testes de componente, API e navegador, com prints antes/depois dos dois modais no desktop e no mobile.

### Fora do escopo

- Redesenho dos modais de Finanças, das telas internas do Rastreador ou dos fluxos de sessão, autenticação com Google e recuperação de senha.
- Alteração dos requisitos de senha aceitos pela API ou dos contratos de login e cadastro.
- Alterações de schema, produção, ambiente e deploy. A única rota nova prevista é a de consulta cadastral para o cadastro.

## Leitura de contexto

- `AGENT.md`, `AGENTS.md` e `CLAUDE.md` da raiz, plano [estabilidade e controles do Rastreador](estabilidade-e-controles-rastreador.md) e [revisão pós-implementação](revisao-pos-implementacao-rastreador.md).
- `apps/site/src/screens/public/LoginPage.tsx` concentra as telas das duas soluções. `components/LoginModal.tsx` abre o modal com contexto de Licitações. `services/authService.ts` direciona o pedido ao produto correto e mantém o formato atual dos formulários.
- `packages/ui/src/components/form.tsx` fornece `Input`, `PasswordInput` e `Field`. `DateField.tsx` fornece máscara, calendário e `IsoDateField` com valor ISO. A escala de estilos atuais tem 32 px e o rótulo compartilhado não se associa ao campo por padrão.
- `apps/tenders/api/src/services/login.ts` aceita CPF, CNPJ ou e-mail, com desambiguação pelo e-mail quando um documento identifica vários acessos. `routes/auth.ts` exige senha de pelo menos oito caracteres. `services/registration.ts` distingue CNPJ já cadastrado de e-mail já cadastrado, com mensagem conjunta quando há conflito concorrente.
- `apps/tenders/api/src/services/companyLookup.ts` usa a BrasilAPI, valida e normaliza dados públicos de CNPJ e já tem testes com fonte simulada. `services/companyProfile.ts` consulta e grava dados da conta autenticada. A nova operação usa a fonte cadastral de leitura do mesmo serviço e uma projeção menor para o cadastro.

## Impacto por área

### Frontend

- Adicionar um escopo de estilo de Licitações com `--control-h-lg` de 40 px e `--control-font` de 14 px no desktop, 44 px e 16 px no mobile até 768 px. Usar raio compartilhado, espaçamento vertical regular de 16 px, borda `#B6C2CF`, hover `#94A3B8`, anel de foco da cor primária e variantes do tema escuro. Os tokens comuns do plano de controles podem existir com a mesma definição para uso posterior.
- Reaproveitar `Input`, `PasswordInput`, `Button` e `IsoDateField` com variantes opt-in. Usar classes reutilizáveis nos ajustes. Dar a senha e calendário alvos de pelo menos 32 × 32 px, centrados verticalmente e com rótulo acessível. Botões principal e Google têm a mesma largura, altura e raio. Links de ação têm no mínimo 32 px de altura.
- Associar cada rótulo a um ID único. Nos erros de campo, usar `aria-invalid` e `aria-describedby`; associar também a ajuda e os requisitos da senha quando aplicável. O botão de senha alterna o texto acessível e `aria-pressed`. Verificar foco inicial e retorno ao fechar, botões de ícone no teclado, Escape e foco dentro dos diálogos empilhados de termos.
- Respeitar a sequência de Tab pelos campos, aceite, envio, ações e Google. Separar os botões dos Termos e da Política do rótulo clicável do checkbox. Preservar os fluxos de troca de modo.
- Usar `username` e `current-password` em Entrar. No cadastro usar `organization` para razão social, `off` para nome fantasia, `type="email"` com `autocomplete="email"` e `new-password` para senha. Manter máscara e teclado numérico para CNPJ e data. Mostrar data em dd/mm/aaaa e enviar o mesmo ISO usado pela API.
- Mostrar checklist e força de senha em tempo real. O requisito impeditivo é o mínimo existente de oito caracteres. Letras e números são sinais de força e recomendações. Validar formulário e aceite antes de habilitar o envio. Exibir “Ex.: ABC Sistemas” para nome fantasia, padronizar “Ex.:” e manter “CPF, CNPJ ou e-mail” no login.
- Apresentar carregamento discreto no campo CNPJ. Aplicar razão social, fantasia e data retornadas somente ao CNPJ atual. Preservar edições do usuário, ignorar respostas atrasadas e permitir preenchimento manual quando a fonte falhar ou omitir valores.

### Backend

- Criar uma operação pública de leitura para o cadastro dentro da API de autenticação de Licitações. Receber somente o CNPJ, normalizar, validar os 14 dígitos e dígitos verificadores no servidor e aplicar limite por origem. Reusar o adaptador cadastral da BrasilAPI, seu timeout e as classes de erro existentes. Responder com razão social, nome fantasia e data de abertura, com os campos ausentes representados de modo estável.
- Preservar a consulta autenticada do Perfil, que atualiza a empresa vinculada à sessão. A consulta pública cadastral não persiste dados, não usa sessão e não informa se o CNPJ está cadastrado no produto.
- Tratar a mensagem específica de CNPJ já cadastrado na resposta existente de envio do cadastro e apresentar “Este CNPJ já tem conta. Entrar?” com ação para trocar de modo. Manter separados o conflito de e-mail, a resposta que não distingue os dois identificadores e os demais erros de cadastro.

### Banco de dados

A consulta cadastral de pré-preenchimento não exige schema novo. O cadastro segue usando a validação de unicidade e as gravações existentes. Nenhuma migration é prevista neste plano.

### Infraestrutura e documentação

- Reusar configuração, CORS e serviços já presentes no site e na API de Licitações. O site e a API têm publicação independente. Validar que um site novo consegue seguir com preenchimento manual enquanto o endpoint de consulta estiver indisponível.
- Documentar a operação pública de leitura, os campos retornados, o limite de uso e a origem cadastral. Se for preciso atualizar a descrição pública existente da consulta para cobrir o cadastro, apresentar a mudança de texto antes de aplicá-la.

## Arquivos provavelmente afetados

- `apps/site/src/screens/public/LoginPage.tsx`, `apps/site/src/screens/public/components/LoginModal.tsx`, componentes e estilos de autenticação do site.
- `apps/site/src/services/authService.ts`, seu teste e lógica separada de validação e preenchimento do cadastro.
- `packages/ui/src/components/form.tsx`, `button.tsx`, `DateField.tsx` e a folha de estilo de tokens que atende Licitações.
- `apps/tenders/api/src/routes/auth.ts`, `routes/deps.ts` ou a montagem das rotas, `services/companyLookup.ts` e testes da consulta, dos limites e da projeção devolvida.

## Estratégia de implementação

1. Capturar a referência visual dos dois modais em desktop e mobile. Mapear quais classes e props existentes devem ser reutilizadas sem mudar a escala de outros consumidores.
2. Definir tokens, variantes e associações acessíveis. Ajustar autocomplete, ícones, ordem de Tab, textos e validação com os requisitos existentes.
3. Conectar a operação de CNPJ ao serviço de cadastro. Disparar ao completar um CNPJ válido, cancelar ou descartar o pedido ao mudar de documento, deduplicar pedidos iguais e preencher apenas os campos ainda elegíveis. Mostrar erro no CNPJ inválido, orientação de preenchimento manual se a fonte falhar e a ação Entrar quando o envio confirmar conflito específico de CNPJ.
4. Validar a interface e os fluxos de autenticação com respostas de teste, comparar prints, documentar a rota e conferir regressões no modal compartilhado.

## Regras de negócio, validação e segurança

- Cadastro de Licitações segue empresarial. O login mantém CPF, CNPJ e e-mail. Senha tem mínimo de oito caracteres, e o aceite continua obrigatório.
- Não transmitir senha, e-mail, informações de sessão ou outros campos à consulta de CNPJ. A fonte recebe apenas o CNPJ e a resposta ao site contém os três campos cadastrais previstos. Não devolver quadro societário, contatos ou dados de contas da plataforma.
- Validar novamente o cadastro no backend. A data opcional pode ficar vazia, mas uma data preenchida precisa ser válida. Preservar os limites existentes de tamanho e o tratamento de cadastro duplicado.
- Descartar resultado do documento anterior ao editar CNPJ, trocar de modo ou desmontar o formulário. A falha da consulta cadastral não impede o envio de um formulário válido.

## Testes e critérios de aceite

- **Estilos** — verificar altura e fonte computadas de todos os inputs visíveis nos dois modais, botões principal e Google de mesma altura e alvos de senha/calendário de pelo menos 32 × 32 px. Conferir placeholders, espaçamento, tema e estados de interação.
- **Acessibilidade** — clicar nos rótulos foca o campo certo. IDs são únicos, erros estão associados ao controle e a ordem por Tab, Shift+Tab, Enter e Escape funciona nos dois modos. Conferir checkbox, links e popups de calendário/termos.
- **Chrome** — checar atributos de autocomplete por campo e observar sugestão de senha forte e oferta de salvamento em um perfil com gerenciador habilitado. Exercitar o comportamento com conta de teste ou respostas simuladas.
- **CNPJ** — testar máscara, dígito inválido, resposta válida, campos opcionais, fonte lenta ou indisponível, nova digitação durante consulta e edição antes/depois de resposta. Conferir o aviso de CNPJ já cadastrado e que conflitos só de e-mail mantêm sua própria mensagem.
- **Senha e envio** — checklist e força atualizam enquanto se digita. Com senha abaixo do mínimo, erro de outro campo ou aceite desmarcado, botão fica desabilitado. O payload de cadastro permanece compatível.
- **Evidências** — entregar oito capturas comparáveis, com antes e depois de Entrar e Criar conta em desktop e mobile, sem dados de usuários reais.

## Comandos sugeridos

```powershell
npm test
npm run typecheck
npm run build:main
npm --prefix apps/tenders/api test
npm --prefix apps/tenders/api run build
```

Ativar testes de banco apenas com ambiente de teste identificado. Usar fonte cadastral simulada nas verificações automatizadas, incluindo backend, navegador e capturas.

## Riscos e pontos de atenção

- O mesmo formulário atende Finanças. Usar contexto explícito e evitar que as dimensões novas sejam aplicadas a outros produtos sem pedido.
- Uma consulta pública mal limitada pode pressionar a fonte. Preservar o prazo e impor limite antes da chamada ao provedor. Atualizar campos só se a resposta ainda corresponder ao CNPJ que está no formulário.
- O gerenciador de senha depende do navegador e de suas preferências. Registrar o resultado observado no perfil usado no teste.
- Execute migrations somente com confirmação explícita do usuário. O ambiente atual pode estar apontando para produção.

## Perguntas em aberto

Nenhuma pergunta em aberto identificada.

## Observações para a skill implementar

Usar este plano como fonte para a tarefa independente dos modais públicos. Começar após autorização de implementação, conservar as decisões sobre CPF, senha e duplicidade e entregar os testes e prints definidos no aceite.
