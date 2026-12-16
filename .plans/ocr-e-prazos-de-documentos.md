# Plano: OCR e prazos de documentos

## Origem

- Origem do pedido. Pendências de Documentação aprovadas no chat.
- Classificação. `fullstack` no módulo de Licitações.

## Resumo

Ler emissão e vencimento ao anexar, trocar o arquivo ou salvar alterações de qualquer documento. Usar a validade expressa quando identificada. Quando a ausência de validade for confirmada, calcular a revisão interna em 60 dias a partir da emissão e retirar o checkbox permanente.

## Escopo

### Dentro do escopo

- PDFs com texto, PDFs digitalizados ou mistos e imagens JPG e PNG aceitas pelo editor.
- Primeiro anexo, substituição e edição do mesmo arquivo em Documentação e nos perfis que usam o editor compartilhado. A ação Ler datas também usa o mesmo fluxo.
- Extração de emissão e vencimento. Mostrar página e trecho quando uma data precisar de conferência. Preservar as datas salvas ou corrigidas até o usuário confirmar uma sugestão diferente.
- Cálculo automático da revisão interna para qualquer anexo com emissão conhecida e ausência de validade confirmada. Exibir o prazo na grade depois de salvar.

### Fora do escopo

- Extração de identificadores, nomes, número do documento, órgão emissor e exercício como novos recursos.
- Reprocessamento em massa do acervo e alteração retroativa dos prazos gravados.

## Leitura de Contexto

O editor `DocumentFormDialog` já dispara a leitura na escolha de arquivo e pelo ícone Ler datas. Ao salvar sem trocar o arquivo, ele usa os campos do formulário sem disparar a leitura automaticamente. A leitura já suporta cancelamento e nova tentativa.

O leitor usa PDF.js para texto e Tesseract em português para imagens. Em PDFs, páginas com menos de 60 caracteres viram candidatas ao OCR. Uma página mista pode conter texto suficiente para passar nesse limite e ainda ter as datas dentro de uma imagem. O extrator tem regras específicas para certidão federal, CNDT e FGTS, além de padrões genéricos. A falta de um resultado hoje pode significar ausência de data, modelo desconhecido, conflito ou falha de leitura.

A API valida a validade e a revisão ao criar ou alterar um documento. Emissão, validade e revisão já são armazenadas em campos próprios. A grade já distingue vencimento e revisão interna.

## Impacto por Área

### Frontend

Centralizar os disparos da leitura no editor compartilhado. Exibir datas sugeridas com evidência no próprio formulário e usar a mesma apresentação de prazo na grade. Retirar o checkbox. Quando faltar confirmação da ausência de validade, dar uma ação contextual para conferir o arquivo e informar a data ou confirmar sua ausência.

### Backend

Usar as rotas autenticadas atuais de criação e edição. Ao receber a confirmação de ausência de validade de um documento, calcular a revisão com a data de emissão validada e a regra de 60 dias. Uma validade expressa tem precedência e limpa a revisão quando registrada. Manter a leitura de payloads anteriores e aplicar o cálculo novo nas atualizações em que o fluxo sinalizar a ausência confirmada.

### Banco de Dados

Reutilizar `issuedOn`, `validUntil` e `reviewOn` com os tipos e vínculos atuais. O plano usa o esquema existente.

### Infra/Deploy

Reutilizar os workers de PDF.js e Tesseract incluídos no build. A publicação no Render depende da autorização da etapa de finalização.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/components/DocumentFormDialog.tsx`
- `apps/tenders/web/src/components/DocumentationFilesTab.tsx`
- `apps/tenders/web/src/utils/readAttachmentDates.ts`
- `apps/tenders/web/src/utils/certificateReader.ts`
- `apps/tenders/web/src/utils/certificateDates.ts`
- `apps/tenders/web/src/utils/vault.ts`
- `apps/tenders/web/src/types.ts`
- `apps/tenders/api/src/services/vaultInput.ts`
- `apps/tenders/api/src/services/vaultDocuments.ts`
- Testes existentes de leitura, formulário, grade e validação da API.

## Estratégia de Implementação

1. Rodar a leitura na seleção e substituição. Ao salvar uma edição com o mesmo anexo, ler a versão atual pelo download autenticado se ela ainda não foi lida nessa edição. Reaproveitar o resultado da mesma versão e invalidá-lo se o arquivo mudar. Manter cancelamento, nova tentativa e preenchimento manual.
2. Extrair o texto do PDF e recorrer ao OCR quando houver páginas digitalizadas ou quando a análise do texto deixar datas sem resposta em páginas mistas. Limitar o processamento por tempo e recursos. Preservar evidências obtidas se uma página adicional falhar e indicar a leitura parcial.
3. Refinar os rótulos e formatos de emissão e vencimento com exemplos de certidão municipal, estadual, federal, CNDT e FGTS, além de documentos pessoais, procurações e outros tipos do catálogo. Reconhecer datas numéricas, datas por extenso e o fim de intervalos de vigência. Validar calendário, ordem das datas, correspondência com o documento e conflitos. Usar páginas e trechos como evidência nas conferências.
4. Preencher os campos vazios quando a extração for confiável. Se uma sugestão divergir de uma data já salva ou preenchida manualmente, pedir confirmação no formulário. Nas declarações antigas, manter o registro de assinatura independente das datas do arquivo.
5. Distinguir validade identificada, ausência de validade confirmada e leitura inconclusiva. O OCR pode fundamentar a ausência quando houver indicação explícita e confiável no conteúdo. Em caso de ausência sem evidência, conflito ou falha na leitura, o usuário pode informar a validade ou confirmar que o arquivo não a contém. Pedir emissão quando ela for necessária para calcular a revisão.
6. Retirar o checkbox permanente. Se o documento tiver emissão válida e ausência de validade confirmada, calcular 60 dias corridos de revisão. Usar o campo de revisão interna com os mecanismos de atualização da grade já existentes. Se uma validade expressa for identificada ou informada, exibir essa data como vencimento.

## Segurança, Dados e Multi-Tenant

Processar os anexos no navegador com as bibliotecas locais. O acesso ao arquivo salvo passa pelas rotas autenticadas de Licitações e pelo vínculo com a conta e o titular. Limitar páginas, tempo e memória e descartar leituras de um arquivo anterior após substituição ou fechamento do editor. No servidor, validar o tipo, a emissão e a validade antes de persistir o prazo. O texto extraído e os trechos de evidência ficam no fluxo local de conferência.

## Validações Necessárias

- Executar a checagem de tipos e os testes do frontend de Licitações, além do build `build:tenders`.
- Executar o build e os testes unitários da API de Licitações sem ativar os testes que usam banco.
- Exercitar os fluxos no navegador em desktop e celular com respostas simuladas e arquivos fictícios.
- Conferir após salvar a atualização da grade de Documentação e as grades de perfil que exibem o mesmo registro.

## Testes Recomendados

- Anexar PDF com texto, PDF digitalizado, PDF misto e imagem. Conferir o preenchimento de emissão e vencimento em documentos representativos.
- Substituir um anexo durante a leitura. Conferir que o resultado anterior não altera a nova ficha. Editar um arquivo já salvo e verificar que a leitura é usada antes de persistir.
- Simular uma data ilegível, uma leitura parcial e vencimentos conflitantes. Conferir o retorno com evidência, a possibilidade de nova tentativa e a preservação das correções manuais.
- Salvar documentos com prazo expresso, com ausência de validade confirmada e com emissão ainda desconhecida. Validar a soma de 60 dias em viradas de mês e ano.
- Registrar posteriormente uma validade expressa e conferir que a grade passa a indicar vencimento, em vez da revisão.
- Conferir o mesmo comportamento em documento da empresa, documento pessoal e declaração legada.

## Riscos e Pontos de Atenção

OCR pode confundir dígitos e rótulos, especialmente em cópias de baixa qualidade ou PDFs com conteúdo misto. Uma falha de leitura, uma página não processada ou a simples ausência de correspondência no extrator exige conferência antes de aplicar o prazo automático. Reutilizar a leitura da mesma versão durante a edição limita o custo no navegador e evita atrasos desnecessários ao salvar.

## Perguntas em Aberto

Nenhuma.

## Critérios de Aceite

- A leitura roda no primeiro anexo, na troca do arquivo e ao atualizar um documento sem troca do arquivo.
- Datas confiáveis são sugeridas para emissão e vencimento. Datas duvidosas pedem conferência e as correções manuais prevalecem até o usuário confirmar outra data.
- O checkbox permanente é retirado. A revisão de 60 dias é calculada para todos os documentos que tenham emissão conhecida e ausência de validade confirmada.
- A grade exibe a data correta de vencimento ou de revisão, com situação consistente com a resposta da API.
- Anexos, vínculos, prazos gravados anteriormente e permissões continuam acessíveis pelos fluxos atuais.

## Instruções Para /implementar

Reaproveitar o editor, o leitor local, as regras existentes de validação e as rotas atuais de documentos. Validar usando arquivos fictícios. Seguir a confirmação do projeto para qualquer operação que use banco ou acione publicação.
