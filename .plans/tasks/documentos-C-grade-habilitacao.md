# Task: Documentos C — grade da Habilitação (grupo, situação com contador e exercício)

Índice e diretrizes: [documentos-00-indice.md](documentos-00-indice.md). Depende da task B.

## Contexto

A grade `DocumentationFilesTab` é usada na aba Documentos de habilitação e também na ficha da pessoa, em Contratos (atestados) e nos exercícios contábeis. A coluna Grupo mostra "Com validade"/"Sem validade", derivado de um atributo do tipo.

## Problema

A coluna Grupo não organiza nada; a situação não mostra quanto falta para vencer; o ano do balanço aparece como segunda linha do título.

## Objetivo

Grade que permita ver rapidamente o que está vencendo, filtrar por grupo e baixar arquivos.

## Escopo

### Dentro do escopo

- **Coluna Grupo:** mostra o grupo do tipo (Empresa, Certidões, Contábeis, Pessoais), criado na task B. Documento vinculado a uma pessoa aparece como Pessoais. O filtro "Todos os grupos" usa o mesmo valor.
- **Situação:** selo Válido / Vencendo / Vencido / Sem arquivo com o **contador de dias** ao lado (regra da task B).
- **Coluna Exercício:** ano do balanço (documentos com exercício contábil).
- Área de arrastar documentos acima da grade (mantida na task A).
- Conferir o efeito nas outras telas que usam a mesma grade.

### Fora do escopo inicial

Regras de tipo e de situação (task B), leitura automática (task D), grade dentro da ficha da pessoa e lista de obrigatórios (task F). Sem link "Emitir" (saiu com o `link_emissor`).

## Impacto Previsto

### Frontend

`DocumentationFilesTab` e telas que a usam.

### Backend

Sem impacto backend identificado inicialmente (dados vêm das tasks B e F).

### Banco de Dados

Sem alteração de banco identificada inicialmente.

### Infra/Deploy

Sem impacto de infra/deploy identificado inicialmente.

## Segurança e Dados

Sem mudança de autorização.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/components/DocumentationFilesTab.tsx` (colunas, `typeCategory`, `standing`)
- `apps/tenders/web/src/screens/DocumentsScreen.tsx`
- `apps/tenders/web/src/screens/ContractsScreen.tsx`, `components/settings/CompanyPartners.tsx`, `components/settings/CompanyProfileSection.tsx` (outros usos da grade)
- `apps/tenders/web/src/utils/countdown.ts` (base do contador)

## Critérios de Aceite

- Grupo mostra Empresa, Certidões, Contábeis ou Pessoais e o filtro funciona.
- Contador de dias aparece nos três estados e muda de um dia para o outro.
- Exercício aparece em coluna própria para balanços.
- Desktop e celular sem cortes; clique na linha, teclado e toque continuam funcionando.

## Perguntas Para o Planejamento

Nenhuma pendente.

## Instruções Para /planejar

- Usar esta task como especificação de entrada.
- Ler `AGENT.md` e `CLAUDE.md`.
- Inspecionar arquivos citados antes de propor alterações.
- Gerar plano em `.plans/`.
- Não implementar código durante o planejamento.
- Não assumir staging ou PR.
