# Plano de limpeza do projeto de Licitações

## Origem

- Auditoria `/limpar` de Licitações, com os dez itens selecionados no chat.
- Classificação `fullstack`, com documentação e manutenção do coletor local.

## Resumo

Alinhar a página pública ao aplicativo, retirar código órfão, reduzir o acoplamento entre a busca e os formulários, consolidar validações duplicadas e organizar o tratamento dos logs da coleta.

## Escopo

### Site, documentação e frontend

1. Retirar a oferta de consulta de Sanções da página pública. Atualizar o manual para explicar o redirecionamento da aba antiga e distinguir o histórico de implementação da interface disponível hoje.
2. Remover a antiga interface de Sanções de Licitações, incluindo a tabela, os hooks, o cliente, os utilitários e os tipos, chaves de cache e testes exclusivos desse fluxo. Preservar o redirecionamento de links antigos para Documentos de habilitação.
3. Mover o parser de CNPJ para um utilitário de Licitações. Retirar a dependência dos painéis de filtros em relação ao modal de busca salva. Se outros utilitários mantiverem a mesma dependência direta entre formulários, movê-los para o módulo apropriado, mantendo as validações existentes. Comparar o tamanho e os módulos do JavaScript inicial antes e depois.
4. Atualizar as capturas públicas de Editais e Contratos com o layout atual e dados demonstrativos. Conferir a abertura da galeria, a ampliação e a legibilidade.
5. Remover os utilitários antigos de Documentação e Favoritos com referências apenas nos testes. Manter a cobertura dos fluxos ativos, incluindo busca salva, filtros vindos de URL, redirecionamentos antigos e ações de acompanhamento.

### API e coletor

6. Reutilizar o cálculo de dígitos verificadores do CNPJ na API. Preservar o tratamento de máscara no cadastro e a checagem de formato de 14 dígitos nas buscas de acervo.
7. Compartilhar as validações equivalentes de data e hora e de códigos numéricos dos mapeamentos PNCP de Editais e Contratos. Preservar as diferenças de obrigatoriedade e os tratamentos de datas, valores e vigências próprios de cada coleção.
8. Conferir a amostra `contratos-atualizacao-page.json` e retirá-la se continuar sem uso. Se ela cobrir uma situação ainda sem teste, vinculá-la a um teste específico de atualização de contratos.
9. Confirmar o uso das rotas de Sanções antes de decidir pela aposentadoria. A auditoria encontrou somente o cliente órfão no repositório. Verificar referências de integrações conhecidas e, quando disponível, o tráfego das rotas em produção. Se a verificação confirmar que a API pode ser retirada, remover sua exposição e o código exclusivo de consulta, preservando o histórico e as operações de integridade dos dados associados às pessoas. Se houver consumidores ou faltarem evidências, deixar a retirada da rota pendente e concluir os demais itens.
10. Usar o nível `info` como padrão do coletor local e oferecer `debug` explicitamente para diagnóstico. Verificar os eventos necessários ao painel e definir a retenção a partir do volume e da idade dos arquivos da máquina de coleta. Validar a política por simulação com arquivos fictícios antes de qualquer aplicação sobre logs reais.

### Limites do escopo

O trabalho trata dos dez achados da auditoria. As regras de busca, autenticação, isolamento por conta, agendamento e coleta permanecem cobertas pelos testes existentes. Mudanças de schema e exclusão de registros ficam fora da limpeza. A publicação no Render e uma eventual intervenção na máquina do coletor seguem suas autorizações próprias.

## Leitura de contexto

A página pública ainda anuncia a consulta de sanções, mas a área privada redireciona o endereço da aba antiga. A API de Sanções está registrada atrás da autenticação e do controle de acesso de Licitações. A atualização cadastral de pessoa usa a tabela de consultas para limpar referências ao CPF anterior.

Os dois painéis de busca importam o parser de CNPJ de um diálogo de buscas salvas. Uma mensagem exclusiva desse diálogo aparece no bundle inicial da versão auditada. Os mapeamentos do PNCP validam formatos semelhantes em arquivos separados e têm requisitos distintos para aceitar valores, campos vazios e datas.

O script do coletor cria um log por execução e atualmente força `debug`. Os eventos principais de andamento são emitidos em `info`. O diretório padrão de logs da coleta está ausente nesta máquina, e a auditoria não confirmou o tráfego das rotas de Sanções no Render.

## Impacto por área

- Frontend. Alterações na página pública e nas imagens de exemplo, no código órfão de Sanções e nas dependências dos painéis de filtros.
- Backend. Consolidação das regras de CNPJ e de mapeamento PNCP. A aposentadoria da API de Sanções depende da confirmação de uso.
- Banco de dados. As mudanças previstas usam o schema existente. Manter o histórico e o vínculo das consultas de Sanções por conta e pessoa.
- Infraestrutura. A publicação segue a etapa de finalização. A aplicação de retenção depende dos dados operacionais e da confirmação do destino na máquina do coletor.

## Arquivos provavelmente afetados

- Site e imagens em `apps/site/src/screens/public/TendersPage.tsx`, `apps/site/src/screens/public/components/PublicMedia.tsx`, `apps/site/src/screens/public/public-v5.css`, `public/media/site/v5/editais.jpg` e `public/media/site/v5/contratos.jpg`.
- Frontend de Sanções em `apps/tenders/web/src/components/SanctionsTab.tsx`, `apps/tenders/web/src/components/SanctionSubjectTable.tsx`, `apps/tenders/web/src/hooks/useSanctions.ts`, `apps/tenders/web/src/services/sanctionsService.ts` e `apps/tenders/web/src/utils/sanctions.ts`, além dos tipos, chaves de cache e testes exclusivos.
- Painéis e utilitários em `apps/tenders/web/src/components/{SearchFiltersPanel,ContractFiltersPanel,SavedSearchFormDialog,ContractSearchFormDialog}.tsx` e `apps/tenders/web/src/utils/{cnpj,vault,searchFilters,contractFilters}.ts`, com os testes correspondentes.
- API em `apps/tenders/api/src/cnpj.ts` e `apps/tenders/api/src/middleware/validation.ts`. As rotas e os serviços de Sanções entram na alteração somente se a retirada for confirmada.
- Coletor em `apps/tenders/api/src/collector/{mapping,contractMapping}.ts`, seus testes e a amostra `apps/tenders/api/src/collector/fixtures/contratos-atualizacao-page.json`.
- Operação em `apps/tenders/api/scripts/run-collector-on-pc.ps1`, nos testes do painel local em `apps/tenders/api/scripts/collector-panel/` e em `apps/tenders/api/README.md`.

## Estratégia de implementação

1. Corrigir a apresentação pública e o manual, retirar a interface órfã e verificar os redirecionamentos.
2. Desacoplar os painéis dos diálogos e remover as funções exclusivas de fluxos desativados. Comparar o build de entrada.
3. Consolidar as regras comuns de CNPJ e do PNCP. Validar os comportamentos particulares com amostras locais.
4. Ajustar o nível de log e conferir o painel local. Tratar a retenção e a retirada da API como decisões condicionadas às verificações operacionais, em paralelo com as alterações independentes.

## Segurança, dados e acesso

Usar dados fictícios nas capturas e nos testes de frontend. Ler métricas agregadas de acessos e tamanhos, evitando copiar corpos de requisições, CPFs ou credenciais para o relatório. Preservar as verificações de conta e permissões em rotas e serviços. Usar diretórios temporários para simular o tratamento de logs.

## Validações necessárias

- Rodar checagem de tipos, testes do frontend de Licitações e verificações de separação entre módulos. Executar `build:main` e `build:tenders`.
- Conferir a galeria e os textos da página pública, as telas autenticadas de Editais e Contratos e os redirecionamentos legados.
- Rodar checagem de tipos da API e testes de cadastro, CNPJ, rotas e mapeamento com dados fictícios e sem conexão com a base de produção. Executar os testes do painel local do coletor.
- Comparar o bundle inicial e validar que o nível `info` preserva os eventos de início, progresso, conclusão e erro exibidos pelo painel.

## Riscos e pontos de atenção

- Remover a API antes de confirmar uso pode interromper um consumidor externo. O histórico das consultas deve seguir associado às pessoas e empresas conforme o modelo existente.
- Unificar a validação de CNPJ sem separar formato de dígito verificador pode excluir registros que o acervo aceita. Usar testes de regressão para as duas regras.
- Alterar o parser PNCP pode mudar quais registros são aceitos na coleta diária. Preservar as diferenças de cada mapeamento e validar os casos de adaptação.
- A retenção depende do disco disponível, do tamanho real dos logs e da janela útil de diagnóstico. Simular os efeitos antes de configurar a limpeza na máquina que coleta.

## Perguntas em aberto

- Há consumidores externos nas rotas de Sanções? Checar a evidência disponível antes da aposentadoria.
- Qual é o volume dos logs na máquina da coleta? Medir quantidade, tamanho total e idade dos arquivos para definir a retenção.

## Critérios de aceite

- A página pública e o manual refletem a interface atual e a galeria mostra as telas atualizadas.
- O frontend órfão de Sanções e as funções sem consumidores foram retirados. Links legados continuam navegáveis.
- Os painéis de filtros usam o parser compartilhado sem importar o diálogo apenas para parsear CNPJ. A comparação do bundle registra o resultado.
- Cadastro, consulta e coleta preservam suas validações. O tratamento da amostra sem referência está coberto pelo relatório ou por um teste.
- O painel local funciona com o nível `info` e permite diagnóstico em `debug`. A decisão sobre retenção e a aposentadoria da API tem evidência operacional ou fica registrada como pendente.

## Instruções para implementação

Seguir a etapa `/implementar` com o plano aprovado, atendendo `AGENT.md` e `CLAUDE.md`. Registrar limitações verificadas para os dois itens condicionais e concluir as partes independentes. Usar `/finalizar` para revisão, validação e commit local. Publicar após aprovação específica.
