# Plano — Clientes e editais no Fin-Gerence

## Origem
.plans/tasks/clientes-editais-e-variaveis.md. Fullstack e banco. Aprovado em conversa em 17/12/2026.

## Resumo
Centralizar destinatários privados e usar o edital para preencher documentos.

## Escopo
### Dentro do escopo
Clientes, contatos, setores, entidade principal, vínculo de editais, histórico, seleção e variáveis. Permitir documento sem edital.
### Fora do escopo
Catálogo comercial, orçamentos, paginação, publicação e execução de migrações.

## Leitura de contexto
O catálogo público e o acompanhamento por conta já existem. Aproveitar consulta de CNPJ e editor em andamento.

## Impacto por área
### Frontend
Menu, ficha, atalhos no edital e seletores no editor.
### Backend
API autorizada, consulta cadastral e resolução das variáveis.
### Banco de dados
Migração nova para fichas privadas e vínculos por conta, sem alterar catálogo.
### Infra e deploy
Nenhum envio. Confirmar ambiente e autorização antes de aplicar migração.

## Arquivos provavelmente afetados
Arquivos listados na task, além de apps/tenders/web/src/utils/navigation.ts, apps/tenders/api/src/routes/index.ts e apps/tenders/api/src/services/documentFields.ts.

## Estratégia de implementação
Criar ficha e validações, associar editais por CNPJ ou escolha explícita, ligar o editor ao cliente, preservar simulações e documentos existentes.

## Segurança, dados e multi-tenant
Autenticar no produto, validar vínculo e filtrar por conta no servidor. Chaves compostas para vínculos. Avaliar RLS junto à estratégia geral de sessões do produto.

## Validações necessárias
Checar tipos, testes e build sem conectar banco externo.

## Testes recomendados
Duplicidade, seleção, troca de cliente, variáveis, documentos sem edital, isolamento entre contas.

## Riscos e pontos de atenção
Mudanças simultâneas na edição. Não sobrescrever arquivos nem migrar documentos antigos.

## Perguntas em aberto
Ambiente para aplicação futura da migração.

## Critérios de aceite
Aplicar os critérios da task e preservar compatibilidade de prévias e emissões.

## Instruções para /implementar
Executar localmente sem migração, commit, publicação, alteração de segredos ou dados reais.