# Task — Simplificar o detalhe do edital

## Contexto

Em Licitações, os cards das listas dão acesso aos dados do processo. O detalhe reúne dados gerais, documentos e acompanhamento da equipe.

## Problema

O acesso ao detalhe depende de um clique no texto do card. Dentro do detalhe, a navegação entre processos, os atalhos externos e as informações repetidas ocupam espaço e dificultam encontrar os documentos.

## Objetivo

Abrir o detalhe pelo card inteiro e facilitar a abertura direta do edital e dos demais documentos publicados, com acesso rápido ao acompanhamento.

## Escopo

### Dentro do escopo

- Fazer o card inteiro abrir os dados do edital nas listas, preservando as ações próprias de links e botões internos.
- Remover as setas de anterior e próximo e o link **Abrir em página própria** do topo do detalhe. Colocar o seletor **Acompanhar** no lugar das setas.
- Retirar do cabeçalho os botões **Abrir edital original** e **Sistema de origem**.
- Manter somente as abas **Arquivos** e **Acompanhamento**. Remover **Resumo** e **Itens**.
- Reunir em **Arquivos** o edital original e todos os demais documentos já publicados para o processo, com abertura direta de cada documento.
- Excluir do detalhe a mensagem sobre buscas salvas e a linha com quantidade de itens e destaque do item de maior valor estimado.
- Excluir componentes, estados, consultas e funções que ficarem sem uso em decorrência das remoções. Preservar código com outros consumidores.

### Fora do escopo inicial

- Alterações no detalhe de contratos, nas regras de buscas salvas e nas permissões do acompanhamento.
- Exclusão de dados persistidos.

## Impacto Previsto

### Frontend

- Interação nos cards, controles do topo do detalhe, abas e acesso direto aos documentos.

### Backend

- Verificar se as fontes e endpoints existentes cobrem os documentos publicados e fornecem links diretos.

### Banco de Dados

- Sem alteração de banco identificada inicialmente.

### Infra/Deploy

- Sem impacto de infra/deploy identificado inicialmente.

## Segurança e Dados

- Preservar o isolamento por conta nas observações e no histórico de acompanhamento.
- Respeitar as permissões existentes de acesso a documentos.
- Nunca executar migrations sem confirmação explícita. Nunca alterar `.env`.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/components/NoticeCard.tsx`
- `apps/tenders/web/src/components/NoticeDetailView.tsx`
- `apps/tenders/web/src/components/NoticePncpTabs.tsx`
- `apps/tenders/web/src/components/DetailDrawer.tsx`
- `apps/tenders/web/src/screens/NoticeScreen.tsx`

## Critérios de Aceite

- O detalhe abre ao acionar o card com mouse ou teclado. Acionar um controle interno executa sua própria ação.
- O topo do detalhe exibe **Acompanhar** no espaço das antigas setas. As setas, o link **Abrir em página própria** e os dois botões externos do cabeçalho foram removidos.
- O detalhe exibe apenas **Arquivos** e **Acompanhamento**. Os dois textos informativos removidos não aparecem.
- O edital e todos os documentos já publicados para o processo aparecem em **Arquivos**, e cada entrada abre o documento diretamente.
- O seletor de status, as observações e o histórico continuam funcionando conforme as permissões da conta.
- Trechos exclusivos da interface removida foram excluídos do código. Os demais consumidores continuam funcionando.

## Perguntas Para o Planejamento

- Quais fontes já fornecem a lista completa e a URL direta dos documentos, incluindo o edital original?
- Quais trechos usados pelos elementos removidos ainda têm consumidores em outros fluxos?

## Instruções Para /planejar

- Usar esta task como especificação de entrada.
- Ler `AGENT.md` e `CLAUDE.md`.
- Inspecionar os arquivos citados antes de propor alterações.
- Gerar o plano em `.plans/`.
- Não implementar código durante o planejamento.
- Não assumir staging ou PR.
