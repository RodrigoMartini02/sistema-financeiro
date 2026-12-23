# Task: Documentos D — leitura automática só das datas (revisar ou refazer o OCR)

Índice e diretrizes: [documentos-00-indice.md](documentos-00-indice.md). Depende da task B (emissão + 60 dias).

## Contexto

A leitura automática roda no navegador: extrai o texto do PDF com `pdfjs-dist` e, sem texto (escaneado ou foto), usa OCR em português com `tesseract.js`. Depois procura datas, CNPJ, tipo sugerido e avisos (CNPJ de outra empresa, arquivo repetido, versão vigente). A mesma leitura alimenta o "Ler contrato social" das sugestões de sócios.

## Problema

Não se sabe se a leitura funciona bem; ela faz mais do que o necessário; o OCR no navegador é pesado.

## Objetivo

Ao anexar, ler **apenas a data de emissão e a data de vencimento** do arquivo. Sem vencimento no arquivo, preencher emissão + 60 dias. O usuário sempre pode corrigir.

## Escopo

### Dentro do escopo

- **Diagnóstico primeiro:** testar com arquivos gerados para o teste (PDF com texto, PDF escaneado, JPG/PNG), medindo acerto de emissão e vencimento, tempo e peso no navegador (desktop e celular).
- Decidir com base no diagnóstico: corrigir o que existe ou apagar e refazer do zero.
- Remover a sugestão de tipo, a conferência de CNPJ e os avisos de arquivo repetido/outra empresa/versão vigente.
- Aplicar emissão + 60 dias quando não houver vencimento.
- Manter a área de arrastar e o "Adicionar documento" usando a mesma leitura.

### Fora do escopo inicial

Nada específico por tipo de documento. "Ler contrato social" (sócios) só se depender do mesmo código — decidir no plano se fica ou sai.

## Impacto Previsto

### Frontend

Leitura dos arquivos e preenchimento do formulário/área de arrastar.

### Backend

Sem impacto backend identificado inicialmente (leitura no navegador).

### Banco de Dados

Sem alteração de banco identificada inicialmente.

### Infra/Deploy

Possível mudança de dependências (`tesseract.js`, `pdfjs-dist`) conforme o diagnóstico.

## Segurança e Dados

Arquivos de teste gerados para o diagnóstico; nenhum documento real enviado a serviços externos.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/utils/certificateReader.ts`, `certificateOcr.ts`, `certificateDates.ts`, `companyIntake.ts`
- `apps/tenders/web/src/components/settings/DocumentIntake.tsx` (área de arrastar)
- `apps/tenders/web/src/components/DocumentFormDialog.tsx`
- `apps/tenders/web/src/components/settings/PartnerSuggestions.tsx` (usa a mesma leitura)
- `apps/tenders/web/package.json`

## Critérios de Aceite

- Relatório do diagnóstico com acerto por formato e tempo.
- Ao anexar, emissão e vencimento vêm preenchidos quando legíveis; sem vencimento, emissão + 60 dias.
- Nenhuma lógica por tipo de documento na leitura.
- Testes da leitura com os arquivos de exemplo gerados.

## Perguntas Para o Planejamento

- Resultado do diagnóstico: corrigir ou refazer.

## Instruções Para /planejar

- Usar esta task como especificação de entrada.
- Ler `AGENT.md` e `CLAUDE.md`.
- Inspecionar arquivos citados antes de propor alterações.
- Gerar plano em `.plans/`.
- Não implementar código durante o planejamento.
- Não assumir staging ou PR.
