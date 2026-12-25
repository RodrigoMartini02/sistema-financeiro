# Plano: CEP preenche o endereço em Licitações

## Origem

- Task/arquivo de origem: pedido no chat em 25/12/2026, com captura da ficha pessoal ("poderia fazer autocomplete ao adicionar o cep?")
- Classificação: `frontend-only`
- Aprovado em 25/12/2026 com o escopo nos três lugares: ficha pessoal, Endereço da sede e editor do sócio.

## Resumo

Ao digitar um CEP de 8 dígitos, o Licitações busca o endereço no ViaCEP, como o cadastro de clientes já faz, e preenche Logradouro, Bairro, Município/Cidade e UF, só nos campos vazios. Número e Complemento seguem à mão. Falha ou CEP inexistente mostram um aviso curto, sem bloquear nada.

## Escopo

### Dentro do escopo

- **Busca compartilhada:** `findPostalAddress` sai de `utils/customerForm.ts` para `utils/postalAddress.ts`, sem mudar o comportamento (ViaCEP, `credentials: 'omit'`, `referrerPolicy: 'no-referrer'`, tempo limite de 7 s). O cadastro de clientes passa a importar de lá.
- **Regra de preenchimento:** função pura que, dado o endereço atual e o encontrado, devolve só os campos vazios a preencher (logradouro, bairro, município/cidade, UF).
- **Hook `usePostalAutofill`:** dispara a busca quando o CEP chega a 8 dígitos, ignora a resposta de um CEP que já mudou e expõe o estado da busca para o aviso.
- **Ficha pessoal** (`PersonFormDialog`): busca no CEP do Endereço residencial; não busca quando a ficha abre só para consulta.
- **Endereço da sede** (`CompanyDetailsDialogs`): busca no CEP; preenche Logradouro, Bairro, Cidade e UF.
- **Editor do sócio** (`CompanyPartners` → `PartnerFields`): busca no CEP de "Dados pessoais e endereço" e ganha a máscara 00000-000, como as outras telas. Ligado só no editor do sócio, não nas sugestões da Receita (`PartnerSuggestions`, que esconde os campos não detectados).
- **Aviso** abaixo do endereço (`role="status"`, texto pequeno e discreto):
  - "Consultando CEP…";
  - "CEP não encontrado. Preencha o endereço manualmente.";
  - "Não foi possível consultar o CEP. Preencha o endereço manualmente."

### Fora do escopo

- Mudar o comportamento do cadastro de clientes (só muda de onde importa a busca).
- Finanças, que tem a própria busca em `apps/finance/web/src/services/cepService.ts`.
- Busca pelo servidor (proxy na API) e qualquer mudança na API ou no banco.
- Texto da política de privacidade (o ViaCEP não está na lista de fornecedores, como já acontece hoje no cadastro de clientes).
- Sobrescrever campos já preenchidos ao trocar o CEP.

## Leitura de Contexto

- `apps/tenders/web/src/utils/customerForm.ts:161`: `findPostalAddress`, já usado por `components/CustomerForm.tsx` (busca ao completar 8 dígitos, preenche só o vazio, aviso "Consultando CEP…").
- `apps/tenders/web/src/components/PersonFormDialog.tsx`: `addressFields` e `detailInput` (CEP com `formatCep`, UF em `Select` com `BRAZIL_STATES`), estado `details`/`setDetails`, `readOnly` da ficha.
- `apps/tenders/web/src/components/settings/CompanyDetailsDialogs.tsx:177-195`: fieldset "Endereço da sede", `values`/`setField`, UF em `Select` ("Não informada").
- `apps/tenders/web/src/components/settings/PartnerFields.tsx`: campos genéricos com `onChange(patch)`, usado em `CompanyPartners.tsx:183` (editor) e em `PartnerSuggestions.tsx:147` (`detectedOnly`).
- Sem CSP no projeto que restrinja `connect-src`.

## Impacto por Área

### Frontend

Três formulários de Licitações ganham a busca; um util e um hook novos; o cadastro de clientes muda só o import.

### Backend

Nenhum.

### Banco de Dados

Nenhum.

### Infra/Deploy

Nenhum. Vai no deploy normal do web de Licitações.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/utils/postalAddress.ts` (novo) e `utils/postalAddress.test.ts` (novo)
- `apps/tenders/web/src/hooks/usePostalAutofill.ts` (novo)
- `apps/tenders/web/src/utils/customerForm.ts` (sai `findPostalAddress`)
- `apps/tenders/web/src/components/CustomerForm.tsx` (import)
- `apps/tenders/web/src/components/PersonFormDialog.tsx`
- `apps/tenders/web/src/components/settings/CompanyDetailsDialogs.tsx`
- `apps/tenders/web/src/components/settings/PartnerFields.tsx`
- `apps/tenders/web/src/components/settings/CompanyPartners.tsx`

## Estratégia de Implementação

1. Criar `utils/postalAddress.ts` com `findPostalAddress` (movida sem mudança) e a regra de preenchimento dos campos vazios; trocar o import no `CustomerForm`.
2. Criar `usePostalAutofill`: recebe quem aplica o endereço, guarda o último CEP pedido e descarta respostas antigas; estado `idle | loading | not_found | error`.
3. Ligar na ficha, na sede e no editor do sócio. Aplicar o endereço com atualização funcional do estado (`setX(current => …)`), para não apagar o que a pessoa digitou enquanto a busca corria.
4. No `PartnerFields`, uma prop opcional liga a busca e a máscara do CEP; só o `CompanyPartners` passa essa prop.
5. Aviso com o mesmo estilo dos textos auxiliares de cada tela.

## Segurança, Dados e Multi-Tenant

- O ViaCEP recebe só os 8 dígitos, pelo navegador, sem cookies e sem referência de origem; nenhum outro dado da pessoa ou da conta sai.
- Nada é gravado sem o Salvar de cada formulário; a validação do servidor continua igual.
- Sem mudança de permissão: a ficha só de consulta não busca, e os campos desabilitados não mudam.

## Validações Necessárias

- `npm run typecheck` (só o erro conhecido de `logger.ts:71`)
- `npm test --workspace apps/tenders/web` e `npm test` na raiz
- `npm run build:tenders`

## Testes Recomendados

- `postalAddress.test.ts` com `fetch` simulado: CEP válido devolve o endereço; `erro: true` vira "não encontrado"; resposta não OK vira falha; CEP com menos de 8 dígitos é recusado sem chamar a rede; a regra de preenchimento só preenche o vazio.
- **Teste visual local** (Licitações, banco local):
  - ficha com o CEP 88801-600 preenchendo Criciúma/SC;
  - campo já digitado não é sobrescrito;
  - CEP inexistente mostra o aviso;
  - Endereço da sede e editor do sócio com o mesmo comportamento;
  - ficha só de consulta sem busca;
  - modo escuro e largura estreita.

## Riscos e Pontos de Atenção

- Dependência de um serviço externo gratuito: fora do ar, só aparece o aviso e o preenchimento fica manual.
- Corrida entre CEPs digitados em sequência: o hook descarta a resposta antiga.
- O CEP pode cobrir uma cidade inteira (CEP geral): vem só cidade e UF, e logradouro e bairro ficam para a pessoa.

## Perguntas em Aberto

Nenhuma.

## Critérios de Aceite

- Nos três formulários, um CEP válido preenche logradouro, bairro, município/cidade e UF que estavam vazios, sem mexer no que já tinha texto.
- CEP inexistente ou falha de rede mostram o aviso e não travam o formulário.
- A ficha só de consulta não dispara a busca.
- O cadastro de clientes segue funcionando como antes.
- Validações e testes passam; o teste visual não mostra quebra de layout.

## Instruções Para /implementar

- Implementar num commit separado do item 5 da auditoria, que ainda está sem commit no local.
- Não mexer em API, banco, `.env` nem na política de privacidade.
- Manter o comportamento do `CustomerForm` igual (só o import muda).
