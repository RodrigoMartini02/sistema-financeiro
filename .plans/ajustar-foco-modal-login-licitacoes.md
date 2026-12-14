# Ajustar o foco do modal de login de Licitações

Origem — comparação dos dois prints enviados pelo usuário e pedido de ajuste do modal.

O título recebe foco quando o formulário abre. O navegador desenha um contorno preto ao redor do título, visível no primeiro print. A segunda imagem é a referência para o estado inicial do modal.

A alteração é restrita ao frontend do site público. O estilo de foco do título em `apps/site/src/screens/public/tendersAuthControls.css` deve preservar o foco programático e os indicadores de foco dos campos e botões. O componente `LoginPage.tsx` controla o foco inicial e `LoginModal.tsx` gerencia Tab, Escape e a devolução de foco ao fechar.

## Validação

- Abrir o modal pelo botão “Entrar em Licitações” e pelo redirecionamento de uma rota protegida.
- Confirmar que o título focado fica sem contorno, conforme a referência.
- Usar Tab para confirmar que campos e botões mantêm o indicador de foco. Fechar com Escape e verificar a devolução de foco ao botão de origem.
- Rodar os testes e o build do site. A publicação no Render depende de autorização de envio.
