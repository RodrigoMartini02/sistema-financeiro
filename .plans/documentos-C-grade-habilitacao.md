# Plano: Documentos C — grade da Habilitação (exercício, contador do dia e área de arrastar)

## Origem

- Task/arquivo de origem: `.plans/tasks/documentos-C-grade-habilitacao.md` (índice em `.plans/tasks/documentos-00-indice.md`)
- Classificação: `frontend-only`
- Aprovado em 23/12/2026, com as decisões: área de arrastar entre as abas e o campo "Edital"; coluna Exercício sempre visível na habilitação, sem tratamento para celular; situação calculada no navegador.

## Resumo

Parte da task C já entrou com a B (`8e92a057`): coluna Grupo com Empresa, Certidões, Contábeis e Pessoais, filtro "Todos os grupos" com o mesmo valor, documento de pessoa como Pessoais e situação com contador. Falta: o exercício em coluna própria, o contador que vira de um dia para o outro sem recarregar a lista e a área de arrastar acima da grade.

## Escopo

### Dentro do escopo

- **Coluna Exercício** na grade de habilitação (`section="qualification"`, sem declarações): o ano do balanço (`accountingYear`), "—" nos demais. O ano sai da linha de baixo do título; o titular continua nela.
- **Situação calculada no navegador:** a grade usa `documentStandingOn(validUntil, hoje)` para todos os documentos (hoje só os rascunhos), com o dia de Brasília vindo do `useNow`. Assim o contador muda de um dia para o outro com a tela aberta.
- **Área de arrastar acima da grade:** o `DocumentIntake` passa a ficar entre as abas e o campo "Edital", na aba Documentos de habilitação.
- **Outras telas da grade:** conferir que a ficha da pessoa (`CompanyPartners`, `section="personal"`) e os atestados em Contratos (`ContractsScreen`, `section="contracts"`) continuam iguais, sem a coluna Exercício.

### Fora do escopo

- Tratamento para celular (esconder coluna, mudar `ListView.tsx` ou CSS): decisão do Rodrigo, a tabela rola para o lado como hoje.
- Regras de tipo e situação (task B), leitura automática (task D), grade dentro da ficha da pessoa e lista de obrigatórios (task F), link "Emitir".
- API, banco e avisos: os avisos continuam vindo da API.

## Leitura de Contexto

- `components/DocumentationFilesTab.tsx`: `typeCategory` e a coluna Grupo já usam os grupos da B; `standing` monta "Situação · contador" a partir de `status` e `daysToExpire` da API (rascunhos usam `documentStandingOn`); o ano aparece em `[row.holder, row.document?.accountingYear]`; `today = getBrasiliaTodayIso()` calculado no render.
- `main.tsx`: `refetchOnWindowFocus: false`, então a lista do cofre não recarrega sozinha e o contador da API fica parado.
- `hooks/useNow.ts`: hora atual renovada a cada minuto (já usado nas contagens dos editais).
- `utils/vault.ts`: `documentStandingOn(validUntil, today)` e `documentCountdownLabel` (task B).
- `screens/DocumentsScreen.tsx`: o `DocumentIntake` é renderizado depois do `Library` (abaixo do Acervo), fora dele de propósito: o `Library` é recriado a cada troca de aba (`key={account + group}`) e o envio em revisão precisa continuar montado (`hidden` fora da aba de habilitação).
- `components/settings/CompanyProfileSection.tsx`, citado na task, não usa a grade.

## Impacto por Área

### Frontend

`DocumentationFilesTab.tsx` (coluna Exercício, situação com o dia atual) e `DocumentsScreen.tsx` (posição do `DocumentIntake`).

### Backend

Nenhum.

### Banco de Dados

Nenhum.

### Infra/Deploy

Só o deploy do frontend, com confirmação.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/components/DocumentationFilesTab.tsx`
- `apps/tenders/web/src/screens/DocumentsScreen.tsx`
- `apps/tenders/web/src/components/DocumentationFilesTab.test.ts`

## Estratégia de Implementação

1. Em `DocumentationFilesTab`, trocar `const today = getBrasiliaTodayIso()` pelo dia de Brasília derivado de `useNow()` (sem novo hook se `getBrasiliaTodayIso` aceitar a data; senão, função pequena em `utils/dates.ts`).
2. `standing` passa a receber a situação de `documentStandingOn(document.validUntil, today)` para documentos e rascunhos; via anterior e declarações continuam como estão.
3. Coluna `accountingYear` ("Exercício") depois de Grupo, só quando `qualification`; tirar o ano da linha de baixo do título.
4. Em `DocumentsScreen`, mover o bloco do `DocumentIntake` para antes do `Library`, mantendo o `hidden` e a regra de `intakePending`.
5. Testes: coluna Exercício (cabeçalho e ano), "—" sem exercício, ausência da coluna fora da habilitação; contador com datas relativas a hoje (`addCalendarDays(getBrasiliaTodayIso(), n)`), já que a situação deixa de vir de `status` da API.

## Segurança, Dados e Multi-Tenant

Sem mudança de autorização nem de dados; a grade só muda a apresentação do que a API já entrega à conta.

## Validações Necessárias

- `npm test --workspace apps/tenders/web`, `npm run typecheck`, `npm run build:tenders`.
- Teste visual (skill `/run`, banco local, conta `teste.visual@local.test`): aba de habilitação (área de arrastar acima, Exercício, situação), ficha da pessoa e atestados em Contratos; modo claro e escuro; clique, teclado e toque nas linhas.

## Testes Recomendados

Os da estratégia (passo 5) em `DocumentationFilesTab.test.ts`.

## Riscos e Pontos de Atenção

- A grade passa a se redesenhar a cada minuto (`useNow`): barato, mas novo.
- Perto da meia-noite, o navegador e a API podem diferir em um dia por alguns segundos; os avisos seguem a API.
- O `DocumentIntake` precisa continuar montado ao trocar de aba com arquivos em revisão.

## Perguntas em Aberto

Nenhuma.

## Critérios de Aceite

- Exercício em coluna própria na habilitação, com o ano do balanço e "—" nos demais; fora da habilitação, sem a coluna.
- Contador nos três estados, calculado com o dia atual, e muda de um dia para o outro sem recarregar a lista.
- Área de arrastar entre as abas e o campo "Edital"; arquivos em revisão não se perdem ao trocar de aba.
- Ficha da pessoa e atestados em Contratos sem mudança indesejada; clique na linha, teclado e toque funcionando.

## Instruções Para /implementar

- Seguir a estratégia na ordem; não mexer em `ListView.tsx`, CSS nem API.
- Teste visual obrigatório (skill `implementar`) com a conta de teste local.
- Sem commit, push ou deploy.
