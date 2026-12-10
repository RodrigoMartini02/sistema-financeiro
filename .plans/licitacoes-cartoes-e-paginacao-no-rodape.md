# Plano para usar cartões e paginação no rodapé em Licitações

## Origem

- Pedido para mover a paginação ao fim dos resultados e retirar os botões de cartões e tabela.
- Opção aprovada. Exibir cartões nas telas principais de Editais e Contratos.
- Classificação `frontend-only`.

## Resumo

Mostrar os resultados em cartões e colocar a paginação depois do último resultado, tanto em desktop quanto em celular.

## Escopo

### Dentro do escopo

- Mover **Por página**, **Anterior**, o indicador de página e **Próxima** para baixo da lista.
- Retirar a alternância entre cartões e tabela das duas telas principais. Preferências de tabela gravadas anteriormente deixam de influenciar essas telas.
- Preservar **Ordenar**, filtros, tamanhos de página e abertura de detalhes.

### Fora do escopo

- API, banco, configuração e publicação.
- Listas de concorrentes e de acompanhamento.

## Leitura de Contexto

- `AGENT.md` e `CLAUDE.md` definem o fluxo.
- `SearchScreen` e `ContractsScreen` renderizam `ListPagination` antes do conteúdo. `ListView` fornece o alternador e também tem outros consumidores.
- `CompetitorScreen` reutiliza `ContractsScreen` com um fornecedor fixo.

## Impacto por Área

### Frontend

Ajustar a posição dos controles e renderizar somente cartões nas duas rotas principais. A ordenação permanece junto ao cabeçalho dos resultados.

### Backend

Reutilizar as consultas atuais.

### Banco de Dados

Sem alterações de dados ou schema.

### Infra/Deploy

Validação local. Envio ao Render depende de confirmação separada.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/screens/SearchScreen.tsx`
- `apps/tenders/web/src/screens/ContractsScreen.tsx`

## Estratégia de Implementação

1. Renderizar diretamente a lista de cartões nas duas telas principais e manter o seletor de ordenação disponível.
2. Posicionar `ListPagination` depois dos resultados. Conferir o comportamento ao navegar a partir do rodapé.
3. Manter a composição existente de `ContractsScreen` quando usada na página de concorrente e preservar os demais usos de `ListView`.

## Segurança, Dados e Multi-Tenant

Usar os mesmos contextos de conta e esfera das consultas de resultados.

## Validações Necessárias

- Rodar checagem de tipos e testes existentes do frontend de Licitações.
- Em desktop e celular, conferir a paginação após o último cartão, a troca de página, a quantidade e a ordenação.
- Conferir a abertura de detalhes e a preferência antiga por tabela. Verificar que a página de concorrente mantém seus controles.

## Testes Recomendados

Usar os testes existentes de paginação e validar visualmente uma lista com mais de uma página.

## Riscos e Pontos de Atenção

Mover o controle para o rodapé pode deixar o usuário no fim da lista ao trocar de página. Conferir se a navegação mostra os novos resultados a partir do topo da lista.

## Perguntas em Aberto

Nenhuma.

## Critérios de Aceite

- Editais e Contratos exibem cartões e a ordenação, sem os botões de visualização.
- A paginação aparece abaixo do último cartão e mantém as opções **10, 30 e 50**.
- A paginação, os filtros e a abertura de detalhes funcionam em desktop e celular.

## Instruções Para /implementar

Alterar apenas o frontend conforme o escopo e registrar as validações.
