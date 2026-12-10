# Plano — Simplificar o detalhe do edital

## Origem

- Task de origem `.plans/tasks/simplificar-detalhe-do-edital.md`.
- Classificação inicial `frontend-only`.
- Salvamento aprovado pela resposta “1”.

## Resumo

O card inteiro abre os dados do edital. O detalhe dá acesso direto aos documentos publicados e mantém o acompanhamento da equipe.

## Escopo

### Dentro do escopo

- Ampliar a área clicável do card com acesso por teclado e foco visível. Preservar as ações de links e botões internos.
- Mover **Acompanhar** para o espaço da navegação no topo. Remover as setas, seus atalhos de teclado e **Abrir em página própria** no painel de editais.
- Remover **Abrir edital original** e **Sistema de origem** do cabeçalho.
- Exibir **Arquivos** como aba inicial, com o edital original e os demais documentos publicados, todos com acesso direto. Manter **Acompanhamento**.
- Remover **Resumo**, **Itens**, a mensagem sobre buscas salvas e a linha com quantidade e maior valor dos itens.
- Excluir o código que ficar sem consumidores após as remoções.

### Fora do escopo

- Mudanças no detalhe de Contratos e Concorrentes, nas regras de buscas salvas e nas permissões do acompanhamento.
- Exclusão de dados persistidos, migrations e publicação em produção.

## Leitura de Contexto

- `AGENT.md`, `CLAUDE.md` e task de origem.
- O detalhe do edital é usado tanto no painel lateral quanto na rota própria. O painel lateral também atende outros tipos de registro.
- A aba Arquivos usa `/notices/:id/files` e renderiza os registros com `TenderDocumentList`.

## Impacto por Área

### Frontend

- Cards de edital, controles do painel lateral e conteúdo do detalhe.

### Backend

- Verificar se o endpoint atual cobre o edital original e os demais documentos com links diretos.

### Banco de Dados

- Sem alteração prevista.

### Infra/Deploy

- Sem alteração prevista. Publicação exige confirmação explícita.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/components/NoticeCard.tsx`
- `apps/tenders/web/src/components/ListCard.tsx`
- `apps/tenders/web/src/components/DetailDrawer.tsx`
- `apps/tenders/web/src/components/NoticeDetailView.tsx`
- `apps/tenders/web/src/components/NoticePncpTabs.tsx`
- `apps/tenders/web/src/components/TenderDocumentList.tsx`
- `apps/tenders/web/src/screens/SearchScreen.tsx`
- `apps/tenders/web/src/screens/TrackingScreen.tsx`

## Estratégia de Implementação

1. Mapear os consumidores dos cards, do detalhe e do painel compartilhado. Vincular a área do card ao link de detalhe existente, preservando estado da rota e ações internas.
2. Ajustar os pontos de abertura do painel de editais para exibir **Acompanhar** no topo e retirar a navegação anterior e próxima, incluindo os atalhos de teclado. Preservar a rota própria e os controles dos demais consumidores do painel.
3. Abrir o detalhe em **Arquivos**. Reutilizar a listagem existente para acesso direto aos documentos publicados e validar a cobertura do edital original. Manter a aba **Acompanhamento** com observação e histórico.
4. Remover os atalhos, abas e textos previstos. Retirar componentes, estados, consultas, imports e funções exclusivos desses recursos após conferir seus consumidores.

## Segurança, Dados e Multi-Tenant

- Preservar o isolamento por conta das observações, dos status e do histórico.
- Usar os mecanismos existentes de autorização e acesso aos documentos.

## Validações Necessárias

- Conferir card por clique e teclado, foco visível e interação com links e botões internos.
- Conferir o detalhe pela busca, pelo quadro de acompanhamento e pelo link direto.
- Conferir edital original, anexos, abertura direta, lista vazia e falha de carregamento.
- Conferir seletor de status, observação e histórico. Verificar o painel compartilhado em Contratos e Concorrentes.

## Testes Recomendados

- Rodar a checagem de tipos e os testes existentes de Licitações.

## Riscos e Pontos de Atenção

- A área clicável do card pode interceptar ações internas caso as áreas interativas se sobreponham.
- A remoção da navegação precisa ser aplicada no contexto do edital, pois o painel tem outros consumidores.

## Perguntas em Aberto

- O endpoint atual fornece o edital original e todos os documentos publicados com abertura direta? Se a fonte só expuser uma página externa para algum documento, avaliar o impacto e confirmar qualquer ampliação de escopo antes de alterar o backend.

## Critérios de Aceite

- O card inteiro abre o detalhe e os controles internos mantêm suas ações.
- **Acompanhar** ocupa o espaço das antigas setas. Os controles e links removidos deixaram de aparecer no detalhe.
- **Arquivos** é a aba inicial e oferece acesso direto a cada documento publicado. **Acompanhamento** continua disponível.
- As abas e os textos removidos deixaram de ser renderizados e o código sem consumidores foi excluído.

## Instruções Para /implementar

- Usar este plano e a task de origem como referência.
- Implementar após autorização do usuário e validar pelos fluxos descritos.
- Manter a implementação local, sem commit, push ou deploy nesta etapa.
