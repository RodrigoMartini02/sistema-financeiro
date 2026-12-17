# Paginação do editor de Licitações

## Homologação local

Os documentos usam um único editor TipTap. As quebras automáticas são decorações do ProseMirror e não entram no JSON, no histórico ou nas versões salvas. As quebras manuais são nós `pageBreak`. As propriedades de parágrafo e os estilos ficam no documento. Os modelos antigos mantêm as margens, os espaçamentos e a fonte base anteriores até que sejam editados.

Documentos novos usam Noto Serif 12 pt, entrelinhas 1,5, recuo de 1,25 cm e espaço posterior de 6 pt. O timbrado pode aumentar as margens superior e inferior. O modo automático reconhece elementos nos terços superior e inferior. Para um elemento fora da faixa esperada ou uma decoração junto à borda, escolha **Cabeçalho**, **Rodapé** ou **Fundo decorativo** no editor de timbrados.

O PDF é a referência visual. Ele usa as posições medidas no navegador depois do carregamento das fontes. O Word recebe parágrafos e tabelas editáveis, quebras manuais e o timbrado como imagem de fundo. O Word recompõe as linhas com as fontes instaladas. Quando os limites da primeira página e das demais diferem, o DOCX usa a maior margem de cada lado para proteger o corpo em toda a seção.

## Roteiro para a conta de homologação

Usar uma cópia da Declaração Unificada da Aether com o timbrado preto e azul. O editor salva edições automaticamente. Conferir a prévia em PDF antes de emitir.

| Cenário | Resultado esperado |
| --- | --- |
| Abrir um modelo antigo e fechar sem digitar | O conteúdo e a versão permanecem intactos. |
| Comparar a primeira folha com as seguintes | Cada página mede 210 × 297 mm. O timbrado respeita a configuração de exibição e a distância de segurança. |
| Alterar a variável de objeto para um texto longo | O texto continua na próxima folha. Ao encurtar o valor, as folhas excedentes desaparecem. |
| Pressionar Ctrl+Enter duas vezes | A folha vazia intencional permanece no editor e nas exportações. Backspace e Delete removem as quebras nos limites do texto. |
| Selecionar texto atravessando duas páginas | Copiar, aplicar negrito, desfazer e refazer preservam o conteúdo. O zoom não altera a quantidade de páginas. |
| Aplicar Alíneas e itens e ajustar o recuo suspenso | As continuações se alinham ao texto. O marcador automático é independente dos caracteres digitados. |
| Usar Local e data antes da assinatura | A data e a assinatura ficam juntas. Conferir a razão social, o CNPJ, o representante opcional e o espaço reservado. |
| Repetir o cabeçalho de uma tabela longa e inserir uma imagem larga | O cabeçalho reaparece no início de cada trecho e a imagem cabe entre as margens. |
| Abrir um modelo com campos obrigatórios pendentes | A prévia indica rascunho. Os exemplos não aparecem nos dados salvos ou na cópia para emissão. |
| Tentar emitir uma cópia incompleta | A emissão fica bloqueada. Após preencher os dados válidos, conferir o PDF e o arquivo editável no Word. |

## Verificações executadas

- No Chromium, com dados isolados, foram testadas páginas únicas, a referência de duas páginas, uma tabela de 80 linhas em três páginas e um documento de dez páginas. Os 290 parágrafos deste último foram extraídos do PDF em sequência.
- O teste com a referência local usou o texto e a arte do cabeçalho do DOCX, com um rodapé de teste. O cadastro real da Aether não foi acessado.
- Foram verificados no XML do DOCX o recuo, as quebras manuais, os cabeçalhos e as propriedades de agrupamento. A aparência no Word e a emissão na conta de homologação ainda precisam ser conferidas.
- Quando uma linha indivisível de tabela ou assinatura excede toda a área útil, o editor avisa e bloqueia a exportação até o ajuste.

## Manutenção

- `format.ts`, `measure.ts` e `pagination.ts` calculam estilos, linhas e intervalos. `pageExtension.ts` aplica as decorações. `Pages.tsx` organiza a tela.
- `capture.ts` prepara a geometria para `pdfDefinition.ts` e `pdf.worker.ts`. `word.ts` monta o DOCX.
- A API e o navegador usam `documentFields.ts` para resolver e conferir variáveis. A validação de emissão usa vínculos da conta e as configurações reais.
- Os testes ficam em `pagination.test.ts`, `studio.test.ts` e `documentInput.test.ts`. As verificações são `npm test`, `npm run typecheck`, `npm run build:tenders`, `npm --prefix apps/tenders/api test` e `npm --prefix apps/tenders/api run build`.

O projeto mantém a tabela aberta já instalada. [Tiptap Pages](https://tiptap.dev/docs/pages/core-concepts/limitations) exige o TableKit Pro para paginação. [Pagination Plus](https://tiptapplus.com/pagination-plus/install/) oferece integração com outra extensão de tabelas. A implementação local usa as medições do próprio editor para aplicar os limites de cada timbrado e reaproveitar o gerador PDF sem outra biblioteca de paginação.
