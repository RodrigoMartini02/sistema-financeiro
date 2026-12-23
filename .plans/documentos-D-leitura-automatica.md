# Plano: Documentos D — leitura automática só das datas e fim do envio em lote

## Origem

- Task/arquivo de origem: `.plans/tasks/documentos-D-leitura-automatica.md` (índice em `.plans/tasks/documentos-00-indice.md`)
- Classificação: `frontend-only` + `documentação`
- Aprovado em 23/12/2026. Decisão do Rodrigo: **remover o envio em lote por completo, sem deixar referências**. Recomendações adotadas: diagnóstico só no computador; "Ler contrato social" dos sócios mantido, sem o resumo; corrigir ou refazer decidido com o Rodrigo depois do relatório do diagnóstico.

## Resumo

A leitura automática passa a ler **só a emissão e o vencimento**, igual para todo tipo, num único lugar: o formulário "Adicionar documento". Sem vencimento no arquivo, emissão + 60 dias (regra da B, já no formulário). O envio em lote (`DocumentIntake`, a área "Arraste os arquivos ou clique para selecionar") sai inteiro, com o `companyIntake.ts` e tudo que só ele usava. Antes de mexer na leitura, um diagnóstico mede o acerto e o tempo da leitura atual com arquivos fictícios.

## Escopo

### Dentro do escopo

- **Fase 1 — diagnóstico (sem mudar o produto):** gerar arquivos fictícios no PC, sem dependência nova (PowerShell `System.Drawing` para JPG/PNG; PDF montado por script: com texto e com a imagem dentro, "escaneado"); variações: emissão e validade, só emissão, data por extenso, período "de … a …", sem rótulo. Rodar a leitura atual no app local (Vite, banco local) e medir acerto de emissão e vencimento e tempo (primeira leitura, que baixa o OCR, e as seguintes). Relatório ao Rodrigo; ele decide **corrigir** ou **refazer**.
- **Fase 2 — leitura só de datas** (forma final conforme a decisão da fase 1):
  - leitor único, sem regra por tipo e sem CNPJ: procura só emissão (emissão, expedição, emitido em) e vencimento (validade, válido até, vencimento, vigência, período); datas repetidas iguais contam uma vez; duas datas diferentes no mesmo campo, emissão depois do vencimento ou emissão futura lida por OCR deixam o campo em branco e pedem conferência;
  - `readDocumentFile(file, signal)` sem tipo e sem CNPJ; o formulário aplica emissão + 60 dias quando não houver vencimento (`applyDocumentDateReading`, já existente);
  - arquivos renomeados: `certificateReader.ts` → `documentReader.ts`, `certificateOcr.ts` → `documentOcr.ts`, `certificateDates.ts` → `documentDates.ts`.
- **Remoção do envio em lote, sem deixar referências:**
  - apagar `components/settings/DocumentIntake.tsx`, `utils/companyIntake.ts` e `utils/companyIntake.test.ts`;
  - `DocumentsScreen.tsx`: tirar o import, o estado `intakePending` e o bloco da área de arrastar (incluído pela C acima da grade);
  - `services/vaultService.ts`: `fetchVaultDocumentFile` e `addVaultAccountingYear` ficam só se ainda tiverem uso (ver o item do exercício);
  - `apps/tenders/PREPARACAO.md`: tirar a frase da área de arrastar (`DocumentIntake`);
  - conferir por busca que não sobra `DocumentIntake`, `intakePending`, `companyIntake`, `analyzeCompanyFile`, `readingKind`, "Arraste os arquivos", "Salvar selecionados", "já está no cofre" nem "já está na seleção" fora de `.plans/`.
- **Exercício contábil no formulário:** hoje só o lote cadastrava um ano novo (`addVaultAccountingYear`); a API recusa ano que não existe ("Adicione o exercício no perfil da empresa"). O campo "Exercício contábil" do "Adicionar documento" passa a aceitar digitar o ano (1900 a 2100) e, ao salvar, cadastra o ano antes, se ainda não existir. Sem mudança na API.
- **"Ler contrato social" (sócios, `PartnerSuggestions.tsx`):** continua usando a extração de texto (`readContractPages`) e `matchContract`; sai o resumo "Conferir contrato social" e os avisos de CNPJ e razão social que vinham do `analyzeCompanyFile`.
- **Task F:** ajustar `.plans/tasks/documentos-F-cadastro-e-bloqueio.md` para a ficha da pessoa não ter área de arrastar (feito junto com este plano).

### Fora do escopo

- Regra por tipo de documento na leitura (nenhuma).
- Soltar arquivo dentro do formulário (pode voltar depois, como melhoria).
- API e banco (o endpoint `POST /vault/accounting-years` continua como está).
- Celular: o diagnóstico mede só no computador; o Rodrigo testa no celular depois, se quiser.

## Leitura de Contexto

- `utils/certificateReader.ts`: `readDocumentFile` (texto do PDF com `pdfjs-dist`; sem texto ou imagem, OCR) e `readContractPages` (usado pelo lote e pelos sócios).
- `utils/certificateOcr.ts`: `tesseract.js` 7 com o modelo português `4.0.0_best_int` (~1,4 MB) e o núcleo LSTM (~3,8 MB), carregados só quando há OCR; pdf.js ~1,5 MB, também sob demanda.
- `utils/certificateDates.ts`: datas por rótulo, mas com regra por tipo (títulos da Certidão Federal, Trabalhista e FGTS) e conferência de CNPJ nas certidões.
- `utils/companyIntake.ts`: classificação do tipo, pessoa pelo CPF, CNPJ de outra empresa, exercício, resumo e descrição; `readingKind` passa o "tipo de leitura" ao formulário.
- `components/settings/DocumentIntake.tsx`: o lote; confere repetidos baixando todos os arquivos do cofre (`fetchVaultDocumentFile`) e cadastra exercícios (`addVaultAccountingYear`, único uso).
- `components/DocumentFormDialog.tsx`: lê as datas ao escolher o arquivo (`readAttachmentDates(selected, readingKind(type), companyCnpj, signal)`) e tem o "Criar tipo"; o exercício é um `Select` dos anos já cadastrados.
- `utils/vault.ts`: `applyDocumentDateReading` (sugere +60) usa o tipo `CertificateDates`.

## Impacto por Área

### Frontend

Leitura, formulário, tela de Documentos e sócios, conforme o escopo.

### Backend

Nenhum.

### Banco de Dados

Nenhum.

### Infra/Deploy

Só o deploy do frontend, com confirmação. `package.json` muda apenas se o diagnóstico mostrar que o OCR não compensa (decisão do Rodrigo).

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/utils/certificateReader.ts`, `certificateOcr.ts`, `certificateDates.ts` (renomeados), `certificateDates.test.ts` (renomeado e reescrito), `readAttachmentDates.ts`, `vault.ts`
- `apps/tenders/web/src/utils/companyIntake.ts` e `companyIntake.test.ts` (apagados)
- `apps/tenders/web/src/components/settings/DocumentIntake.tsx` (apagado)
- `apps/tenders/web/src/components/DocumentFormDialog.tsx`
- `apps/tenders/web/src/components/settings/PartnerSuggestions.tsx`
- `apps/tenders/web/src/screens/DocumentsScreen.tsx`
- `apps/tenders/web/src/services/vaultService.ts`
- `apps/tenders/PREPARACAO.md`
- arquivos de exemplo pequenos para os testes (pasta a definir junto dos testes da leitura)

## Estratégia de Implementação

1. **Diagnóstico:** gerar os arquivos, rodar a leitura atual no app local e entregar o relatório (acerto por formato e tempo). **Parar e esperar a decisão do Rodrigo** (corrigir ou refazer) antes do passo 2.
2. Leitor único de datas e renomeação dos arquivos; `readDocumentFile` sem tipo e CNPJ.
3. `DocumentFormDialog`: leitura sem `readingKind`; exercício digitável, cadastrado antes de salvar quando novo.
4. Remover o envio em lote (arquivos, `DocumentsScreen`, serviços sem uso, `PREPARACAO.md`) e conferir por busca que não sobrou referência.
5. `PartnerSuggestions`: manter a leitura dos sócios, tirar o resumo e os avisos.
6. Testes: leitor de datas com os textos dos arquivos de exemplo; extração do PDF com texto pelo `pdfjs-dist` no Node; exercício novo no formulário. O OCR é conferido só no navegador.

## Segurança, Dados e Multi-Tenant

Sem mudança de autorização. Arquivos de teste fictícios; nenhum documento real sai do PC nem vai a serviço externo. Sai o download de todos os arquivos do cofre que o lote fazia para achar repetidos.

## Validações Necessárias

- `npm test --workspace apps/tenders/web`, `npm run typecheck`, `npm run build:tenders`.
- Teste visual (skill `implementar`, banco local, conta `teste.visual@local.test`): "Adicionar documento" com os arquivos de exemplo (datas lidas, +60 sem vencimento, conferência quando há conflito), exercício novo num balanço, aba de habilitação sem a área de arrastar e "Ler contrato social" dos sócios.

## Testes Recomendados

Os do passo 6.

## Riscos e Pontos de Atenção

- Sem o lote, a primeira carga do cofre é um documento por vez.
- Sem o aviso de repetido, o mesmo arquivo pode ser enviado duas vezes (a pessoa apaga um).
- Exercício novo: o formulário passa a ser o único caminho; se o cadastro do ano falhar, o documento não é salvo e o erro aparece no formulário.
- OCR no celular não medido.

## Perguntas em Aberto

- Depois do diagnóstico: corrigir ou refazer a leitura (decisão do Rodrigo).

## Critérios de Aceite

- Relatório do diagnóstico com acerto por formato e tempo.
- Ao anexar, emissão e vencimento preenchidos quando legíveis; sem vencimento, emissão + 60 dias; sempre editáveis.
- Nenhuma lógica por tipo de documento na leitura.
- Envio em lote removido sem referências no código e na documentação (fora de `.plans/`).
- Balanço de um exercício novo pode ser anexado pelo formulário.
- "Ler contrato social" dos sócios continua achando os sócios.
- Testes da leitura com os arquivos de exemplo.

## Instruções Para /implementar

- Fazer o diagnóstico primeiro e parar para a decisão do Rodrigo.
- Não mudar API nem banco; não adicionar dependência sem a decisão do diagnóstico.
- Teste visual obrigatório com a conta de teste local.
- Sem commit, push ou deploy.
