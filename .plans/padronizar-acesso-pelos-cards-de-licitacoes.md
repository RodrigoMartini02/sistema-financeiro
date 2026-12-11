# Plano — Padronizar o acesso pelos cards de Licitações

## Origem

- Pedido de revisão das grades de Licitações após a publicação de `df94c414`. Na grade do modal de Concorrentes, o card reaproveitado ainda abria o contrato pelo link no título.
- Referência `.plans/contratos-de-concorrentes-e-historico.md`.
- Classificação `frontend-only`.
- Plano preliminar aprovado por resposta «sim».

## Resumo

Padronizar a abertura de registros nas grades de Licitações pelo card inteiro e, nas tabelas, pela linha inteira. O acesso principal tem um único alvo que pode ser acionado por mouse ou teclado. Títulos, objetos, nomes e descrições são texto de leitura. Controles com funções próprias ocupam sua área e executam sua ação sem abrir o registro.

## Escopo

### Dentro do escopo

- Usar o card inteiro para abrir contratos na lista principal, no modal de Concorrentes e nos perfis de CNPJ. A área clicável inclui as margens, o espaço vazio e os dados informativos. Favoritar executa sua própria ação.
- Usar o mesmo padrão nos cards de Editais e no Kanban de Meus editais. Exibir o objeto e os nomes de órgão e fornecedor como texto comum. Acionar o card abre o detalhe pelo caminho atual. Arrastar no Kanban movimenta o item, e o controle de etapa executa a ação correspondente.
- Usar a ação da linha nas tabelas de Meus editais e dos contratos do perfil do concorrente. Aplicar a mesma regra às linhas de parceiros que abrem o perfil de CNPJ. A tabela principal de Concorrentes já tem ação de linha e entra na verificação de regressão.
- Aplicar o clique no card às buscas salvas de editais e contratos, usando a busca de resultados já existente. Edição, duplicação, exclusão, ativação e notificações têm ações próprias.
- Nas licitações vencidas, usar o edital associado como destino principal. Quando a única referência for a compra no portal oficial, usar esse destino. A consulta ao portal pode ser uma ação independente quando também há um edital vinculado.
- Na Documentação, usar a área do card para acionar a abertura já oferecida quando o arquivo estiver disponível. Edição, exclusão, emissão, histórico e download continuam acessos explícitos com seus próprios controles. Aplicar as restrições de disponibilidade já usadas pela operação de abertura.

### Fora do escopo

- Indicadores e cards informativos sem um destino de registro definido. Páginas de outros produtos, rotas públicas do site e redesenho dos detalhes.
- Mudanças na API, no banco, na coleta, no armazenamento e nas regras de autorização.

## Leitura de Contexto

- `ContractCard` é compartilhado pela tela de Contratos, pelo modal de Concorrentes e pelo perfil de CNPJ. A implementação publicada reutilizou a apresentação, incluindo o link dentro do título.
- `NoticeCard` e `TrackingBoard` já estendem o link do título sobre a área do card. A padronização deve separar o alvo que aciona o card do texto exibido e dos controles próprios.
- `CompactTable` já oferece `rowAction`, usada em Concorrentes. `ListView` reúne os modos card e tabela de perfis e de Meus editais.
- Os cards de resultados de buscas salvas, licitações vencidas e Documentação já têm destinos ou comandos principais definidos. A mudança reaproveita os mesmos destinos e regras de disponibilidade.

## Impacto por Área

### Frontend

- Componentes de card e tabela de Licitações, ações por linha, estados de foco e exemplos de navegação entre listas e detalhe.

### Backend

- Reaproveitar as consultas, rotas e operações já usadas pelos controles de abertura.

### Banco de Dados

- Sem alteração prevista. A mudança ocorre na forma de acionar os fluxos atuais.

### Infra/Deploy

- A publicação do frontend passa por `/finalizar` e autorização explícita de envio ao Render.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/components/ListCard.tsx`, `apps/tenders/web/src/components/ListView.tsx`
- `apps/tenders/web/src/components/ContractCard.tsx`, `apps/tenders/web/src/components/NoticeCard.tsx`, `apps/tenders/web/src/components/TrackingBoard.tsx`
- `apps/tenders/web/src/screens/ContractsScreen.tsx`, `apps/tenders/web/src/screens/TrackingScreen.tsx`
- `apps/tenders/web/src/components/CnpjSections.tsx`, `apps/tenders/web/src/components/WinnerCard.tsx`
- `apps/tenders/web/src/components/SavedSearchCard.tsx`, `apps/tenders/web/src/components/ContractSearchCard.tsx`, `apps/tenders/web/src/components/DocumentCard.tsx`
- `apps/tenders/web/src/screens/CompetitorsScreen.tsx`, `apps/tenders/web/src/components/ContractCardList.tsx` e `apps/tenders/web/src/components/CnpjLists.tsx` são consumidores a conferir.

## Estratégia de Implementação

1. Disponibilizar um padrão compartilhado para vincular o card ao destino principal. Separar semanticamente esse alvo do título e dos demais textos. Usar nome acessível, foco visível e ativação por teclado. Manter links e botões independentes como elementos separados do alvo principal para evitar controles interativos aninhados.
2. Migrar `ContractCard` e `NoticeCard` para esse padrão. Reaproveitar as URLs, os parâmetros e o estado de navegação já usados em cada tela. Aplicar a mesma separação ao Kanban com suporte ao arraste.
3. Reaproveitar `rowAction` nas variantes em tabela com um destino principal. Nas linhas de parceiros da página de CNPJ, usar a área inteira para alcançar o mesmo perfil que o nome abria.
4. Usar os destinos existentes em buscas salvas, licitações vencidas e documentos. Evitar duplicar a abertura principal no rodapé quando a área inteira já a oferece. Distinguir os comandos de edição, status, histórico, emissão e download. Validar cards sem destino, arquivos indisponíveis e ações em andamento antes de tornar o card acionável.
5. Conferir todos os consumidores dos componentes compartilhados e retirar as classes, atributos e handlers exclusivos da abertura antiga pelos títulos.

## Segurança, Dados e Multi-Tenant

- Manter a autenticação e as permissões das rotas e das operações de acompanhamento e Documentação. O clique no card usa o mesmo fluxo autorizado e as mesmas restrições do acesso existente.
- Usar os destinos oficiais e URLs já resolvidos pelo sistema. A navegação de card não altera consultas, conta ativa, filtros, documentos armazenados ou status.

## Validações Necessárias

- Abrir um contrato no modal de Concorrentes clicando na borda interna ou em um espaço vazio do card, e conferir que Voltar recupera o concorrente e a página da grade. Repetir pela lista principal e pelo perfil de CNPJ.
- Confirmar que a abertura por card funciona nas buscas de Editais e no Kanban, e que a linha toda abre o registro na variante em tabela. Validar o foco de teclado e Enter, e o acionamento por toque.
- Verificar que títulos, objetos, nomes de órgão e fornecedor e descrições aparecem como texto comum, com o alvo de abertura do registro separado deles.
- Testar clique em Favoritar, Aviso, menu de Ações, mudança de etapa, interruptores de buscas, controles de arquivo e arraste do Kanban. Cada comando atua sobre o próprio controle sem abrir outro destino.
- Conferir registros com link ao edital, só com link oficial ou sem destino e documentos cujo armazenamento esteja indisponível.

## Testes Recomendados

- Executar `npm --workspace @fingerence/tenders-web run typecheck`, `npm --workspace @fingerence/tenders-web test` e `npm run build:tenders`.
- Validar o fluxo pelo navegador em ambiente de teste, com cliques fora da área do título. Um teste que clica apenas no título não cobre a falha relatada.

## Riscos e Pontos de Atenção

- A área acionável do card pode encobrir controles internos. Testar empilhamento, teclado, clique e toque nos controles de cada variante.
- O Kanban combina abertura e arraste. Validar os dois gestos com o mesmo card.
- A troca do ponto de clique deve preservar o estado de navegação para evitar perda de página, recorte ou seleção na volta ao modal.
- Alguns cards podem conhecer dois destinos, ou nenhum. Usar o destino principal do fluxo atual e tratar como ação própria o atalho que tem finalidade diferente.

## Perguntas em Aberto

- Confirmar na validação a disponibilidade dos destinos em exemplos de licitação vencida sem edital vinculado e de Documentação com abertura indisponível.
- Conferir durante a implementação os demais consumidores de `ListCard` para verificar se há registros com destino principal fora dos fluxos mapeados.

## Critérios de Aceite

- Clicar em espaço vazio de um card de contrato no modal de Concorrentes abre o detalhe. O título é texto comum e Voltar recupera a página da grade.
- Nas grades com destino definido, acionar o card abre o registro. Nas tabelas, a linha é a área clicável. A mesma ação está disponível por teclado.
- Uma ação interna ou um arraste executa apenas a operação escolhida. Cards informativos e itens indisponíveis respeitam seu comportamento previsto.
- Os destinos e as regras de acesso continuam os mesmos utilizados nas rotas de detalhe, busca e abertura de arquivos.

## Instruções Para /implementar

- Usar este plano como especificação e ler `AGENT.md` e `CLAUDE.md`. Conferir consumidores antes de alterar componentes compartilhados.
- Reaproveitar a interação de linha, a navegação e os comandos existentes. Manter as mudanças restritas ao acesso e à apresentação dos textos nas grades.
- Executar as validações locais. Encaminhar o commit e a autorização de publicação ao fluxo de `/finalizar`.
