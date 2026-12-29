# Plano: De/para entre o edital e os documentos da empresa

## Origem

- Task/arquivo de origem: conversa sobre a análise de editais com IA (dez/2026) e teste de leitura em cinco editais reais (28/12/2026).
- Classificação: `fullstack` (API e web de Licitações). Sem migration, sem `.env`, sem dependência nova.
- Situação: **implementado no código local em 29/12/2026** (etapas 1, 2 e 3), com teste na tela feito. Falta `/finalizar`; commit, push e deploy dependem de nova confirmação.
- Anexo: [documentos-de-para-edital-anexo.md](documentos-de-para-edital-anexo.md), com o pedido à IA, o esquema da resposta e o gabarito dos cinco editais.

## Resumo

Com um edital escolhido, as abas **Documentos de habilitação** e **Declarações** passam a mostrar, linha a linha, o que o
edital exige e o que a empresa já tem. A IA lê o edital, o sistema compara, a pessoa confere.

- A IA só lê o edital, e só quando alguém clica em "Analisar edital". Nenhum documento da empresa vai para ela, e ela não cria nada.
- A comparação é regra do sistema, pelo código do tipo de documento, nunca por palpite.
- No fim, a pessoa baixa um ZIP com os arquivos já numerados na ordem do edital.

São três etapas, nesta ordem: **1. Leitura**, **2. Tela**, **3. ZIP**. A tela só começa se a leitura final repetir o resultado do teste (1J).

### Por que mexer na leitura antes da tela

| | Leitura de hoje | Leitura nova |
|---|---|---|
| Editais do teste que terminaram | 1 de 5 | 5 de 5 |
| Exigências achadas, de 110 | não dá para comparar, 4 se perdem | 110, nas 9 leituras completas |
| Tempo | 87 s no único que terminou | 29 a 143 s |
| Custo por edital | — | US$ 0,02 a 0,15 |

Hoje a resposta estoura o limite e a análise inteira se perde, ou o edital vem em ZIP e nem abre. Em 124 editais recentes
da coleta, 10 (8%) tinham o arquivo principal em formato que o sistema não lê.

### Resultado da conferência 1J (28/12/2026)

Cinco editais lidos pelo código final do sistema, do download no portal ao resultado. **110 de 110 exigências e 10 de 10 declarações de portal.**

| Edital | Exigências | Portal | Tempo | Custo |
|---|---|---|---|---|
| 1226767 | 21 de 21 | — | 113 s | US$ 0,019 |
| 1337024 | 14 de 14 | 7 de 7 | 82 s | US$ 0,019 |
| 1014381 (obra) | 36 de 36 | — | 138 s | US$ 0,027 |
| 1337230 | 23 de 23 | — | 42 s | US$ 0,139 |
| 199729 (em ZIP) | 16 de 16 | 3 de 3 | 119 s | US$ 0,169 |

- Tipo do documento certo em todas. Trecho achado no edital em 175 de 175 linhas; número do item, em 172 de 173.
- "30 dias ou dentro da validade" agora vem como limite que só vale sem validade impressa.
- Saiu do pedido a pergunta "o material está completo?": a resposta variava por sorteio (no mesmo edital, ora sim, ora não). O sistema já sabe o que não conseguiu ler.
- Aviso que só diz "não será exigida garantia" é descartado.
- Neste PC, o Kaspersky troca o certificado de parte das conexões e a API recusa: a análise pode falhar na hora e funcionar na segunda tentativa. Não acontece em produção.

### Resultado das etapas 2 e 3 (29/12/2026)

Teste na tela com a API real sobre banco descartável, os cinco editais e as respostas da IA gravadas em 1J (sem gasto novo; total da implementação: US$ 0,373).

- Validações: tipos e montagem sem erro; testes sem falha na API (1003, mais 2 pulados), na tela (342), em `packages/ui` (55), em Finanças web (321) e nos limites do front (6).
- Banco: falham só os 10 testes antigos conhecidos, e o `jobQueue` segue sem terminar.
- Corrigido durante o teste na tela: "Substituir" mantinha a validade antiga; "Adicionar à lista" de declaração abria duas janelas; a declaração conjunta aparecia com nome e validade errados; "Arquivos do edital" quebrava letra por letra no celular; marcar "Conferido" pelo teclado perdia o foco; falha no ZIP dava mensagem genérica.
- Não testado: PDF escaneado e OpenAI.
- Em aberto: no "Editar" comum de um documento, as datas antigas continuam até clicar em "Usar…" (regra aprovada em `ocr-e-prazos-de-documentos.md`). No "Substituir" do de/para, não.

## Escopo

### Dentro do escopo

**1. Leitura do edital**

- 1A. Pedido novo: só documentos e declarações a entregar, mais avisos (visita, amostra, prova de conceito, garantia, regras gerais). Multas, fiscalização, objeto, valor e prazo ficam fora.
- 1B. Na Anthropic, troca do Claude Haiku 4.5 pelo Haiku 5.5, que no teste achou 110 de 110 (o 4.5 achou 96) e custou menos.
- 1C. Edital inteiro numa chamada, sem dividir em partes, com mais tempo e mais espaço de resposta.
- 1D. Passa a abrir ZIP, Word (DOCX) e ODT. RAR, 7z, DOC antigo e Excel aparecem como "Não lido", com o nome do arquivo.
- 1E. Uma linha com problema não derruba mais a análise: só ela é descartada ou marcada para conferir.
- 1F. A página vem da busca do trecho no texto do edital, não da IA. O número do item também é confirmado.
- 1G. Limpeza: "null" escrito vira vazio, linha genérica ("declarações diversas") sai, repetida é unida.
- 1H. Itens, lotes, valor e prazo vêm só do portal. Conferido na base: 12.202 editais abertos, todos com número do PNCP.
- 1I. "Testar integração" ganha uma chamada própria e mínima. A de hoje poderia falhar com o modelo novo.
- 1J. **Conferência antes da tela:** repetir os cinco editais com o pedido final. Segue só se as 110 exigências aparecerem.

**2. Tela do de/para**

- 2A. Uma tabela por aba, na ordem natural do edital (8.2 antes de 8.10; anexos depois; sem número por último):

  | Item · p. | O edital exige | | Você tem | Ação | Conferido por você |
  |---|---|---|---|---|---|
  | 9.1.1 b · p. 4 | Contrato social | ✅ | contrato-2024.pdf | Ver | ☑ Ana, 28/12 |
  | 9.1.2 e · p. 5 | Certidão do FGTS | ❌ | Vence antes da licitação (10/01) | Substituir | |
  | 9.1.3 a · p. 5 | Certidão de falência, até 30 dias | ✅ | falencia.pdf, emitida em 20/12 | Ver | ☐ |
  | 9.1.2 g · p. 5 | Declaração de menor, modelo do Anexo IV | ❌ | Não criada para este edital | Criar documento | |
  | 8 · p. 16, Termo de Referência | Licença ambiental de transporte | ❌ | Não está na sua lista | Adicionar à lista | |

- 2B. O que cada sinal quer dizer está na regra 1 da estratégia. ✅ é "tem e está válido", nunca "habilitado".
- 2C. No topo: contagem (✅ ⚠️ ❌ e conferidos), avisos com item e página, e os botões Analisar/Atualizar, Incluir exigência, Arquivos do edital e Baixar documentos.
- 2D. Clicar na página abre o edital nela.
- 2E. "Adicionar à lista" confirma só o nome (e a aba, quando houver dúvida) e já abre para anexar. Os próximos editais reconhecem o tipo.
- 2F. Declaração que se marca no sistema da licitação aparece como "Marcar no portal", sem pedir arquivo.
- 2G. Grupos recolhidos: "Não valem para a sua empresa", "Depois de vencer", "Não se aplica" e "Outros documentos da empresa".
- 2H. O que vai junto com a proposta (planilha de custos, dados bancários) aparece como lembrete no topo, com item e página. A aba Proposta não muda.
- 2I. A pessoa pode editar, incluir, escolher outro arquivo ou marcar "Não se aplica". Só ela marca "Conferido", e trocar o arquivo desfaz a marca.
- 2J. Saem da tela: "Marcar como pronta", "Conferência final", a barra de progresso e os 12 textos de situação.
- 2K. Texto fixo: "Análise de apoio. Confira com o edital antes de enviar."
- 2L. Sem edital escolhido a tela fica como hoje, com "Não anexado" em cinza no lugar de "Sem arquivo". No celular, "Você tem" desce para baixo da exigência.

**3. Baixar documentos (ZIP)**

- 3A. Tudo junto ou por assunto: Habilitação, Declarações, Empresa, Certidões, Contábeis.
- 3B. Nomes na ordem do edital: `1 - Habilitação/01 - 9.1.1 b - Contrato social.pdf`, `2 - Declarações/…`.
- 3C. Entram só os arquivos ligados às linhas, na versão atual. Ficam fora rascunho, vencido, "Não se aplica", "Depois de vencer" e portal.
- 3D. O mesmo arquivo em dois itens vai uma vez, com os dois números no nome.
- 3E. A proposta fica fora, para o preço não vazar junto com a habilitação.
- 3F. Antes de baixar, a janela diz o que falta e o que ainda não foi conferido, mas deixa baixar. Os originais não mudam.

### Fora do escopo

- Qualquer mudança no código da aba Proposta.
- IA que escreve texto, cria documento ou lê documento da empresa.
- Variável "Item do edital" no editor e índice para o pregoeiro (ficam para depois).
- RAR, 7z, DOC antigo, Excel e melhoria na leitura de PDF escaneado.
- Coletor, migrations, `.env`, commit, push e deploy.

## Leitura de Contexto

- `licitacoes.proposta_analise.resultado` e `licitacoes.preparacao.conteudo` são JSON: os campos novos cabem sem migration.
- A análise é por conta, edital e provedor, e fica guardada. Só uma mudança nos arquivos ou "Atualizar análise" leem de novo.
- Limites de hoje: 105 s por análise, 12 mil tokens de resposta, partes de 140 mil caracteres uma após a outra, corte em 420 mil caracteres e 160 páginas; só PDF, TXT e CSV.
- Um único campo fora do formato derruba a resposta inteira.
- `fromAnalysis` marca como "conferir" toda linha com condição. Na leitura nova, 86% das linhas têm condição (138 de 161): sem trocar essa regra, quase tudo ficaria ⚠️.
- `evaluate` só liga o arquivo sozinho se houver exatamente um candidato, e uma declaração atende uma linha só.
- A aba Proposta usa o mesmo resultado (`items`, `requirements`). O formato dela é mantido.
- "Pronta" (`finish`, `ready`, `canFinish`) só é usada no painel de exigências e na API dele.

## Impacto por Área

### Frontend

- `RequirementsPanel` vira a tabela do de/para. Reaproveita `CompactTable`, a prévia de arquivo e os diálogos que já existem.
- A prévia de PDF ganha a página inicial. Hoje abre sempre na página 1.

### Backend

- Leitura (provedor, arquivos, montagem do resultado), regras de comparação, ações da conferência e rota do ZIP.

### Banco de Dados

- Sem mudança de estrutura. Análises antigas continuam abrindo, e "Atualizar análise" traz o formato novo.

### Infra/Deploy

- Nenhuma variável nova. A análise pode levar até 5 minutos em segundo plano. Deploy no meio interrompe e pede nova tentativa, como hoje.

## Arquivos Provavelmente Afetados

API (`apps/tenders/api/src`):

- `services/proposalAiProvider.ts`: pedido, esquema, modelo, limites, mensagens e teste de conexão.
- `services/proposalAnalysisSources.ts`: ZIP, DOCX, ODT, limites, página pelo trecho, número do item, montagem do resultado.
- `services/proposalAnalysis.ts`: chamada única, tempos, versão da leitura e o que vai para a aba Proposta.
- `services/proposalAnalysisTypes.ts`: campos novos.
- `services/preparationRules.ts` e `services/preparations.ts`: regras, sinais, ordem, grupos e ações.
- `services/documentStudio.ts`: aceitar a Declaração conjunta e o anexo que serve a várias linhas.
- `routes/proposalAnalysis.ts` e `routes/preparations.ts`: teste de conexão e rota do ZIP.
- Novos: leitor de arquivos compactados e de Word, escritor de ZIP, com testes.
- `README.md` da API: seção curta sobre a análise.

Web (`apps/tenders/web/src`):

- `components/documents/RequirementsPanel.tsx`, `components/RequirementDialog.tsx`, `components/PreparationFiles.tsx`, `components/documents/DocumentContext.tsx`, `components/DocumentationFilesTab.tsx`, `screens/DocumentsScreen.tsx`.
- `components/AttachmentPreviewDialog.tsx` e `components/PdfAttachmentPreview.tsx`: página inicial.
- `utils/documentTabs.ts`: atalhos de criação.
- Novos: diálogo "Adicionar à lista" e diálogo "Baixar documentos".

## Estratégia de Implementação

### Regra 1. Sinais

| Sinal | Quando |
|---|---|
| ✅ | Certidão válida na data da licitação e dentro do limite de emissão. Outro documento presente e sem condição a conferir. Declaração assinada e feita para este edital. Tudo o que a pessoa marcou como conferido. |
| ⚠️ | Alguém precisa olhar: condição fora das certidões, atestado, contábil, documento pessoal, modelo obrigatório, "este ou aquele documento", mais de um arquivo possível, assinatura pendente, rascunho no editor, trecho ou número não confirmado, "só para" que o sistema não entende, mudou com a retificação. |
| ❌ | Sem arquivo, vencido, vence antes da licitação, emitido há mais tempo que o permitido, menos exercícios que o pedido, ou tipo fora da lista da empresa. |

- ⚠️ e ❌ sempre dizem o motivo em poucas palavras.
- ❌ não pode ser marcado como conferido. A saída é anexar, trocar ou "Não se aplica".
- Limite de emissão que vale só para certidão **sem validade impressa** dá ⚠️, nunca ❌. No teste, "30 dias ou dentro da validade" veio como limite fixo de 30 dias e daria um ❌ falso. Por isso o pedido ganha dois campos separados.

### Regra 2. Que arquivo entra em cada linha

- **Certidões:** a válida mais recente.
- **Empresa:** todos os atuais do tipo (contrato e alterações, atestados). Mais de um → ⚠️ para confirmar quais vão.
- **Contábeis:** por exercício. O sistema conta quantos há; a pessoa diz se são os anos certos.
- **Pessoais:** a pessoa escolhe de quem é.
- **Declarações:** só as criadas para este edital. A Declaração conjunta e o anexo que é modelo de várias declarações atendem várias linhas, em ⚠️ até conferir.
- O mesmo arquivo pode atender várias linhas.

### Regra 3. "Só para"

- MEI, ME ou EPP: pelo porte do cadastro.
- Cooperativa, estrangeira, empresário individual, sociedade simples: pelo tipo jurídico. Filial: pelo CNPJ.
- O cadastro mostra que não é o caso → recolhida em "Não valem para a sua empresa".
- Cadastro vazio ou texto desconhecido → linha normal, com "Só para: …" e ⚠️.

### Regra 4. Releitura e retificação

- A linha é a mesma quando o número do item e o tipo (ou o nome sugerido) são os mesmos.
- "Alterada" só quando muda o texto do edital, o prazo, o modelo ou a quantidade de exercícios. Mudança só na redação da IA não desfaz o "Conferido".
- Linha que sumiu na releitura, mas cujo trecho continua no edital, fica ⚠️ em vez de sair.
- O que a pessoa editou é mantido.

### Etapa 1. Leitura

1. Trocar pedido e esquema pelos do anexo. Os nomes em português da resposta ficam só no arquivo do provedor e são convertidos para os nomes em inglês do código.
2. Anthropic: `claude-haiku-5-5`, `output_config.effort: "medium"`, `max_tokens: 64000`, sem `thinking`. O modelo pensa por padrão, por isso o teste de conexão atual (256 tokens) não serve mais.
3. OpenAI: mesmo pedido, com o limite de resposta do modelo dela, a confirmar na documentação. Sem chave, segue sem teste real.
4. Remover `sourceBatches` e a leitura de itens. `items` passa a vir só do portal.
5. Tempos: análise 105 → 300 s, reserva no banco 150 → 345 s, leitura dos arquivos 35 → 90 s. Texto 420 mil → 1,5 milhão de caracteres, páginas 160 → 600. O limite de 6 MB por arquivo solto fica.
6. ZIP: até 30 MB, 60 MB aberto, os mesmos 12 arquivos, sem senha e sem ZIP dentro de ZIP. Leitura com `yauzl` e `saxes`, que a API já usa.
7. Validar linha a linha. Localizar a página pelo trecho; a página da IA só desempata. O trecho mostrado é cortado do próprio edital.
8. Subir a versão da leitura de 3 para 4, para "Atualizar análise" ler de novo.
9. Mandar para a aba Proposta só linhas de arquivo antes da contratação, com o "só para" dentro da condição. Sem isso, uma declaração de portal viraria pendência na proposta.
10. Mensagens claras para resposta cortada, recusa do modelo e limite da chave.
11. Rodar 1J e registrar o resultado neste plano.

Campos novos em `AnalyzedRequirement`: `annex`, `alternative`, `fiscalYears`, `maxAgeDaysWithoutExpiry`, `form`, `channel`,
`onlyFor`, e `numberVerified` na evidência. Avisos em `notices[]`: `kind`, `text`, `mandatory` e evidência.

### Etapa 2. Tela

1. Regras 1 a 4 em `preparationRules.ts`, com testes antes da tela.
2. A API devolve por linha: sinal, motivos, ação, grupo, ordem e quem conferiu (nome e data).
3. `link` passa a aceitar a Declaração conjunta e o mesmo anexo-modelo. `review` passa a aceitar linha de portal e recusa ❌.
4. `finish` e o que só ele usa saem. `validate` fica como "Já conferi" no aviso de edital alterado ou leitura parcial.
5. "Adicionar à lista" usa a rota que já cria tipos. Nome que já existe → usa o tipo existente. Não relê o edital.
6. Tabela, avisos, grupos, diálogos e a prévia na página certa.

### Etapa 3. ZIP

1. `GET /api/tenders/preparations/:id/download?conteudo=…`.
2. Escritor próprio, sem compressão, um arquivo por vez, com `crc32` de `node:zlib`.
3. Cada arquivo passa por `readVaultDocumentFile`, que já confere conta e permissão.
4. Teto de cerca de 300 MB; acima disso, "Baixe por assunto". Limite de pedidos por usuário.
5. Nome limpo e curto, com o rótulo da linha e índice de dois dígitos.

## Segurança, Dados e Multi-Tenant

- Só o edital, que é público, vai para a IA, junto com os nomes dos tipos de documento da conta. Nenhum arquivo, CNPJ ou dado pessoal.
- O pedido manda ignorar instruções escritas no edital. A IA não executa nada: só devolve uma lista, que é validada.
- Toda consulta segue filtrada por `conta_id`. A rota do ZIP confere a conta do edital e a de cada arquivo.
- Documento pessoal só entra no ZIP de quem pode vê-lo. Anexar continua restrito ao titular.
- Arquivo compactado é conteúdo não confiável: limite de tamanho, de quantidade e de expansão, sem gravar em disco e sem usar os caminhos internos.
- Nome de arquivo no ZIP é limpo de caracteres e caminhos perigosos.
- A chave da IA continua guardada como hoje e não aparece em log nem em mensagem.

## Validações Necessárias

- `npm run typecheck`, `npm run test` e `npm run build:tenders`.
- Testes de banco em Postgres descartável, nunca no de produção. Há 11 falhas antigas conhecidas em 28/12/2026.
- 1J: cinco editais com o pedido final contra o gabarito. Cerca de US$ 0,34 por rodada; no máximo US$ 1 sem avisar antes.
- Teste na tela com a API real sobre banco descartável e resposta de IA simulada, no claro, no escuro e no celular.

## Testes Recomendados

- `proposalAiProvider.test.ts`: pedido, esquema, linha ruim isolada, resposta cortada, recusa e teste de conexão.
- Leitura de ZIP, DOCX e ODT: normal, com senha, grande demais, com ZIP dentro e corrompido.
- `preparationRules.test.ts`: cada linha da tabela de sinais, escolha de arquivo, "só para", ordem natural e releitura.
- `proposalAnalysis.db.test.ts` e `preparations.db.test.ts`: análise antiga, linhas de portal, várias linhas com a mesma declaração, nome de quem conferiu e isolamento entre contas.
- Escritor de ZIP: abrir com leitor padrão, acento no nome, mesmo arquivo em dois itens, teto de tamanho, arquivo de outra conta recusado.

## Riscos e Pontos de Atenção

- **A IA pode deixar algo passar.** Foram cinco editais, com resultado completo, mas é amostra pequena. Por isso o texto de apoio, a conferência manual e "Incluir exigência".
- Quatro campos e três ajustes do pedido entraram depois do teste. É o que 1J confere.
- PDF escaneado e OpenAI não foram testados.
- Chave nova da Anthropic pode ter limite por minuto menor que um edital grande. A mensagem precisa dizer isso.
- A espera pode passar de 2 minutos. A tela avisa e a pessoa pode sair e voltar.
- Some da aba Proposta a comparação entre os itens do anexo e os do portal, porque a IA deixa de ler itens.
- Edital em ZIP: a prévia de um arquivo de dentro não abre na página; oferece baixar o ZIP.

## Perguntas em Aberto

Nenhuma impede o início. Cinco decisões para o dono confirmar na aprovação:

1. Trocar o modelo da Anthropic do Haiku 4.5 para o 5.5 (1B).
2. O que vai junto com a proposta aparece só como lembrete no topo (2H).
3. "Marcar como pronta" e "Conferência final" saem da tela (2J).
4. A IA deixa de ler itens, e some da aba Proposta a comparação com o portal (1H).
5. Gastar até cerca de US$ 1 para repetir o teste com o pedido final (1J).

## Critérios de Aceite

- Os cinco editais terminam, e as 110 exigências do gabarito aparecem com o pedido final.
- Edital em ZIP ou DOCX é lido. Arquivo não lido aparece pelo nome.
- Cada linha mostra item, página, exigência, sinal com motivo, arquivo e ação, na ordem do edital.
- Certidão com validade impressa e dentro dela nunca fica ❌ por limite de emissão que só vale sem validade.
- Nenhuma linha vira "Conferido" sem clique de uma pessoa, e trocar o arquivo desfaz a marca.
- Uma declaração conjunta atende várias linhas. Linha de portal não pede arquivo.
- "Adicionar à lista" cria o tipo, e o próximo edital já o reconhece.
- O ZIP abre no Windows, segue a ordem do edital, não traz a proposta nem arquivo de outra conta.
- A aba Proposta e a tela sem edital continuam funcionando como hoje.

## Instruções Para /implementar

1. Começar só depois da aprovação explícita deste plano.
2. Seguir a ordem 1 → 2 → 3. Rodar 1J no fim da etapa 1 e **parar para avisar** se faltar exigência do gabarito.
3. Não criar migration. Se surgir necessidade, parar e perguntar.
4. Não mexer na aba Proposta, no `.env` nem em `.plans/tasks/comercial-orcamentos.md`.
5. Avisar antes de passar de US$ 1 em chamadas à IA.
6. Fazer o teste na tela antes de `/finalizar`. Commit, push e deploy só com confirmação.
