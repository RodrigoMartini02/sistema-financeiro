# Task: Integrar acervos e otimizar a coleta de Licitações

## Contexto

O FinGerence Licitações consulta editais e contratos do PNCP ao vivo e mantém um acervo próprio com dados dos TCEs e do Compras.gov.br. O R2 guarda os contratos em Parquet, os arquivos originais e os dados brutos das coletas. O PostgreSQL no Render guarda os campos usados na busca de editais, as referências às fontes e os dados de cada conta, como favoritos, buscas salvas e notificações. A referência de código é a `main` auditada no commit `f6f790a2`, em 17/12/2026.

Na conferência de 17/12, o acervo de Diários no R2 tinha 15.044 objetos verificados, sendo 12.685 PDFs e 2.359 ZIPs. O coletor do DOM/SC já produz uma lista de atos candidatos com o código da publicação e a referência ao lote. O sistema já tem rotas para entregar anexos municipais vinculados a contratos e aditivos.

O banco de Licitações ocupava cerca de 1,25 GB na medição de 17/12. Editais e referências às fontes ocupavam 1,23 GB, incluindo índices. O índice `ix_edital_objeto_trgm` ocupava cerca de 272 MB e tinha zero leituras no contador consultado. O período de observação desse contador precisa ser confirmado. RAM, uso de disco e capacidade provisionada no Render são medidas distintas.

## Problema

Arquivar uma edição no R2 deixa o documento preservado, mas a ficha só consegue entregá-lo quando existe uma associação com o ato certo. Os filtros ainda precisam encontrar os atos dos Diários, e consultas ao PNCP e ao acervo podem seguir caminhos separados. Referências parecidas podem produzir duplicatas ou vincular um arquivo à licitação errada.

A rotina do PNCP também alimenta buscas salvas, avisos, atualizações de vigência e retomadas do histórico. A lista de contratos ao vivo usa a vigência original. Qualquer redução da coleta precisa demonstrar que essas funções continuam cobertas. Mover originais para o R2 ajuda a controlar o disco, enquanto uma decisão sobre RAM exige métricas de uso.

## Objetivo

Encontrar editais, contratos e atos relacionados pelas combinações de filtros do sistema e baixar os arquivos reais pela ficha. Reaproveitar o acervo do R2, complementar a consulta ao PNCP com as demais fontes e reduzir o custo de banco e coleta onde houver ganho comprovado.

## Decisão Técnica Desejada

- Manter originais, anexos e dados brutos no R2. Guardar no índice os campos pesquisáveis, os vínculos e as referências aos arquivos. Reutilizar as rotas de download e o catálogo municipal quando forem compatíveis.
- Usar o PNCP ao vivo para os recortes suportados e complementar a consulta com TCEs, Compras.gov.br e Diários. Avaliar no planejamento como combinar resultados, paginação e cobertura parcial.
- Associar por controle oficial do PNCP quando houver evidência. Para os demais casos, cruzar órgão, tipo de registro, número e ano. Usar processo, fornecedor ou outra evidência para confirmar a associação. Encaminhar ambiguidades para revisão.
- Processar edições no PC em segundo plano, com retomada, limites por fonte e respeito aos recursos da máquina. Usar o texto estruturado ou do PDF quando disponível e OCR para páginas digitalizadas que exigirem leitura.
- Avaliar consultas direcionadas do PNCP para os editais, contratos e recortes monitorados. Aposentar só as etapas cuja cobertura tenha sido substituída e validada.

## Escopo Funcional

### Dentro do escopo

- Usar o DOM/SC como fonte inicial e São Pedro de Alcântara como piloto conhecido. O ato `9055527`, de 11/12/2026, é o segundo aditivo do Contrato 254/2025. O caso deve ser encontrável também pelo Processo 181/2025 e pelo Pregão 237/2025. Foram validados dois PDFs na fonte, a íntegra e o extrato. [Publicação oficial](https://static.dom.sc.gov.br/?id=9055527&r=site%2FatoView)
- Prever a pesquisa de todos os tipos de ato oferecidos pelo sistema, incluindo editais, contratos, aditivos, retificações, apostilamentos e rescisões. Manter a data de publicação separada do ano do edital, do processo e do contrato.
- Cobrir os filtros aplicáveis a cada tipo de ato, conforme os dados fornecidos pela fonte. Incluir município, UF, órgão, tipo de ato, período, modalidade, números, fornecedor, valor, vigência e palavras do texto. Distinguir campo ausente, resultado vazio, consulta parcial e fonte indisponível.
- Vincular a ficha ao arquivo disponibilizado pela fonte. Quando o original disponível for a edição completa, entregar essa edição e indicar a página do ato quando identificável.
- Avaliar o tamanho e o uso dos índices e o impacto das consultas no Render. Medir a equivalência das etapas do PNCP antes de decidir quais podem ser reduzidas.

### Fora do escopo inicial

- Implantação nacional de uma só vez, troca de provedor de armazenamento ou compra de um plano maior de RAM.
- Exclusão de dados ou índices, desativação de agendamentos e alterações de produção como parte do piloto isolado. Essas ações têm validação e autorização próprias.
- Mudanças no produto Finanças, no cofre privado das empresas ou nas regras de acesso e assinatura do Licitações.

## Requisitos de Frontend

- Preservar os filtros existentes e permitir que os atos relacionados sejam encontrados pelos campos aplicáveis a cada busca.
- Exibir uma ficha por registro comprovadamente equivalente, com origem dos dados, atos relacionados e estado de cobertura da consulta.
- Disponibilizar **Abrir** e **Baixar** para os arquivos reais. Identificar a íntegra, o extrato ou a edição completa conforme o documento disponível.
- Preservar favoritos, acompanhamento, buscas salvas e notificações. Identificar a vigência original e a vigente após os aditivos confirmados.

## Requisitos de Backend

- Reaproveitar objetos e recibos existentes no R2. Validar formato, tamanho e SHA-256 dos originais. Conservar a proveniência e as versões da publicação quando o conteúdo mudar.
- Retomar por fonte, edição e ato. Confirmar o processamento após gravar a associação e verificar que o arquivo está disponível. Repetição, interrupção e execução simultânea devem manter um resultado consistente e sem duplicatas.
- Entregar o arquivo pelo sistema, identificando no servidor qual documento pertence à ficha autorizada. Reutilizar a publicação original como evidência do vínculo.
- Processar as edições fora da requisição web. Respeitar os limites de cada fonte e as travas existentes de publicação de contratos quando houver escrita no mesmo manifesto.
- Preservar os alertas, as buscas monitoradas, as janelas pendentes e a atualização de vigência por aditivos até validar a cobertura de qualquer alternativa de coleta.

## Requisitos de Banco de Dados

- Manter campos pesquisáveis, identificadores de origem, vínculos e referências aos objetos. Os arquivos completos ficam no R2.
- Avaliar o reaproveitamento das tabelas de editais e referências por fonte. Definir durante o planejamento como representar atos ainda sem vínculo, restrições de unicidade e eventual necessidade de migration.
- Comparar resultados, latência e planos de consulta com e sem `ix_edital_objeto_trgm` em ambiente isolado, usando filtros isolados e em conjunto. Avaliar RAM e disco com métricas distintas antes de propor alterações no Render.

## Requisitos de Segurança e Multi-Tenant

- Reutilizar as permissões do Licitações e resolver o arquivo no servidor a partir da ficha autorizada. Manter credenciais e chaves internas do bucket no servidor.
- Separar atos públicos e dados privados por conta, preservando o vínculo de favoritos, buscas salvas, acompanhamento e notificações com o usuário autorizado.
- Aplicar as validações existentes de origem, formato e tamanho. Tratar PDFs, ZIPs e texto das fontes como entrada externa e manter o acervo separado do cofre privado e dos arquivos de Finanças.

## Requisitos de Migração ou Compatibilidade

- Reaproveitar objetos arquivados, recibos e marcos de progresso. Preservar identificadores, anexos vinculados e referências que as telas já usam.
- Validar o piloto em ambiente isolado. Migrations, exclusão de índices, mudança de agendamentos e publicação em produção ficam condicionadas às aprovações de `AGENT.md` e `CLAUDE.md`.
- Seguir a nomenclatura em inglês para novos arquivos de código e identificadores. Manter os textos da interface em português.

## Requisitos de Testes

### Frontend

- Testar filtros isolados e combinados, paginação, ordenação, mudança de filtros e abertura de ficha em cada tipo de busca oferecido.
- Conferir arquivos e atos na ficha, abrir e baixar originais e verificar regressões em buscas do PNCP e do acervo, favoritos, acompanhamento e notificações.

### Backend

- Montar uma amostra aleatória reproduzível de municípios, UFs, fontes, anos e tipos de ato, com semente e resultados esperados registrados. Incluir editais, contratos, aditivos, retificações, apostilamentos, rescisões e outros tipos oferecidos.
- Testar combinações que encontram o registro correto e combinações que devem retornar vazio, numeração igual em municípios ou anos diferentes, aditivo publicado depois do ano do contrato, campos ausentes, vínculos ambíguos e indisponibilidade da fonte.
- Testar deduplicação, integridade de download, repetição e interrupção de lote e retomada após falha no R2. Comparar resultado, espaço e latência dos filtros antes e depois da alteração de índice avaliada.
- Para propostas de redução de coleta, comparar alertas, vigências atualizadas, buscas monitoradas e retomada de janelas com o comportamento atual.

### E2E

- Buscar o piloto pelos três números, chegar ao caso certo e baixar a íntegra e o extrato do aditivo. Comparar o SHA-256 com os PDFs da fonte oficial.
- Repetir o fluxo com a amostra de outros municípios, anos e tipos. Conferir os resultados que devem aparecer, os que devem ficar de fora e o download dos originais disponíveis.
- Após os testes isolados, validar um lote pequeno em produção mediante autorização, antes de ampliar a indexação.

## Arquivos Provavelmente Afetados

Os caminhos abaixo foram verificados na `main` auditada. O arquivo `pncpLiveSearch.ts` está nessa versão e ainda estava ausente do checkout local que executa a tarefa diária.

### Frontend

- `apps/tenders/web/src/screens/SearchScreen.tsx` e `apps/tenders/web/src/screens/ContractsScreen.tsx`
- `apps/tenders/web/src/components/NoticeDetailView.tsx` e `apps/tenders/web/src/components/ContractDetailView.tsx`

### Backend

- `apps/tenders/api/src/routes/notices.ts` e `apps/tenders/api/src/routes/contracts.ts`
- `apps/tenders/api/src/services/noticeSearch.ts` e `apps/tenders/api/src/services/pncpLiveSearch.ts`
- `apps/tenders/api/src/contractStore/municipalRecords.ts` e `apps/tenders/api/src/collector/municipalRecordIngest.ts`
- `apps/tenders/api/src/collector/dailyRoutine.ts` para revisar dependências das etapas do PNCP. A localização definitiva do processamento de Diários fica para o planejamento.

### Banco de Dados

- `apps/tenders/api/src/db/schema.ts`
- Novas migrations, se necessárias, ficam a identificar durante o planejamento.

## Critérios de Aceite

- Os três números do piloto levam à ficha correta, com o aditivo de 2026 e download da íntegra e do extrato oficiais.
- A amostra reproduzível passa nas buscas positivas e negativas de vários municípios, anos, fontes e tipos de ato. Os arquivos disponíveis podem ser baixados pela ficha.
- Resultados equivalentes aparecem em uma ficha com todos os atos e arquivos confirmados. Associações ambíguas ficam identificadas para revisão.
- Reexecutar ou retomar um lote preserva os originais e as associações, sem criar duplicatas.
- Qualquer otimização de banco tem comparação de resultados, espaço e latência. Qualquer redução de coleta tem evidência de que buscas salvas, alertas, aditivos e recuperação de pendências continuam cobertos.

## Perguntas Para o Planejamento

- Quais formatos das fontes permitem identificar com segurança o ato e a página do original?
- Como combinar a consulta ao vivo com o índice do acervo mantendo filtros e paginação consistentes quando uma fonte retorna cobertura parcial?
- Quais campos devem entrar no primeiro índice e quais medições demonstram que a retirada do índice de trigramas é segura?
- Qual recorte precisa ser consultado para manter os avisos e vigências atualizados, e quais etapas atuais podem ser reduzidas após validação?

## Instruções Para a Skill Planejar

- Use esta task como entrada e confira a `main` atual, inclusive as diferenças com o checkout usado pelas rotinas do PC.
- Considere `AGENT.md` e `CLAUDE.md` da raiz. Os arquivos `frontend/AGENT.md` e `backend/AGENT.md` estavam ausentes na conferência.
- Inspecione os arquivos citados e classifique o impacto em frontend, backend, banco de dados e operação. Trate o piloto, a ampliação do acervo e as decisões sobre índices e rotinas como entregas com validação própria.
- Gere o plano em `.portal/plans/` após a aprovação prevista pela skill. Mantenha a análise separada de implementação, instalação de dependências, migrations e publicação.
