# Documentos: tipos padrão e fim do campo Descrição

## Origem

Conversa sobre a análise de editais com IA (dez/2026). Antes do "de/para" entre o edital e os documentos, a conta precisa
já nascer com os documentos mais pedidos, só para anexar. Aprovado pelo usuário para o código local.

## Resumo

- 33 tipos padrão, só com nome, em três grupos: Empresa, Certidões e regularidade, Contábeis; mais as Declarações.
- Documento que não vence deixa de pedir vencimento.
- O campo Descrição sai do formulário; o nome do arquivo aparece no lugar dele.

## Escopo

Dentro: tipos, grupos, regra de vencimento, formulário, grade, avisos, arquivo da migration 0043, testes, README.

Fora: IA, de/para, ZIP, aba Proposta, execução de migrations, commit, push, deploy, `.env`.

### Lista (`*` = obrigatório hoje; Procuração só para o representante que não é sócio-administrador)

**Empresa**
1. Contrato social ou ato constitutivo *
2. Alteração contratual
3. Documento de identidade do sócio ou representante (RG ou CNH) *
4. Procuração do representante legal *
5. Comprovante de inscrição estadual ou municipal
6. Atestado de capacidade técnica
7. Contrato ou nota fiscal que comprova o atestado
8. Certificado de registro no INPI (marca ou patente)

**Certidões e regularidade**
9. Comprovante de inscrição no CNPJ (Cartão CNPJ) *
10. Certidão de débitos federais e dívida ativa da União (inclui INSS)
11. Certidão de regularidade com a Fazenda Estadual
12. Certidão de regularidade com a Fazenda Municipal
13. Certificado de regularidade do FGTS (CRF)
14. Certidão negativa de débitos trabalhistas (CNDT)
15. Certidão negativa de falência e recuperação judicial
16. Certidão negativa correcional (CGU)
17. Certidão simplificada da Junta Comercial
18. Certidão específica da Junta Comercial
19. Comprovante de cadastro no SICAF
20. Alvará de localização e funcionamento

**Contábeis**
21. Balanço patrimonial *
22. Demonstração do resultado do exercício (DRE)
23. Termos de abertura e encerramento
24. Recibo de entrega da escrituração contábil (SPED/ECD)
25. Demonstrativo de índices econômicos

**Declarações**
26. Declaração conjunta
27. Declaração de enquadramento como ME ou EPP
28. Declaração de que não emprega menor
29. Declaração de inexistência de fato impeditivo
30. Declaração de cumprimento dos requisitos de habilitação
31. Declaração de reserva de cargos para pessoa com deficiência e reabilitado
32. Declaração de elaboração independente de proposta
33. Carta de credenciamento

## Regra de vencimento

| Tipo | Vencimento |
| --- | --- |
| Certidões e regularidade | obrigatório, com a sugestão de emissão + 60 dias |
| Alvará, INPI, identidade, procuração | opcional, sem sugestão |
| Tipo de Empresa criado pela conta | opcional, sem sugestão |
| Demais padrões de Empresa e todos os Contábeis | não tem |
| Proposta e Declarações | obrigatório, como hoje |

## Estratégia

- `api/src/domains.ts` é a fonte única da lista e da regra (`documentExpiryRule`), usada pela API e pela web.
- Identidade e Procuração continuam no grupo interno PESSOAIS (dono e permissão); em Documentos aparecem em Empresa.
- A API grava os 33 tipos em cada conta quando a lista é lida. Tipo da conta com o mesmo nome de um padrão só é renomeado.
- Sem conversão de dados antigos: o usuário avisou (23 e 28/12/2026) que as contas de produção são só de teste.

## Migration (só o arquivo; não executar sem confirmação)

1. Deploy da API e publicação do coletor novo no PC.
2. `0043` (destrutiva, depois do passo 1): `valido_ate` aceita nulo e `documento.descricao` é apagada.

O banco de produção também guarda os editais coletados e o progresso da coleta: limpar as contas de teste não pode
apagar essas tabelas.

`0041` está reservado por outro plano.

## Segurança, dados e multi-tenant

Toda consulta usa `conta_id`. Nenhuma regra de permissão muda.

## Validações e testes

Typecheck, build da API, testes da API e da web, build da web. Todas as migrations do zero e os testes de banco num
Postgres descartável. Teste visual com respostas simuladas e com a API real sobre o banco descartável.

## Riscos

- As descrições já digitadas se perdem na 0043.
- As sugestões de palavras-chave deixam de usar a descrição dos atestados; sobram os CNAEs.
- Balanço sem vencimento: qualquer exercício cumpre o obrigatório.
- Contrato anexado antes desta mudança segue com o vencimento automático antigo até ser salvo de novo.

## Critérios de aceite

- Conta nova vê os 33 tipos nos grupos certos, na ordem da lista.
- Contrato social é salvo sem vencimento e cumpre o obrigatório.
- O formulário não tem Descrição; a grade mostra e busca pelo nome do arquivo.

## Instruções para /implementar

Só código local. Sem migrations, commit, push ou deploy.
