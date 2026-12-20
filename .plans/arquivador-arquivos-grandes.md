# Plano de Implementação: o arquivador envia arquivos grandes e isola as falhas

## Origem

- Contexto: em 20/12/2026, a tarefa `diario-arquivo-r2` esgotou as 5 tentativas. Dois PDFs de cerca de 120 MB do Diário de MT 2026 estouravam o tempo (`ETIMEDOUT`) no envio único ao R2.
- Data do planejamento: 2026-12-20
- Classificação: `backend-only` (sem banco)

## Resumo

O arquivador (`scripts/diaries/arquivar-diarios-r2.cjs`) tem quatro problemas:

- envia cada arquivo num único `PutObject`, sem nova tentativa e com limite fixo de 5 minutos;
- confere o hash baixando o objeto do R2, com esse mesmo limite;
- começa pelos arquivos maiores;
- fora do modo `--follow`, para depois de 3 falhas.

Resultado: os arquivos grandes derrubam a tarefa inteira e os pequenos nem chegam a ser tentados.

## Escopo

### Dentro do escopo

1. Envio em partes (multipart) para arquivos acima de 32 MB:
   - partes de 16 MB, cada uma com até 3 tentativas e limite de tempo proporcional ao tamanho;
   - `AbortMultipartUpload` quando o envio falhar;
   - `HeadObject` antes de enviar, para pular o que já está no R2.
2. Envio único com até 3 tentativas para arquivos de até 32 MB.
3. A conferência no R2 ganha limite de tempo proporcional ao tamanho e até 3 tentativas.
4. Falha isolada por arquivo, registrada em `<arquivo>.r2-falha.json`. A espera antes de tentar de novo vai de 30 minutos a 24 h; enquanto ela não vence, o arquivo é pulado. O registro é apagado quando o arquivo for confirmado.
5. Código de saída 1 só quando nada for confirmado e houver 3 falhas seguidas. A execução para apenas nas falhas seguidas, não no total de falhas.
6. A fila passa a chamar o arquivador com `--smallest`, para os arquivos menores irem primeiro.
7. Testes: `partRanges`, `failureBackoffMs`, `archiverExitCode`, o registro de falhas e `uploadMultipart` com um cliente falso.

### Fora do escopo

- O formato e as chaves no R2.
- A publicação.
- O modo `--follow`.
- O `queue retry` da tarefa de hoje, que depende de autorização à parte.

## Riscos e pontos de atenção

- Com a rede muito lenta, um arquivo grande ainda pode falhar. Nesse caso só ele fica em espera, e os demais seguem.
- Se o processo morrer no meio do envio, sobram partes incompletas no R2, que ele descarta sozinho.
- Os registros `.r2-falha.json` ficam na pasta de trabalho dos diários.
- Os arquivos maiores podem ficar para a rodada seguinte, por causa do limite de 500 arquivos por tarefa.

## Critérios de aceite

- Os arquivos grandes sobem em partes ou ficam em espera, sem derrubar a tarefa.
- Os arquivos pequenos sobem na mesma rodada.
- A tarefa só falha quando nada sobe.
- Typecheck, testes e build passam, e a versão é publicada.
