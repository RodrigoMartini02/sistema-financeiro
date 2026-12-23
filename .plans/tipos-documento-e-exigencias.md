# Tipos de documento por conta e exigências em Documentos

## Origem

- Conversa com Rodrigo em 18/12/2026. A lista fixa de tipos (`DOCUMENT_TYPES` em `apps/tenders/api/src/domains.ts`) não acompanha o que cada edital pede. Os tipos passam a ser cadastrados por conta.
- Aprovado em 18/12/2026 ("sim, pode implementar"): implementar localmente o código, a migração e o script de limpeza. **Sem** executar migração, limpeza, commit ou push.
- Sistema em desenvolvimento, sem dados reais a preservar. Dados de teste podem ser limpos, mas só com confirmação explícita no momento de executar e depois de confirmar que o banco não é produção.

## Decisões

| Tema | Decisão |
|---|---|
| Páginas de Documentos | 3 abas: Proposta de preço, Documentos de habilitação, Declarações |
| Orçamento | Tipo próprio (página `orcamento`), usado só em Comercial → Orçamentos; não aparece em Documentos |
| Tipos | Cadastrados por conta. Nenhuma lista fixa. Cada conta começa com 1 exemplo por página: Proposta comercial, Certidão Negativa de Débitos Federais, Declaração de ME/EPP e Orçamento |
| Criação de tipo | Configurações → Tipos de documento (completo) e Anexar documento (criação rápida). Modelos e exigências só vinculam |
| Modelos | Vínculo obrigatório a um tipo. O documento gerado herda o tipo, inclusive no PDF registrado no acervo |
| Exigências do edital | Painel em Documentos ao escolher um edital "Vou participar". A IA casa com os tipos da conta e aponta "Tipo a criar" e "Documento pendente". Só vincula o que já existe |
| Removidos | Tela Preparar licitação, pacote ZIP, revisões do pacote, progresso no Acompanhamento, Ficha cadastral do fornecedor, sugestão de sócios pelo contrato social |

## Atributos do tipo

`nome` (único na conta), `pagina` (`proposta` | `habilitacao` | `declaracoes` | `orcamento`), `titular` (`EMPRESA` | `PESSOA`), `exige_validade`, `validade_padrao_dias`, `substitui_anterior`, `por_exercicio`, `vincula_contrato`, `link_emissor`, `arquivado_em`.

Regras que antes dependiam de IDs fixos passam a ler esses atributos. Assinatura só para tipos da página Declarações, validada no serviço.

## Banco

- Migração `0031`: tabela `licitacoes.tipo_documento`, exemplos para cada conta, FK composta `documento (conta_id, tipo)` → `tipo_documento (conta_id, codigo)` e remoção da constraint de assinatura por prefixo (ver desvios no registro).
- Script de limpeza dos dados de teste separado. Nada é executado sem confirmação.

## Checklist

- [x] TD-01 Tabela, migração e CRUD de tipos por conta, com exemplos
- [x] TD-02 Acervo, editor, alertas e modelos usando os tipos da conta
- [x] TD-03 Orçamento filtrando modelos de tipos `orcamento`
- [x] TD-04 Painel de exigências em Documentos, IA apontando o que falta
- [x] TD-05 Remoções (preparação, ZIP, revisões, progresso, Ficha, sócios)
- [x] TD-06 Script de limpeza, testes e validações

## Registro da implementação

Implementado localmente em 18–19/12/2026. **Não executado:** migração 0031, script de limpeza, testes de banco (`*.db.test.ts`), commit, push e deploy.

### Desvios do plano

- `documento.tipo` continua sendo o código (texto) e ganhou a FK composta `(conta_id, tipo)` → `tipo_documento (conta_id, codigo)`, em vez de uma coluna `tipo_id`. Tipos novos recebem código gerado (`T` + 12 hex); os quatro exemplos têm códigos fixos. Evita reescrever todas as consultas e a API.
- As tabelas `preparacao` e `preparacao_documento` ficaram: guardam o estado do painel de exigências em Documentos. O pacote ZIP não tinha tabela (era gerado na hora); saiu o serviço `preparationZip.ts` e as rotas de pacote/resumo.
- A migração cria tipos da conta para códigos antigos ainda gravados em `documento` (nome = código), para a FK não falhar se a limpeza não rodar antes. A limpeza apaga esses tipos.
- Sócios: saiu a leitura automática do contrato social do cofre; ficaram a consulta à Receita e a leitura de um arquivo escolhido na hora ("Ler contrato social").
- Configurações → Tipos de documento usa a permissão `viewCompany` para ver; criar/editar/arquivar segue a permissão da API.
- No Acompanhamento, o progresso da preparação virou o link "Documentos do edital".
- `ProposalDraftsTab`: o ramo não inline (com conferência de documentos e "Voltar ao checklist") ficou sem uso, porque só a tela Preparar licitação o abria. Mantido; remover num próximo ajuste.

### Script de limpeza

`apps/tenders/api/scripts/limpar-documentos-teste.ts` (`npm --prefix apps/tenders/api run documentos:limpar-teste -- --banco local`). Sem `--executar` só lê e mostra as contagens por conta. Com `--executar`, apaga numa transação (preparações, vínculos de propostas com o acervo, modelos e documentos do editor com todas as revisões, arquivos do acervo, tipos criados de códigos antigos e exigências de propostas com tipos que saíram) e, depois do COMMIT, remove os objetos do R2. Produção exige `--confirmo`. Exige a 0031 aplicada. Pessoas, exercícios, propostas, análises de IA, orçamentos, papéis timbrados e configurações do editor ficam. Imagens do editor (`editor/<conta>/images/`) ficam no R2, pois são compartilhadas com os papéis timbrados.

Ordem sugerida, cada passo com confirmação: conferir o banco → aplicar a 0031 → limpeza só leitura → limpeza com `--executar` → deploy.

### Validações (19/12/2026)

- `npm run typecheck` (raiz): ok.
- `npm test` (raiz): ok — 31 + 321 + 308 + 55 + 6 testes, 0 falhas.
- `npm run build`, `npm run build:main`, `npm run build:tenders`: ok. `npm run test:build`: 3/3 (cada teste lê o build correspondente).
- API: `npm --prefix apps/tenders/api run build` ok; `npm --prefix apps/tenders/api test` 882 testes, 880 ok, 1 ignorado, 1 falha **pré-existente** de rede (`municipalRecordIngest`: download municipal, 503 em vez de 404), igual à linha de base.
- `git diff --check`: ok.
- Não validado: uso no navegador.

### Validação em Postgres descartável (19/12/2026)

Postgres 16 temporário no container, sem tocar em banco do usuário. A baseline `0001` foi aplicada sem a linha `SET transaction_timeout = 0` (parâmetro do Postgres 17, cabeçalho do `pg_dump`); o arquivo do repositório não mudou.

- 0001 a 0030 aplicadas; dados de teste no estado anterior (3 contas, uma sem o módulo; códigos antigos; declaração assinada; procuração; atestado com contrato; modelos com revisões; documento emitido; papel timbrado; preparação; proposta com exigências). A 0031 aplicou sem erro: exemplos nas contas habilitadas, códigos antigos viraram tipos (página e titular corretos), FK criada, constraint de assinatura removida, grants de SELECT/INSERT/UPDATE.
- Limpeza só leitura e depois `--executar --manter-arquivos`: contagens corretas; ficaram só os exemplos, o papel timbrado, a pessoa e a proposta (exigências filtradas); avisos e vínculos de atestado saíram por cascata. Segunda execução: "Nada a limpar".
- Ajuste no script: a exceção dos quatro exemplos saiu (eles nunca têm nome igual ao código); com ela, uma conta sem o módulo mantinha o tipo antigo `CERTIDAO_FEDERAL`.
- `--executar` precisa do usuário dono do esquema: o usuário do app só tem as permissões mínimas por tabela (sem DELETE em `preparacao` e `tipo_documento`).
- Testes de banco (`*.db.test.ts`) num banco novo com 0001–0031: 389 testes, 385 ok, 4 ignorados (papel do coletor ausente; coluna removida pela 0088), 0 falhas, depois de corrigir 3 expectativas antigas (tipo "Outro" com descrição obrigatória e o nome do tipo no aviso).
- O banco local do PC (COMERCIAL) está só até a 0011 e o usuário do `.env.dev` não cria tabelas; as migrações sempre foram aplicadas direto em produção. Nada foi gravado nele. A cópia `Projetos\fingerence` ficou na branch `claude/friendly-mccarthy-0463l5` (commit 3e5a2a3b), com a alteração local em `.plans/tasks/comercial-orcamentos.md` intacta.
