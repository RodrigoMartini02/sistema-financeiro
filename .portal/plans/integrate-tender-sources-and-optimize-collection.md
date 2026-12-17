# Integração de acervos e otimização da coleta de Licitações

Aprovado em 17/12/2026. A aprovação autoriza o piloto em ambiente isolado.

## Piloto DOM/SC

- Usar o ato oficial `9055527` para validar o segundo aditivo de 2026 do Contrato `254/2025` e o vínculo com o Pregão `237/2025`, de São Pedro de Alcântara. Investigar a referência informada ao Processo `181/2025`.
- Confirmar órgão, fornecedor, exercício e instrumento em fontes oficiais. Quando houver identificador PNCP confirmado, reutilizá-lo. Se o PNCP não contiver o registro, reutilizar o cadastro municipal existente com chave estável. Deixar vínculos ambíguos pendentes.
- Reutilizar o catálogo municipal, o armazenamento por SHA-256 e as rotas de anexos. Arquivar a íntegra e o extrato. Registrar o ato, a data da publicação e a origem. Distinguir a publicação em 2026 do exercício de 2025.
- Validar a busca pelos números confirmados, o download dos originais, a rejeição de vínculo em outro município e a reimportação sem duplicatas. Exercitar o fluxo com armazenamento isolado, sem credenciais de produção.

## Impacto e limites

- Coletor, API de Licitações e testes de integração. Reutilizar a interface de Contratos e o modal de anexos, salvo lacuna comprovada no piloto. Manter rotas autenticadas e escopo da conta.
- Sem alteração de esquema, migrações, alterações de credenciais, ativação de rotinas ou publicação em produção nesta entrega.

## Etapas seguintes

- Ampliar para PNCP, Diários Oficiais, TCEs e Compras.gov. Validar filtros com amostra aleatória reproduzível por município, UF, ano, fonte e tipo de ato, incluindo editais, contratos, aditivos, retificações, apostilamentos e rescisões, retornos vazios e numerações que coincidem.
- Manter originais no R2. Medir tamanho, latência e equivalência das consultas antes de alterar índices no Render. Validar alertas, buscas salvas, aditivos e tratamento de pendências antes de desativar rotinas.

## Evidências do piloto

- O ato `7685185` identifica o Pregão Presencial 237/2025. O ato `7828300` identifica o Contrato 254/2025. O ato `9055527` identifica o segundo aditivo, publicado em 11/12/2026, com vigência prorrogada até 11/12/2027.
- O ato `7951752` identifica o primeiro apostilamento e documenta o processo licitatório com o número `237/2025`. A referência administrativa informada como `181/2025` segue pendente de comprovação oficial. A busca por `181/2025` em São Pedro de Alcântara fica sem resposta para este contrato.
- O ato `8723263` identifica o segundo apostilamento, publicado em 18/09/2026. A data de assinatura fica sem preenchimento porque o texto do ato e a seção de extrato indicam datas distintas. O ato `8767489` identifica o primeiro aditivo, com redução de R$ 3.800,00 por mês.
- O lote inclui 12 PDFs com SHA-256 conferido, com a íntegra e o extrato de cada publicação. O teste de retomada simula falha em um extrato e confere o reaproveitamento dos outros 11 arquivos.

## Referências

- [Especificação](../tasks/integrate-tender-sources-and-optimize-collection.md)
- [Ato oficial do DOM/SC](https://static.dom.sc.gov.br/?id=9055527&r=site%2FatoView)
