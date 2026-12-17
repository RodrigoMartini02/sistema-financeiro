# Orçamentos com cliente, modelo e grade da proposta

## Origem

- Solicitação de Rodrigo em 17/12/2026 após a simplificação de Produtos. Referência funcional em COM-004, complementada pelas decisões do usuário sobre o fluxo de orçamento.
- Classificação **fullstack**, no módulo Licitações.

## Resumo

Em Orçamentos, o comercial seleciona o cliente e o modelo salvo. Se quiser, vincula um edital da lista Vou participar. Digita os itens diretamente na mesma tabela da Proposta de preços de Licitações. O sistema preenche as variáveis e usa o texto, o layout e o timbrado do modelo.

## Ajustes confirmados durante a prévia local

As instruções posteriores de Rodrigo substituem a seleção de produto e os controles adicionais da ficha original. Cliente e Modelo são seletores simples. A primeira linha começa com unidade mês e quantidade 12, ambas editáveis. O descritivo é texto livre. Adicionar item, excluir, desfazer, cálculo por unitário ou total e desconto vêm da grade de Licitações. O desconto de 100% permite manter um item sem cobrar.

A ficha não exibe campo de duração, condições de entrega, outras condições, anexos, agrupamento, barra de rascunho ou seletor de produto. Os textos ficam no modelo. As condições obrigatórias ausentes impedem a emissão. Os arquivos de revisões anteriores e seus vínculos continuam disponíveis.

Salvar rascunho grava a revisão e mantém a ficha aberta sem aviso de sucesso. Só Pré-visualizar abre o modal. Em rascunhos salvos, o rodapé do modal permite baixar o PDF e usar Salvar para registrar a emissão. Em revisões emitidas, a prévia utiliza o PDF já armazenado. Os novos orçamentos geram somente PDF. O histórico e os arquivos antigos continuam preservados.

## Escopo

### Dentro do escopo

- Uma ficha com cliente, modelo e tabela de itens livres. Data inicial de hoje, responsável derivado do usuário autenticado, validade e duração com valores iniciais atuais e prazo de 12 meses editável. Reaproveitar a população do cliente e a tabela vigente. Pedir decisões de preço somente se forem necessárias.
- Reaproveitar a grade editável de Licitações, incluindo quantidade, unidade, valor unitário, desconto e total. Exibir o resultado e as pendências perto dos itens. Desconto integral mantém a linha sem cobrança. Excluir retira a linha. Preservar a leitura dos agrupamentos, modalidades de horas, cotações e rateios anteriores.
- Vincular o modelo de documento da conta, guardar sua revisão e preencher as variáveis de cliente, empresa e proposta, inclusive a tabela de preços, valor e valor por extenso. Preservar a composição do modelo. Tratar campos obrigatórios sem repetir dados já cadastrados.
- Manter opções úteis de exceção sem caixas permanentes. Preservar busca, contexto, acesso ao histórico de revisões e exportação.

### Fora do escopo

- Novo cadastro de preços, regras novas de dimensionamento ou vínculo automático de serviços sem configuração. A revisão ainda exige o vínculo com uma versão de tabela vigente pelo esquema atual. A única versão vigente é selecionada automaticamente. Os valores dos itens livres são os digitados, sem atribuição de tarifa ao produto.
- Alterar documentos, modelos existentes, orçamentos anteriores, cadastros reais, Clientes, contratos, ambientes ou produção. A única migração autorizada nesta etapa é a 0029 no PostgreSQL descartável. Revisão em celular adiada por Rodrigo.

## Leitura de contexto

O formulário atual pede textos que deveriam vir do modelo. O gerador comercial cria conteúdo próprio fixo. A grade editável de Proposta de preços está em ProposalDraftsTab e o editor já interpreta a variável proposal.items. O servidor comercial resolve cliente, parâmetros de preço e valores no salvamento. A revisão guarda uma cópia dos dados em JSON. O modelo e o timbrado podem ser lidos por conta e revisão no editor.

## Impacto por área

### Frontend

Extrair a grade de itens para uso nos dois fluxos. Reaproveitar o seletor de cliente e a listagem de modelos do editor. Simplificar a ficha comercial e vincular a prévia e a exportação à revisão salva.

### Backend

Validar o modelo, o usuário e os dados da conta. Calcular totais no servidor e guardar os dados necessários para reproduzir cada revisão. Manter compatibilidade com revisões anteriores.

### Banco de dados

Usar as revisões e o JSON atuais. Para permitir a emissão só em PDF, a migração 0029 altera a restrição do par PDF e Word. Os arquivos existentes continuam vinculados. A alteração foi autorizada somente no banco descartável. Os filtros por conta e as permissões permanecem iguais.

### Infra e publicação

Sem alteração em serviços ou configurações. Sem push ou implantação.

## Arquivos provavelmente afetados

- Interface em apps/tenders/web/src, principalmente components/ProposalDraftsTab.tsx, components/commercial/QuoteForm.tsx, QuoteItems.tsx, quoteDocument.ts, QuotePreview.tsx e screens/QuotesScreen.tsx. Referências em components/documents/studio.ts, NewDocument.tsx e variables.ts.
- API em apps/tenders/api/src, principalmente routes/commercial.ts e services/commercialQuote.ts, commercialQuotes.ts, commercialSnapshot.ts. Referências em documentFields.ts, documentStudio.ts e documentInput.ts.
- Testes comerciais e da geração de documentos. Sem alterações previstas no site público, Finanças ou pacote comum.

## Estratégia de implementação

1. Preservar os testes e o formato das revisões anteriores. Integrar a referência ao modelo e validar seu uso no servidor, sem confiar em texto ou valores financeiros do cliente HTTP.
2. Compartilhar a grade, preservando o uso de Licitações. Adaptar as linhas de orçamento e as ações de isenção e exclusão com as regras de cobrança existentes.
3. Concentrar o trabalho do vendedor em selecionar cliente e modelo, escolher o edital quando necessário e digitar os itens. Derivar dados e manter opções ocasionais acessíveis. Indicar claramente quando faltarem preços, dados ou variáveis.
4. Conferir gravação do rascunho sem abrir o modal, prévia, emissão em PDF e preservação das revisões anteriores.

## Segurança, dados e multi-tenant

Aplicar a conta autenticada ao cliente, modelo, timbrado, materiais, tabela e orçamento. Preservar a trava de versão. Não repassar dados de outras contas nem preencher um novo documento com dados do cliente que serviu de exemplo no modelo. Não usar dados reais, arquivos reais ou credenciais de produção.

## Validações necessárias

Tipos, testes e builds das áreas afetadas. Navegador desktop isolado nos temas claro e escuro. Testes de banco apenas no PostgreSQL descartável expressamente autorizado, com dados fictícios e armazenamento em memória.

## Testes recomendados

- Comparar fluxo de Licitações e orçamento. Conferir seleção, edição numérica, prazo mensal de 12 meses e alteração, descontos, isentar, excluir, rateio, horas cotadas e totais anteriores.
- Cliente e modelo de outra conta, bloqueio de campos obrigatórios, variáveis do cliente, tabela, valor e extenso. Alterar o modelo após salvar e verificar se o histórico continua fiel.
- Rascunho, revisão, prévia, emissão, download e retorno à lista. Sem gravações ou envios externos.

## Riscos e pontos de atenção

O preço mensal precisa indicar a multiplicação pelo prazo sem contar meses duas vezes. Não confundir horas apenas cotadas com serviço isento. O modelo deve conter a variável de tabela para a proposta sair completa. Preservar os valores antigos mesmo que um novo modelo ou preço se torne vigente.

## Perguntas em aberto

A integração dos produtos novos nas tabelas de preços segue separada.

## Critérios de aceite

- [x] Cliente e modelo alimentam o documento sem exigir cadastro de produto. O descritivo aceita texto livre.
- [x] A mesma grade atende Licitações e Orçamentos. Os totais e as exceções comerciais estão corretos.
- [x] O documento segue o modelo vinculado e a revisão anterior permanece reproduzível.
- [x] Testes de isolamento, prévia e PDF passam nos dois temas em desktop.
- [x] Somente Pré-visualizar e Salvar rascunho aparecem no rodapé da ficha. A prévia exibe o download no modal, com Salvar no canto inferior direito quando a emissão está pendente. A tela intermediária foi removida.

- [x] A lista principal segue a tabela de Clientes e Produtos. A linha inteira abre a ficha e a volta restaura a posição, o foco e os filtros.

## Instruções para /implementar

Conservar o commit de Produtos separado. Preservar o checklist comercial paralelo. Executar e validar localmente sem publicação e sem alterações de ambiente. A 0029 foi autorizada somente para o teste isolado.

Plano e implementação local aprovados por Rodrigo em 17/12/2026. Autorizados teste no PostgreSQL descartável e prévia local.

## Registro de execução local em 17/12/2026

Os registros abaixo descrevem as etapas da prévia. As decisões finais sobre histórico e emissão em PDF estão na seção de fluxo final.

- Extração da tabela completa em `ProposalItemsGrid.tsx`. A edição, a navegação pelo teclado, o cálculo, a adição e a exclusão são compartilhados. A API reaproveita o esquema dos itens e recalcula os valores com `priceProposalLine`. A versão do modelo, a composição do documento e os valores usados ficam na revisão.
- A versão inicial passou pelos testes gerais, builds e testes no PostgreSQL descartável. A API teve 863 aprovações e um ensaio de volume pulado. O banco teve 384 aprovações e quatro testes pulados por ausência do papel de coletor e da coluna antiga de carga. Sem falhas.
- Após a alteração final para descrição livre, passaram os tipos web e API, 295 testes da interface, 33 testes focados em Comercial, Propostas e editor, build de Licitações e 3 testes do build. O Vite sinalizou pacotes acima de 500 kB.
- Navegador isolado em desktop nos temas claro e escuro. Verificados ambos os usos da tabela, campos livres, Enter, adicionar, excluir, desfazer, desconto integral, cálculo inverso de 100 dividido por 3, salvamento, prévia A4, emissão e downloads. O cenário de seis meses a R$ 2.000 com desconto de 10% fechou em R$ 10.800 no PDF e no Word. Uma nova revisão de 12 meses fechou em R$ 21.600, mantendo a anterior em R$ 10.800.
- A primeira prévia local usou dados fictícios, PostgreSQL descartável e arquivos em memória. Nessa etapa ainda não havia migração para Orçamentos. Testes em celular adiados por solicitação do usuário. Checklist COM paralelo preservado.
- Após a retirada do resumo intermediário, passaram novamente a checagem de tipos, os 295 testes web, o build de Licitações e os 3 testes de build. O aviso do Vite sobre o tamanho de pacotes permanece. Em desktop claro e escuro, a prévia abriu automaticamente, a emissão usou o PDF exibido, a ficha reabriu com Voltar e Esc e a revisão anterior ficou disponível para leitura. Uma proposta de 16 itens gerou 3 páginas. O teste registrou uma única gravação mesmo ao reabrir a prévia com Salvar. A prévia local na porta 5173 foi conferida em modo de leitura.
- Na revisão da listagem principal de Orçamentos, o navegador confirmou os cabeçalhos, a abertura por clique fora do texto, Enter e Espaço e o retorno com busca, situação, paginação, foco e rolagem preservados. Foram usados 22 registros simulados em desktop claro e escuro, incluindo títulos longos e resultado vazio. Passaram a checagem de tipos, os 295 testes web, o build, os 3 testes de build e a conferência da grade no servidor local.
- Os três botões ficaram na mesma linha e com a mesma altura. Nos dois temas em desktop, os downloads ficaram bloqueados em orçamento novo, rascunho e revisão alterada. Os dois arquivos foram baixados após a emissão e os downloads permaneceram disponíveis na revisão histórica emitida. Passaram os tipos, os 295 testes web, o build de Licitações e os 3 testes de build.

### Fluxo final da ficha e da prévia

- [x] A pedido de Rodrigo, a ficha mantém Pré-visualizar e Salvar rascunho. Salvar rascunho grava sem exibir aviso de sucesso, abrir o modal ou emitir arquivos. Erros continuam visíveis. O botão de prévia fica indisponível até salvar as alterações.
- [x] Só Pré-visualizar abre o modal. Em um rascunho salvo e completo, Baixar e Salvar ficam no rodapé fixo. Salvar registra o PDF, sem gerar Word. A prévia de uma revisão emitida abre o arquivo preservado com a opção de baixar.
- [x] A 0029 foi autorizada e aplicada exclusivamente no PostgreSQL descartável. Foram conferidas as 46 revisões existentes, incluindo 23 com PDF e Word, sem mudança no conteúdo ou nos vínculos. Produção permanece inalterada. A nova API requer a 0029 antes de emitir somente PDF em outros ambientes.
- [x] Testes em desktop claro e escuro confirmaram que as gravações inicial e posterior mantêm a ficha sem abrir o modal. O PDF baixado na prévia, o arquivo emitido e a cópia histórica foram idênticos em cada cenário. Foram aprovados 33 testes de API, 295 da interface, 3 do build e as compilações. Permanece o aviso do Vite para pacotes acima de 500 kB.
- [x] Histórico aparece somente após salvar um PDF. Cada arquivo tem data e hora de emissão, valor e o ícone de olho usado na grade. Baixar fica dentro da prévia. A ficha dispensa a lista de alterações, links de revisão e controles de situação.
- [x] Salvar rascunho preserva os dados necessários à edição e à proteção contra gravações simultâneas, sem registrar evento de histórico. A consulta omite rascunhos anteriores e preserva os PDFs antigos. O histórico usa a data da revisão se faltar o horário de emissão.
- [x] O teste com PostgreSQL descartável confirmou a ausência de novos eventos de rascunho e a ordem dos PDFs. Em desktop claro e escuro, quatro gravações de rascunho e duas emissões resultaram em dois PDFs no histórico. Os cinco PDFs anteriores também abriram pelo ícone, com retorno do foco ao fechar. Os downloads feitos na prévia corresponderam aos arquivos selecionados.
- [x] A coluna PDF da grade usa o ícone de olho para abrir a prévia da revisão atual. O download acontece somente ao escolher Baixar no modal. Nos dois temas, os testes com mouse e teclado confirmaram a abertura e o fechamento sem download, a volta do foco ao ícone, a igualdade entre o arquivo baixado e o exibido e a navegação pelo restante da linha. A simulação de uma nova revisão sem PDF bloqueou a prévia anterior. Passaram a checagem de tipos, 295 testes da interface, o build de Licitações e 3 testes de build.

### Edital opcional no orçamento

- [x] Ao lado de Cliente e Modelo, o seletor Edital (opcional) inicia em Sem edital. A lista usa a consulta existente de Vou participar e apresenta o número e o órgão. O usuário pode mudar a escolha ou retirar o vínculo.
- [x] A API confere a conta e a participação ao gravar, preservando as validações de vínculo com o cliente e os dados das revisões anteriores. Se o edital sair da lista, a ficha orienta a trocar o edital ou salvar sem ele. A alteração aproveita o vínculo existente e dispensa nova migração.
- [x] No PostgreSQL descartável, foram testados o isolamento entre contas, a mudança de situação do edital, as variáveis do modelo e o histórico. Passaram os 33 testes de API, 295 testes de interface, 3 testes de build, a checagem de tipos e as compilações.
- [x] No navegador em desktop claro e escuro, foram conferidos o filtro, a seleção antes do cliente, a gravação com e sem edital e a revisão anterior. O PDF baixado exibiu número, processo, objeto, cliente e total. Também foi simulada a saída do edital da lista. Os PDFs existentes continuaram disponíveis na prévia local.

## Auditoria de Orçamentos e finalização local

Escopo confirmado por Rodrigo para o módulo inteiro, incluindo o código publicado. A revisão inicial foi feita sem editar os arquivos. Rodrigo autorizou os cinco ajustes confirmados e pediu para preservar as rotas antigas.

### [Limite da grade] ProposalItemsGrid.tsx:176

**O que ocorreu** — Ao chegar a 200 linhas, remover uma, adicionar outra e desfazer a remoção, a tabela ficou com 201 itens e a API aceitaria no máximo 200.

**Evidência e correção** — Reproduzido no navegador. Desfazer respeita o mesmo limite de Adicionar. Após o ajuste, a sequência ficou em 200 linhas e a restauração de uma linha abaixo do limite funcionou nos dois temas.

**Confiança** — confirmed

### [Preenchimento do setor] commercialRecipient.ts:42 e commercialSnapshot.ts:156

**O que ocorreu** — A resolução do destinatário substituía o setor único por texto vazio na ausência de setor explícito ou do contato.

**Evidência e correção** — A seleção explícita e o setor do contato têm precedência. Na ausência de ambos, vale o único setor da ficha do destinatário. O teste de banco confirmou Compras na revisão.

**Confiança** — confirmed

### [Mensagens] QuoteForm.tsx:401

**O que ocorreu** — Com a versão anterior vencida e nenhuma tabela vigente, a tela pedia para escolher uma tabela inexistente.

**Evidência e correção** — O teste com lista vazia reproduziu os dois avisos. Após a correção, restou só a indicação de indisponibilidade e o seletor vazio ficou oculto.

**Confiança** — confirmed

### [Prévia] QuoteList.tsx:171, QuoteForm.tsx:438 e QuotesScreen.tsx:136

**O que ocorreu** — O título e o caminho da prévia de PDFs salvos apareciam em três lugares.

**Evidência e correção** — QuotePdfDialog centraliza a abertura do arquivo salvo. Na grade, na ficha e no histórico, a prévia abriu o PDF esperado, com download a pedido no modal.

**Confiança** — confirmed

### [Exportações] commercialQuote.ts:23,26,78, commercialFiles.ts:14, commercialSnapshot.ts:30 e ProposalItemsGrid.tsx:74

**O que ocorreu** — Seis símbolos eram exportados para outros módulos sem consumidores externos.

**Evidência e correção** — Busca de referências e verificação de tipos confirmaram o uso interno de quoteStatus, lineInput, lock, CommercialFile, proposalRows e evaluateLine. O código continua nos respectivos arquivos.

**Confiança** — confirmed

### [Compatibilidade] routes/commercial.ts:157,196

**O que ocorreu** — As rotas de cálculo e alteração de situação não têm chamadas na interface atual.

**Evidência e recomendação** — A busca no frontend não descarta consumidores anteriores. Ambas foram preservadas. Verificar o uso antes de considerar remoção.

**Confiança** — suspected

### Resumo

- [x] Cinco achados confirmados e corrigidos. Duas rotas com possível uso legado preservadas.
- [x] Tipos do monorepo e da API, 708 testes da raiz, 863 da API e 3 de build aprovados. A suíte geral da API pulou o ensaio de volume. A execução direcionada com PostgreSQL descartável aprovou 61 testes sem pular casos.
- [x] Build de Licitações aprovado com aviso de pacotes acima de 500 kB. O projeto não define script de lint nas áreas revisadas.
- [x] Testes de navegador em desktop claro e escuro. A prévia abriu sem iniciar um download. As cópias baixadas no modal corresponderam aos PDFs armazenados.
- [x] Finalização restrita ao repositório local, sem executar migrações nesta etapa. A publicação futura precisa da 0029 para emitir somente PDF. O checklist comercial em edição paralela permanece fora do commit.
