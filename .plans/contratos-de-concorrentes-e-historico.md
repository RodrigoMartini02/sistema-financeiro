# Plano — Contratos de concorrentes e histórico do contrato

## Origem

- Task de origem em `.plans/tasks/contratos-de-concorrentes-e-historico.md`.
- Classificação `frontend-only` com as fontes e rotas de documentos existentes.
- Aprovação do plano preliminar e de seu salvamento registrada em resposta «sim».

## Resumo

Trocar a prévia de vencimentos de Concorrentes pela grade paginada de contratos do fornecedor no modal atual. Reorganizar o detalhe compartilhado com cabeçalho administrativo compacto, histórico do evento mais recente ao mais antigo e um modal de anexos por registro.

## Escopo

### Dentro do escopo

- Abrir o modal ao acionar a linha da empresa. Exibir o nome como texto comum e manter Aviso e Ações como comandos independentes.
- Usar a grade padrão de Contratos dentro do modal atual, com todos os contratos do CNPJ na esfera selecionada, incluindo vigentes e encerrados. Usar o mesmo recorte que alimenta o indicador de Contratos. A consulta é paginada e os critérios de CNPJ e esfera são automáticos.
- Retirar a prévia de Próximos vencimentos, as setas que alternam entre concorrentes e o link Abrir em página própria do modal. A grade funciona sem barra de busca ou controles de filtro.
- Abrir o detalhe atual pelo card. Ao voltar, recuperar a empresa selecionada e a página da grade.
- Trocar o bloco superior com objeto, etiquetas e atalhos por um cabeçalho compacto identificado pelo número e ano do contrato. Agrupar órgão, fornecedor, CNPJs, município e unidade, datas e valores, e referências administrativas em três colunas quando houver largura.
- Mostrar edital de origem e documentos da publicação, contrato original e termos vinculados, do mais recente ao mais antigo. Usar o formato dos cards atuais de aditivos e mostrar os dados relevantes de cada evento, incluindo assinatura, vigência, mudança de prazo e valor conforme disponíveis.
- Colocar Anexos no canto direito de cada card. O botão abre um modal centralizado sobre o histórico, com fundo escurecido e download por documento. Esse acesso substitui Arquivos do termo e a lista de arquivos separada do contrato.
- Limpar os trechos que ficarem exclusivos da prévia e dos controles retirados, verificando os consumidores dos componentes compartilhados.

### Fora do escopo

- Redesenho da página principal de Contratos, do detalhe de Editais ou dos perfis de CNPJ e Concorrentes.
- Mudanças nas regras de acompanhamento, avisos, favoritos e permissões da conta.
- Alterações de schema, na coleta, no armazenamento ou na ingestão histórica de documentos. Uma necessidade de obter ou persistir novos dados será avaliada após identificar a lacuna na fonte existente.

## Leitura de Contexto

- `CompetitorsScreen` abre a seleção pelo parâmetro de CNPJ e usa uma prévia de até cinco vencimentos. A grade principal em `ContractsScreen` renderiza `ContractCard` e usa paginação da API. O modo de tabela do perfil de concorrente é uma apresentação diferente.
- `GET /api/tenders/contracts` já aceita CNPJ de fornecedor, esfera, `includeClosed` e paginação. O indicador de Concorrentes conta os registros do fornecedor naquele recorte sem excluir empenhos. A tela geral de Contratos envia essa exclusão como comportamento padrão.
- A rota `/contratos/:chave` já usa `ContractDetailView` e retorna pela navegação do navegador. O mesmo detalhe atende o painel da tela de Contratos e os links diretos.
- O detalhe fornece o identificador do edital associado, quando conhecido, ou um link ao portal. A API já lista e autoriza downloads de arquivos por edital, contrato e termo. Algumas fontes fornecem apenas o portal, e outras oferecem parte dos documentos.

## Impacto por Área

### Frontend

- Interação da linha, painel de Concorrentes, reaproveitamento da grade e da paginação, navegação de ida e volta, detalhe compartilhado e modal de anexos.

### Backend

- As consultas e rotas de download existentes cobrem a primeira versão. Validar o recorte da listagem e o vínculo de documentos por origem. Se surgir uma lacuna, verificar primeiro a disponibilidade do dado na API e na fonte oficial.

### Banco de Dados

- Sem mudança prevista. O cabeçalho, a ordenação do histórico e a seleção de anexos usam registros existentes. Uma alteração de schema só será avaliada se houver informação nova que precise ser persistida.

### Infra/Deploy

- Publicação pelo fluxo de `/finalizar`, com autorização explícita para envio a produção.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/screens/CompetitorsScreen.tsx` e `apps/tenders/web/src/components/ListView.tsx`, para a interação da linha.
- `apps/tenders/web/src/screens/ContractsScreen.tsx`, `apps/tenders/web/src/components/ContractCard.tsx` e `apps/tenders/web/src/components/ListPagination.tsx`, como referência e pontos de reaproveitamento da grade.
- `apps/tenders/web/src/screens/ContractScreen.tsx` e `apps/tenders/web/src/components/ContractDetailView.tsx`, para o detalhe e o retorno.
- `apps/tenders/web/src/components/TenderDocumentList.tsx`, `apps/tenders/web/src/components/NoticeFilesTab.tsx`, `apps/tenders/web/src/services/contractsService.ts` e `apps/tenders/web/src/services/noticesService.ts`, para reaproveitar as consultas e o download.
- `packages/ui/src/components/drawer.tsx` e `packages/ui/src/components/dialog.tsx`, componentes verificados para reaproveitamento dos modais. Qualquer ajuste compartilhado exige verificar os demais consumidores.

## Estratégia de Implementação

1. Dar à linha de Concorrentes uma ação acessível por mouse e teclado, isolando os controles de Aviso e Ações. Usar o painel atual sem os atalhos de navegação removidos.
2. Reaproveitar os cards e a paginação de Contratos. Solicitar o CNPJ exato do fornecedor, a esfera ativa e `includeClosed=true`. Usar o mesmo tratamento de empenhos do indicador de Concorrentes. Vincular paginação e cache à conta, ao CNPJ e à esfera para evitar misturar consultas. A consulta começa ao abrir a empresa e busca a página solicitada.
3. Abrir `/contratos/:chave` pelo card e preservar a seleção e a paginação na origem para o botão Voltar. Reaproveitar o detalhe compartilhado para que a página e o painel de Contratos mostrem a mesma estrutura administrativa.
4. Montar o cabeçalho com identificação, partes, datas, valores e referências. Para o histórico, usar a data de publicação do edital e a data da assinatura do contrato ou do termo, com a data de publicação ou oficial quando ela for a referência disponível. Desempatar termos da mesma data pela sequência decrescente. Identificar registros sem data e manter uma ordem consistente com os vínculos conhecidos.
5. Ao abrir Anexos, consultar apenas os arquivos do card selecionado. Para o edital vinculado, usar o identificador da publicação. Para contrato e termo, usar a chave do contrato e a sequência do termo, quando houver. Mostrar os downloads disponíveis, o estado vazio e o erro de consulta. Quando só existir uma referência ao portal, oferecer Consultar no portal oficial dentro do modal. Garantir que fechar Anexos devolve o foco ao card e mantém o histórico aberto.

## Segurança, Dados e Multi-Tenant

- Usar as chamadas autenticadas de Licitações e respeitar a conta ativa. Aviso e Ações continuam no contexto autorizado do concorrente.
- Validar o vínculo do arquivo com a entidade correspondente antes de oferecer o download e reutilizar as rotas oficiais existentes. Exibir documentos de fornecedor pessoa física conforme a apresentação protegida atual.
- A eventual necessidade de migrations ou mudanças em `.env` exige autorização específica. A validação deve usar dados simulados ou um ambiente de teste conhecido.

## Validações Necessárias

- Comparar a soma de todas as páginas com o total do concorrente para a mesma esfera. Usar um caso com mais de uma página, registros vigentes e encerrados e, quando houver, empenhos.
- Trocar o concorrente e a esfera, acionar Aviso e Ações, abrir um contrato da segunda página e confirmar que Voltar restaura a empresa e a página.
- Conferir o cabeçalho em larguras diferentes e a ordenação de edital, contrato e termos, incluindo empate de data e registro sem data.
- Conferir abertura do modal de anexos sobre o detalhe, download individual e retorno de foco. Testar edital vinculado, edital com apenas link ao portal, contrato com arquivo, termo com arquivo e registro sem arquivos.
- Medir a abertura e a paginação por CNPJ em acervo representativo. A grade do modal consulta o acervo por fornecedor.

## Testes Recomendados

- Typecheck com `npm --workspace @fingerence/tenders-web run typecheck`, testes do workspace com `npm --workspace @fingerence/tenders-web test` e build com `npm run build:tenders`.
- Exercitar o fluxo pelo navegador em ambiente local, incluindo os dois pontos de acesso ao detalhe compartilhado.

## Riscos e Pontos de Atenção

- O total diverge se a grade herdar a exclusão de empenhos ou o filtro de vigentes da tela geral. Comparar os dois resultados sob o mesmo recorte.
- Contratos de diferentes fontes podem ter campos, termos e arquivos diferentes. Usar os dados efetivamente vinculados e distinguir ausência de arquivo de erro de consulta.
- O detalhe em painel e o modal de anexos podem disputar Escape, foco e rolagem. Validar o fechamento da camada superior e o retorno à etapa de origem.

## Perguntas em Aberto

- Quais casos reais oferecem edital ou termo apenas pelo portal oficial? A proposta para a primeira versão é usar o link oficial dentro do modal nesses casos.
- A consulta por CNPJ atinge um tempo aceitável com o volume de produção? Medir antes de considerar uma otimização de backend.

## Critérios de Aceite

- A linha do concorrente abre a grade de contratos daquela empresa na esfera ativa. Os controles internos executam suas ações separadamente.
- Todas as páginas da grade correspondem ao total exibido em Concorrentes. Busca, controles de filtro, prévia de vencimentos, setas entre empresas e atalho de página própria foram retirados do modal.
- O card abre o detalhe atual reorganizado. Voltar recupera a empresa e a página da grade. O detalhe tem cabeçalho compacto e histórico do registro mais recente ao mais antigo.
- O botão Anexos de cada card abre um modal centralizado. Os arquivos daquele registro são baixados individualmente, com indicação adequada nos casos em que a fonte disponibiliza somente o portal.

## Instruções Para /implementar

- Usar este plano e a task de origem como especificação. Ler `AGENT.md` e `CLAUDE.md` e conferir os consumidores dos componentes compartilhados antes de alterá-los.
- Reaproveitar a grade, a paginação e o download existentes. Se a validação revelar uma lacuna de fonte, persistência ou desempenho, apresentar a evidência antes de ampliar o escopo.
- Realizar as validações locais. Encaminhar o commit e a autorização para publicar pelo fluxo de `/finalizar`.
