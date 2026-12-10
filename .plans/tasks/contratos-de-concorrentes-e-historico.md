# Task — Contratos de concorrentes e histórico do contrato

## Contexto

Em Licitações, o nome do concorrente abre um modal com indicadores e uma prévia de até cinco próximos vencimentos. A tela de Contratos já tem a grade paginada e aceita uma consulta por CNPJ do fornecedor e esfera. O detalhe compartilhado do contrato exibe os dados administrativos em blocos separados dos arquivos e dos aditivos.

## Problema

A prévia de Concorrentes limita a consulta aos próximos vencimentos e cria um caminho separado para acessar a lista completa. No detalhe do contrato, o objeto e os atalhos ocupam o topo, enquanto os dados administrativos e os documentos ficam espalhados pela tela.

## Objetivo

Abrir no próprio modal de Concorrentes a grade completa de contratos da empresa. Ao selecionar um contrato, mostrar um cabeçalho administrativo compacto e um histórico do mais recente ao mais antigo, com os anexos de cada registro disponíveis para baixar.

## Escopo

### Dentro do escopo

- Remover o link do nome da empresa. Acionar a linha da tabela abre o modal do concorrente. Aviso e Ações executam seus próprios comandos.
- Substituir a prévia de Próximos vencimentos pela grade usada em Contratos, no modal atual. Listar todos os contratos disponíveis para o CNPJ na esfera selecionada, incluindo vigentes e encerrados, com paginação quando necessário. Aplicar o recorte automaticamente, sem exibir busca ou controles de filtro dentro do modal.
- Retirar do topo do modal as setas que alternam entre concorrentes e o atalho Abrir em página própria. Acionar um contrato na grade abre o detalhe compartilhado do contrato.
- Substituir o bloco superior com objeto, etiquetas e botões Favoritar e Ver edital de origem por um cabeçalho administrativo compacto. Usar o número e o ano do contrato como identificação. Em telas largas, agrupar os campos em três colunas para órgão e fornecedor, datas e valores, e referências. Incluir município, unidade, CNPJs, assinatura, publicação, valores inicial e global, e os números de processo, controle e compra de origem conforme disponíveis.
- Exibir abaixo do cabeçalho um histórico em ordem decrescente de data, com edital de origem e documentos da publicação, contrato original e aditivos vinculados. Usar os cards atuais de aditivos como modelo. Apresentar os dados de cada etapa, como assinatura, vigência inicial, prorrogação e valor acrescido, no registro correspondente.
- Substituir Arquivos do termo e a lista separada de arquivos do contrato por um botão Anexos no canto direito de cada card. O botão abre um modal centralizado sobre o histórico, com fundo escurecido e um botão Baixar por documento vinculado àquele registro.
- Retirar da implementação os trechos exclusivos da prévia e dos controles substituídos, após conferir seus usos.

### Fora do escopo inicial

- Redesenho da tela principal de Contratos, da tela de Editais ou do perfil de CNPJ.
- Mudanças nas regras de acompanhamento, avisos, favoritos ou permissões da conta.
- Ingestão histórica ou obtenção de documentos que a fonte ainda não publicou.

## Impacto Previsto

### Frontend

- Tabela de Concorrentes, grade paginada no modal, detalhe compartilhado de Contratos e apresentação dos anexos por registro.

### Backend

- A consulta de Contratos já aceita fornecedor e encerrados. Há rotas de listagem e download para arquivos de contrato, termos e edital. Conferir a cobertura por fonte e os casos em que o contrato tem apenas a referência ao portal de origem.

### Banco de Dados

- Sem alteração de banco identificada inicialmente.

### Infra/Deploy

- Sem impacto de infra/deploy identificado inicialmente.

## Segurança e Dados

- Preservar a autenticação de Licitações, o isolamento das ações de acompanhamento por conta e as regras de acesso e download dos documentos.
- Associar cada anexo pelo vínculo registrado entre edital, contrato ou termo e seus documentos. Preservar a apresentação atual de documentos de fornecedor pessoa física.
- Migrations exigem confirmação explícita. Alterações de `.env` seguem autorização própria.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/screens/CompetitorsScreen.tsx`
- `apps/tenders/web/src/screens/ContractsScreen.tsx`
- `apps/tenders/web/src/components/ContractCard.tsx`
- `apps/tenders/web/src/components/ContractDetailView.tsx`
- `apps/tenders/web/src/components/TenderDocumentList.tsx`
- `apps/tenders/web/src/components/DetailDrawer.tsx`
- `apps/tenders/web/src/services/contractsService.ts`
- `apps/tenders/web/src/services/noticesService.ts`

## Critérios de Aceite

- Acionar a linha abre o modal da empresa selecionada. O nome aparece como texto comum, e os controles Aviso e Ações agem de forma independente.
- O modal usa a grade de Contratos e pagina a lista completa do CNPJ na esfera escolhida. Uma empresa com 36 contratos no recorte municipal oferece acesso aos 36, entre vigentes e encerrados. A busca, os filtros, as setas entre concorrentes, o atalho de página própria e a prévia de próximos vencimentos foram retirados desse modal.
- Acionar um contrato abre seu detalhe com o cabeçalho administrativo compacto no topo e o histórico abaixo. O histórico apresenta as etapas vinculadas em ordem decrescente de data.
- O card do contrato apresenta a vigência original. Cada aditivo mostra os dados disponíveis sobre sua assinatura e o que alterou, como nova vigência ou valor acrescido.
- O botão Anexos fica à direita do card e abre um modal centralizado sobre o histórico. Os arquivos exibidos pertencem ao registro selecionado e podem ser baixados individualmente.

## Perguntas Para o Planejamento

- Como garantir que a grade e o total do concorrente usam o mesmo recorte, considerando os padrões atuais da listagem e os tipos de contrato incluídos no indicador?
- Como lidar com contratos cujo edital está disponível apenas no portal de origem, com arquivos indisponíveis por fonte e com registros sem data ou com datas iguais?
- Quais trechos da prévia, da navegação e da página própria têm outros consumidores no sistema?

## Instruções Para /planejar

- Usar esta task como especificação de entrada e ler `AGENT.md` e `CLAUDE.md`.
- Inspecionar os arquivos citados e os vínculos de documentos antes de propor alterações.
- Gerar o plano em `.plans/`, conforme o fluxo de aprovação do projeto. A implementação começa após a aprovação do plano.
