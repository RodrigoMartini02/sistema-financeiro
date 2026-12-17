# Clientes por município

A revisão mais recente, no fim do arquivo, substitui o agrupamento por uma tabela com filtro e prioriza o cadastro pelo CNPJ. As seções anteriores registram o histórico.

## Origem
Rodrigo aprovou o plano em 17/12/2026, incluindo salvamento, implementação e limpeza local com testes. Fullstack e banco no produto Licitações. Atualiza para novas fichas a regra anterior de uma ficha por CNPJ de clientes-editais-e-variaveis. A revisão cobre somente Clientes e suas integrações, incluindo o código já publicado.

## Resumo e escopo
Cadastrar o cliente atendido com município e nome. Permitir secretarias do mesmo contratante com endereços independentes. Agrupar automaticamente e selecionar diretamente em Orçamentos e Documentos. Fora do escopo ficam precificação, reformulação de modelos, migração executada, dados reais, produção e demais produtos.

## Leitura de contexto
AGENT.md, CLAUDE.md, planos anteriores de Clientes e Comercial. O catálogo IBGE de Licitações contém código, município e UF. A consulta por CNPJ precisa do número e não identifica automaticamente a prefeitura pela cidade. Confirmar dados do contratante antes de usá-los.

## Impacto por área e arquivos
- Frontend em apps/tenders/web/src. Ajustar CustomersScreen.tsx, CustomerPicker.tsx, services/customers.ts e integrações com QuoteList.tsx, QuoteForm.tsx, CustomerFields.tsx e quoteDocument.ts. Reaproveitar MunicipalityPicker, Kit e controles compartilhados.
- Backend em apps/tenders/api/src. Rever routes/customers.ts, services/customers.ts, customerInput.ts, commercialRecipient.ts, commercialSnapshot.ts e documentFields.ts.
- Banco. Preparar nova migração e db/schema.ts para CNPJ opcional e compartilhado, com proteção contra ficha repetida. Sem editar 0023 nem excluir dados. Verificar o estado de constraints antes de qualquer aplicação futura.
- Infra e deploy permanecem inalterados.

## Estratégia e checklist
- [x] Separar o nome do cliente atendido da razão social e endereço fiscal. Aceitar fichas antigas sem inventar códigos, preservar identificadores, históricos, vínculos manuais, contatos, setores, população e unidades anteriores.
- [x] Agrupar antes de paginar, expandir resultados de busca e preservar posição, busca e grupos ao voltar. Mostrar somente municípios com clientes. Manter acesso aos legados sem município identificado.
- [x] Permitir cadastrar somente com município e nome. CNPJ próprio ou da prefeitura identificada e confirmada. Endereço da unidade independente com cópia opcional, preenchimento por CEP, edição manual e contatos.
- [x] Remover da ficha QuoteList, HistoryPanel, atalho de orçamento, controles e consultas exclusivos. Preservar associação pelo edital, seleção direta e variáveis nos documentos. Exigir escolha com CNPJ ambíguo. Não alterar emissões anteriores.
- [x] Testar e registrar resultados, revisar diff e preservar as alterações paralelas.

## Segurança, dados e multi-tenant
Usar Drizzle, conta da sessão e filtros em leituras, buscas, agregações e vínculos. A aplicação continua responsável pelo isolamento. Nenhuma nova tabela ou política de RLS isolada. Não usar dados fictícios para completar cadastros reais. Não alterar .env.

## Validações, riscos e critérios de aceite
Exercitar duas secretarias do mesmo CNPJ, endereços e contatos diferentes, ausência de CNPJ, homônimos, seleção manual de edital, duplicidade, arquivar e reativar, seleção no editor e orçamentos e isolamento entre contas. Testar tipos, testes unitários, builds, navegação, teclado e toque em desktop e celular com dados fictícios e API simulada. Risco principal de atribuir um edital ao destinatário errado ou substituir endereço próprio pela sede. Sem associação automática ambígua. Nenhuma consulta de orçamento ou histórico ao abrir ficha.

## Perguntas e instruções para /implementar
Cadastro mínimo aprovado com município e nome. Sem decisões pendentes para o trabalho local. Aplicação futura de migração exige autorização própria. Não executar migrações, seeds, commit, push ou deploy.

## Resultado local em 17/12/2026

Cadastro, agrupamento e limpeza implementados. A consulta municipal fornece nome, UF e código. O atalho para usar o CNPJ aparece somente com uma prefeitura identificada no cadastro ativo da conta, após escolha do município. A consulta por CNPJ mantém o endereço fiscal separado. Usar endereço do CNPJ faz uma cópia explícita para a unidade. Não há sincronização automática de endereços. O CEP pode ser preenchido manualmente se a consulta falhar.

A auditoria confirmou três conjuntos exclusivos da ficha e autorizados para remoção. A referência de linhas abaixo é a revisão f6f790a2.

- CustomersScreen.tsx, linhas 215–216 e 557 em diante. Retiradas a lista de orçamentos por cliente e a área de editais e documentos. A tela de Orçamentos mantém a sua própria lista e o edital conserva a associação manual.
- CustomersScreen.tsx, linhas 298–306. Retirados o atalho de novo orçamento e o aviso de salvamento. A rota que recebe o cliente continua compatível com links anteriores.
- services/customers.ts da API, função customerHistory. Removida a consulta de documentos que só alimentava o painel retirado. Mantidos os editais utilizados pelo editor e pelo orçamento.

Testes de interface com dados fictícios em Chromium isolado, nos dois temas em computador e celular. Oito verificações por configuração, 36 capturas e nenhuma falha ao final. A API simulada usou a validação real da ficha. 703 testes da raiz e 861 da API passaram, um foi reportado como ignorado. As suítes de integração dependentes de banco não foram ativadas. Tipos do frontend e da API e builds geral e de Licitações aprovados. Aviso de tamanho dos bundles do Vite.

A migração 0027_customer_municipalities.sql foi preparada e analisada sintaticamente, sem execução. Ela flexibiliza a obrigatoriedade de CNPJ e substitui a unicidade anterior por conta, CNPJ, nome do destinatário e município. Os testes de PostgreSQL real e as consultas externas com serviços reais permanecem pendentes. As consultas geradas pelo Drizzle foram verificadas com um driver simulado. Antes de publicar, confirmar ambiente e constraint de 0023, autorizar e validar a migração em banco isolado e combinar ordem de atualização da API e interface. Sem deploy.

## Revisão da ficha única

- [x] Exibir dados cadastrais, endereço e contatos na mesma ficha, com larguras ajustadas a cada campo. Manter o agrupamento por município somente na lista.
- [x] Deixar o primeiro contato pronto para digitar. Ignorar linhas em branco ao salvar e pedir o nome se houver informações parciais.
- [x] Validar cadastro mínimo, edição, contatos, CNPJ e CEP com dados fictícios. Confirmar o uso no editor e nos orçamentos.

A revisão passou em 290 testes do frontend, verificação de tipos e build de Licitações. Nove cenários no navegador em cada combinação de computador e celular com temas claro e escuro. Na prévia local, dez larguras entre 320 e 1920 pixels sem rolagem horizontal. O formulário inicial e o botão de salvar couberam em 1366 × 768. A prévia usa dados temporários em memória. Nenhuma migração ou publicação foi executada.

## Revisão aprovada em 17/12/2026 — CNPJ, clonagem e lista simples

Esta revisão substitui o agrupamento e a sugestão da prefeitura pelo município. Mantém a ficha única e o cadastro manual quando a unidade não tem CNPJ próprio.

- [x] Começar pelo CNPJ. Consultar o número válido e aproveitar identificação, município, UF, endereço e contatos institucionais disponíveis. Preservar dados informados e manter a unidade independente do contratante.
- [x] Clonar uma ficha em novo cadastro sem vínculos, pessoas, histórico nem alteração na origem.
- [x] Filtrar pelo município dos clientes da conta antes da paginação. Preservar busca, abertura pela linha, filtros, página e retorno.
- [x] Remover grupos, consulta exclusiva da prefeitura e sugestão pelo município. Validar com dados fictícios e deixar a prévia local disponível.

### Entrega local da revisão

O cliente pode digitar o CNPJ e completar os dados retornados, preencher a ficha manualmente ou usar a ação Clonar. O novo cadastro fica com nome em branco e mantém os dados fiscais e o endereço editável. O cadastro de origem, os vínculos, o histórico, os setores e os contatos ficam independentes. A consulta por CNPJ não fornece população, ano, fonte ou site. A listagem usa o filtro por município e UF da conta e tem uma paginação. A ação de clonar é independente do clique na linha.

Foram removidos o componente CustomerGroups, as consultas /groups e /city-hall, a paginação interna e a sugestão do nome da prefeitura pela cidade. Permanecem a seleção direta no editor e em Orçamentos e o vínculo manual de editais.

Validações concluídas em 17/12/2026. Passaram 294 testes web e 861 da API, com um ignorado na API. Tipos web e API e build de Licitações aprovados, com aviso de tamanho dos pacotes. Verificadas as consultas de municípios e clientes com Drizzle simulado. Dez cenários de uso em quatro combinações de computador e celular, temas claro e escuro, sem falhas. A prévia usa dados de teste e API simulada, sem consulta externa real, migrações nem publicação. O teste com PostgreSQL real permanece pendente.

## Ajuste da ficha em 17/12/2026

- [x] Retirar a seção Contatos, o botão de adicionar e os controles das pessoas. Manter telefone e e-mail institucionais. Conservar o contato principal e as pessoas salvas ao editar a ficha.
- [x] Enviar na edição somente os campos aceitos pela API, sem repetir município e UF da listagem fora de profile.
- [x] Validar no computador em tema claro e escuro a edição da ficha anterior, a clonagem e a criação pelo CNPJ. A revisão em celular ficou para outra etapa.

## Finalização de Clientes em 17/12/2026

Rodrigo autorizou a finalização, a auditoria de Clientes e suas integrações, o teste em PostgreSQL isolado, a aplicação exclusiva da 0027 em produção e a publicação no Render após validação. O trabalho não inclui gestão de contratos.

- [x] Usar Salvar na inclusão e edição. A seta à esquerda volta à lista ou ao vínculo do edital e tem nome acessível.
- [x] Validar tipos da raiz e da API, 707 testes da raiz, 861 da API e os três testes de distribuição após gerar os builds geral, principal e de Licitações. Um ensaio de volume da API foi ignorado. Os builds têm aviso de tamanho de pacotes.
- [x] Reproduzir a estrutura anterior em PostgreSQL 18 descartável. Aplicar a 0027 e comparar as fichas fictícias ativa e arquivada, incluindo contatos, vínculo e revisão. Os registros permaneceram iguais. Passaram 381 testes de integração. Quatro testes condicionais foram ignorados, relativos ao papel do coletor e à antiga coluna de payload.
- [x] Executar 17 cenários por tema no computador com dados fictícios. Cobrir navegação, teclado, filtro, paginação, consulta de CNPJ e CEP simulada, edição, clonagem, arquivamento, preservação de contatos antigos, vínculo de edital, seleção no editor e no orçamento.
- [x] Conferir em modo de leitura o histórico e as chaves de produção. Somente a 0027 está pendente e nenhuma chave estrangeira usa a unicidade antiga do CNPJ. Conferir novamente antes da aplicação.

## Auditoria após de5147e1

Rodrigo autorizou a correção dos dois achados confirmados na revisão de Clientes e suas integrações.

- [x] Compatibilidade de abas antigas. Na versão anterior, CustomersScreen.tsx usava operações de texto no CNPJ e acessava documents no histórico. A API agora orienta a recarregar apenas nas leituras incompatíveis. Lista, detalhe e histórico da nova interface indicam a versão 2. Teste HTTP com PostgreSQL descartável e verificação das mensagens com a interface anterior, nos dois temas.
- [x] Validação duplicada em commercialRecipient.ts. A busca de contato já verifica o setor. Retirada a segunda comparação. Os testes verificam tanto a rejeição de contato explícito de outro setor como a ausência do contato principal em setor incompatível.

A nova rodada passou em 707 testes da raiz, 861 da API, 382 de integração e três de distribuição. Tipos, builds e 34 cenários de desktop aprovados. Os mesmos cinco testes condicionais ficaram de fora. O código de seleção de contatos e unidades continua necessário para fichas anteriores. O editor e Orçamentos consultam os editais do cliente. Não foram identificadas outras remoções necessárias no escopo.
