# Organização local do FinGerence

Finanças fica em `apps/finance` e Licitações em `apps/tenders`. Cada módulo mantém `web/`, `api/`, banco e credenciais próprios. O coletor pertence à API de Licitações.

Cada API carrega seu próprio `api/.env.dev`. Os comandos de desenvolvimento e migrations locais usam o arquivo do módulo. O exemplo de Licitações indica os campos para preencher com sua configuração local.

O repositório atualizado fica em `Music/Projetos/fingerence`. A pasta anterior continua em `Music/fingerence`.
