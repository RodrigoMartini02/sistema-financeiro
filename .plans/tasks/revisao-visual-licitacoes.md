# Revisão visual e funcional de Licitações

## Contexto e problema

O módulo combina controles compartilhados, ações comerciais e barras próprias do editor. Há diferenças de alinhamento, proporção, borda, ícones e foco. O pedido de 17/12/2026 inclui testes por tela e proteção do trabalho paralelo.

## Objetivo e escopo

Uniformizar controles, estados, grids, menus, abas, diálogos, alertas e áreas de toque. Preservar identidade visual e simplicidade. Incluir as rotas, detalhes, diálogos e páginas de Configurações de acordo com as permissões simuladas.

## Impacto e segurança

Somente interface de Licitações. Revisar `apps/tenders/web/src/controls.css`, componentes, layout e telas. Consultar `packages/ui/src` como referência. Não modificar regras, conteúdo ou medidas dos documentos, API, dados reais, banco, migrações, configuração, .env, infraestrutura ou outros produtos. Sem publicação. Usar dados sintéticos em navegador sem perfil do usuário, com rede interceptada.

## Critérios de aceite

Cobrir desktop, celular, tema claro e escuro. Conferir estados de conteúdo, espera, vazio, erro e bloqueio onde existirem. Testar foco, clique em linha, controles secundários e teclado. Registrar falhas observadas, correções, evidências e limitações. Diferenciar abertura da página dos testes das ações internas.

## Questões e instruções de planejamento

O padrão de referência existe em Documentos da empresa. Aplicar a ações compactas reconhecíveis com texto de ajuda. Preservar texto nos comandos principais. Seguir AGENT.md e CLAUDE.md, consultar a implementação antes de propor mudanças e manter o escopo aprovado em [plano](../revisao-visual-licitacoes.md).

## Checklist de execução

- [x] UI-01 Início — Indicadores, atalhos e gráficos
- [x] UI-02 Editais — Busca, filtros, cards, tabela e paginação
- [x] UI-03 Contratos — Busca, filtros, cards e tabela
- [x] UI-04 Contrato — Detalhe, anexos e vigência
- [x] UI-05 Concorrentes — Monitoramento, pesquisa e cadastro
- [x] UI-06 Concorrente — Detalhe, abas e contratos
- [x] UI-07 CNPJ — Indicadores e listas
- [x] UI-08 Edital — Detalhe, abas, arquivos e acompanhamento
- [x] UI-09 Minhas buscas — Nova busca e ações de lista
- [x] UI-10 Favoritos — Redirecionamento legado
- [x] UI-11 Meus editais — Quadro, filtros e vistas
- [x] UI-12 Clientes — Ficha, população, contatos e histórico
- [x] UI-13 Produtos e serviços — Cadastro, cobrança e vínculos
- [x] UI-14 Materiais comerciais — Cadastro, tipos e arquivo
- [x] UI-15 Tabelas de preços — Tabela, versão e simulador
- [x] UI-16 Orçamentos — Destinatário, itens, preços, histórico e prévia
- [x] UI-17 Documentos — Biblioteca, histórico, criação e editor
- [x] UI-18 Preparar licitação — Requisitos, arquivos, propostas e sanções
- [x] UI-19 Empresa — Cadastro e conferência
- [x] UI-20 Dependentes — Pessoas e permissões
- [x] UI-21 Documentos da empresa — Documentos, anexos e prévia
- [x] UI-22 Modelos de documentos — Biblioteca e editor
- [x] UI-23 Timbrados — Biblioteca e papel
- [x] UI-24 Integrações de IA — Provedores e estados
- [x] UI-25 Assinatura — Plano e histórico
- [x] UI-26 Contas habilitadas — Administração e filtros
- [x] UI-27 Coleta — Status e execuções
- [x] UI-28 Página inexistente — Recuperação da navegação
- [x] UI-29 Acesso restrito — Colaborador sem acesso
- [x] UI-30 Assinatura vencida — Bloqueio e orientação
- [x] UI-31 Falha de acesso — Mensagem e nova tentativa
- [x] UI-32 Carregamento — Retorno enquanto aguarda

## Progresso

- Inventário inicial em `c51861cf`. O controle de versões mostra uma alteração anterior em `.plans/tasks/comercial-orcamentos.md`, fora do escopo. A matriz inclui o redirecionamento de Favoritos e cinco estados de rota ou acesso.
- Etapa 1 concluída. Registradas 128 capturas iniciais com perfis descartáveis, dois tamanhos e dois temas. Os dados fictícios incluem títulos, razão social e nomes de arquivos extensos. A API foi interceptada sem acesso a serviços reais.
- Etapa 2 concluída. Os controles de Licitações passam a compartilhar as medidas e o foco em campos, portais, abas, paginação e listas. O padrão de ícones de Documentos da empresa foi reaproveitado para ações compactas.
- Etapa 3 concluída. Revisados os formulários e as ações de busca, preparação, Comercial, bibliotecas, Configurações e editor. O primeiro build e a primeira verificação de tipos passaram, junto com os 284 testes de tenders-web. A prova móvel gerou PDF e Word a partir de um orçamento local e revelou alvos de toque reduzidos, corrigidos antes da matriz final.
- Etapa 4 concluída. Todos os 32 cenários passaram em desktop (1440 × 940) e celular emulado (390 × 844), nos temas claro e escuro. A matriz de 128 combinações tem 520 capturas finais e 128 referências iniciais. As telas afetadas por novos ajustes foram testadas outra vez nos quatro perfis.
- A coleta retornava a quantidade, mas o histórico não montava os cartões. A rota de Configurações fornecia um contêiner nulo ao virtualizador. A lista agora usa a rolagem da janela. Os testes exigiram que a execução simulada e a descrição do erro fossem exibidas.
- Em Assinatura, o componente compartilhado recebeu uma opção para renderizar botões nativos e ganchos de estilo. Só Licitações ativa essa opção e aplica os estilos. O formulário compartilhado também associa os rótulos aos campos com identificadores. Não foram alteradas rotas, transações ou regras de cobrança.
- A medição mostrou contraste insuficiente em textos herdados no tema escuro, dicas de campos e controles ativos. A nova rodada não identificou ocorrências no conjunto analisado. A medição cobre texto em fundos sólidos e não substitui auditoria completa de acessibilidade.

## Registro por tela

O checklist indica os cenários percorridos. A coluna de evidência descreve as interações efetivas. A busca atual de editais e contratos usa cartões. O modo tabela foi exercitado em Meus editais e as grades foram verificadas nas outras listagens.

| Tela | Evidência e ajuste |
| --- | --- |
| UI-01 Início | Conferi indicadores, gráfico de publicações e funil. Abri o menu e as notificações, fechei com Escape e troquei o tema. O cabeçalho tem ícones alinhados e dicas de ação. |
| UI-02 Editais | Pesquisei um termo longo, abri a ordenação, os filtros no celular e avancei até a segunda página. Ampliei os controles das etiquetas e ajustei o contraste dos valores em reais. |
| UI-03 Contratos | Testei busca, ordenação, filtros e página seguinte com contrato fictício. Acertei o espaço do seletor de quantidade e o foco na paginação. |
| UI-04 Contrato | Abri os anexos do contrato e conferi o aviso de ausência de arquivos. O órgão extenso quebra em linhas e o diálogo mantém o comando de fechar acessível. |
| UI-05 Concorrentes | Abri cadastro e menu da linha. Ajustei o campo de pesquisa de contratos, os nomes das ações compactas e as dicas do formulário. |
| UI-06 Concorrente | Percorri visão geral, contratos e órgãos clientes com teclado e toque. Separei a métrica de valor no celular, corrigi textos escuros e o atalho de retorno. |
| UI-07 CNPJ | Alternei fornecedor e órgão com números altos e nome longo. Verifiquei foco, contraste e leitura dos indicadores. |
| UI-08 Edital | Abri acompanhamento, selecionei uma etapa e segui o vínculo de cliente. Alinhei o comando de vincular e corrigi o contraste do contador de caracteres. |
| UI-09 Minhas buscas | Alternei editais e contratos e abri Nova busca. A escolha de critérios ganhou altura de toque e contraste, inclusive no diálogo. |
| UI-10 Favoritos | Confirmei que o endereço antigo redireciona para Meus editais e abre o detalhe do cartão. |
| UI-11 Meus editais | Abri o edital no quadro e na tabela, testei o retorno e o foco da linha. Ajustei a legibilidade das colunas vazias e os controles da lista. |
| UI-12 Clientes | Busquei pelo nome, abri a ficha, incluí contato e voltei com o filtro preservado. Iniciei o orçamento a partir do cliente, alterei itens, conferi preços e gerei os arquivos de teste. |
| UI-13 Produtos e serviços | Testei cadastro, edição pela linha e pelo lápis, situação arquivada sem resultados e erro de consulta simulado. Uniformizei campos, vínculos e ação de edição. |
| UI-14 Materiais comerciais | Conferi cadastro, edição e substituição de arquivo. O nome longo do anexo pode quebrar em linhas e o botão de edição permanece independente. |
| UI-15 Tabelas de preços | Abri o simulador pela linha, alterei população e seleção, conferi o total, voltei e abri a nova versão e a nova tabela. Padronizei seletores e campos numéricos. |
| UI-16 Orçamentos | Abri a revisão pela lista, conferi o resumo e voltei para criar outro orçamento. Ampliei as opções recolhíveis e a remoção de itens. A emissão foi testada no fluxo de Clientes. |
| UI-17 Documentos | Testei histórico, link de edital, seleção de texto, abertura da linha, editor, negrito, ajuste de página, zoom, duplicação e novo documento. Reorganizei filtros e ações. |
| UI-18 Preparar licitação | Expandi sanções indisponíveis, abri o formulário de exigência e a proposta. Revisei alertas, campos de item, ação de remoção, totais e rótulos no tema escuro. |
| UI-19 Empresa | Abri pendências, edição da empresa e inclusão de sócio. Expandi dados pessoais e endereço. Ajustei o acesso à conferência e os controles do formulário. |
| UI-20 Dependentes | Pesquisei na lista vazia, abri cadastro e tentei salvar sem os campos obrigatórios. Ajustei a leitura da mensagem vazia e o contraste dos títulos. |
| UI-21 Documentos da empresa | Abri o envio de documento e a conferência de exercícios e certidão. Verifiquei campos, botão de arquivo, diálogo, contrastes e estados sem registros. |
| UI-22 Modelos de documentos | Testei histórico, seleção, editor de modelo, formatação, zoom, duplicação e galeria inicial. Mantive ações primárias com texto e ícones com dicas na grade. |
| UI-23 Timbrados | Testei histórico, seleção, editor de papel, zoom, inserção de texto de teste, duplicação e criação. Revisei os alvos de toque e o contraste da ferramenta ativa. |
| UI-24 Integrações de IA | Preenchi uma chave fictícia sem salvar ou testar conexão. Conferi estado dos provedores e botões habilitados e desabilitados. Corrigi a leitura no tema escuro. |
| UI-25 Assinatura | Abri o modal, selecionei cartão, débito, recorrente e PIX com toque e teclado, depois abri Meus dados. Corrigi alvos e rótulos. Nenhum dado financeiro foi preenchido ou enviado. |
| UI-26 Contas habilitadas | Filtrei uma conta de teste por nome e conferi o cartão e o controle de acesso sem alterar permissões. |
| UI-27 Coleta | Corrigi o histórico que informava o total sem mostrar registros. Testei a rolagem da página e a expansão do erro da execução de teste. |
| UI-28 Página inexistente | Voltei ao início pelo novo comando, com área de toque e nome coerente com a navegação. |
| UI-29 Acesso restrito | Simulei um acesso sem permissão. Conferi a orientação e o foco por Tab em Sair, sem encerrar a sessão. |
| UI-30 Assinatura vencida | Simulei assinatura vencida para colaborador. Conferi a orientação e o foco por Tab em Sair. |
| UI-31 Falha de acesso | Simulei falha ao consultar acesso e repeti a consulta pelo botão. Reforcei contraste e quebra da mensagem. |
| UI-32 Carregamento | Mantive a resposta de acesso pendente e verifiquei a mensagem de espera sem ações indevidas. |

## Testes e evidências

- O relatório local está em `%USERPROFILE%\.codex\visualizations\2026\12\17\01a2849a-d023-72d1-858d-55ad6d1c6cc0\licitacoes\index.html`. A pasta inclui o roteiro, as capturas, a matriz, JSONs com medidas, arquivos exportados e logs. O próprio relatório foi testado nos dois tamanhos.
- O orçamento de teste reutilizou o cliente e a população de 18.000 habitantes. Os quatro PDFs e quatro DOCX foram lidos novamente. O título, destinatário e total de R$ 39.600,00 foram verificados. Os cálculos usaram as funções locais da aplicação.
- `npm run typecheck`, `npm test`, `npm run build`, `npm run build:tenders`, `npm --prefix apps/tenders/web run typecheck`, `npm --prefix apps/tenders/web test` e `git diff --check` passaram. Foram 699 testes do repositório, incluindo 286 do frontend de Licitações. Dois testes novos cobrem ações compactas e paginação sem destino.
- A última versão da matriz não apresentou erros de execução, rolagem horizontal da página ou alertas nas verificações de texto e nome acessível executadas. As barras do editor e grades extensas podem rolar internamente. Antes e depois podem divergir nos dados, pois foram adicionadas simulações para testar novas interações.
- Sem script de lint na raiz ou em tenders-web. O Vite avisou sobre pacotes acima de 500 kB. Testes limitados ao motor Chromium com emulação de toque, respostas interceptadas, dados fictícios e perfis de acesso simulados. O roteiro não cobre todas as combinações de permissões, navegadores ou dispositivos físicos.
- Sem conexão a serviços reais de cobrança, IA, coleta, armazenamento ou bancos. Nenhuma alteração em ambiente, migrações ou dados reais. A alteração prévia de 20 linhas no checklist do Comercial foi preservada.

## Finalização local

- Rodrigo autorizou o commit local desta revisão em `main`, sem push ou deploy. O escopo inclui 48 arquivos do frontend de Licitações, três componentes compartilhados de pagamento, o plano e este checklist.
- A finalização repetiu `npm run typecheck`, `npm test`, `npm run build` e `npm run build:tenders`. Também passaram `npm run build:main` e `npm run test:build`. Foram 699 testes da suíte e três testes adicionais dos builds, sem falhas ou testes ignorados.
- As capturas e os arquivos de teste permanecem na pasta local de evidências. O checklist do Comercial fica fora deste commit.
