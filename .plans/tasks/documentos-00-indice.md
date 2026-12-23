# Documentos de Licitações: índice das tasks

Conversa com Rodrigo em 22 e 23/12/2026, depois do deploy `aaf10bc0` (tipos de documento por conta). A demanda foi dividida em seis tasks por dependência. Cada uma passa por `/planejar` → aprovação → `/implementar` → `/finalizar` → commit. Push só com confirmação.

## Ordem

| Task | Arquivo | Depende de |
|---|---|---|
| A. Remoções | [documentos-A-remocoes.md](documentos-A-remocoes.md) | nada |
| B. Base de tipos e validade | [documentos-B-tipos-e-validade.md](documentos-B-tipos-e-validade.md) | A (recomendado) |
| C. Grade da Habilitação | [documentos-C-grade-habilitacao.md](documentos-C-grade-habilitacao.md) | B |
| D. Leitura automática das datas | [documentos-D-leitura-automatica.md](documentos-D-leitura-automatica.md) | B |
| E. Pessoas e papéis | [documentos-E-pessoas-e-papeis.md](documentos-E-pessoas-e-papeis.md) | nada (antes da F) |
| F. Documentos no cadastro e bloqueio | [documentos-F-cadastro-e-bloqueio.md](documentos-F-cadastro-e-bloqueio.md) | B, C, E |

C e D podem andar juntas.

## Diretrizes do Rodrigo, válidas para todas

- **Sem regras por tipo de documento.** Nenhum tratamento especial para certidão ou qualquer outro tipo. Documento é um arquivo com emissão e vencimento.
- **Classificação só organiza.** Grupo (Empresa, Certidões, Contábeis, Pessoais) serve para filtrar e conferir vencimentos, não muda comportamento.
- **Simplificar.** Remover o que não for usado, sem manter "gambiarras" de compatibilidade.
- **Cada usuário logado responde pelos próprios dados.**

## Estado do ambiente em 23/12/2026

- Produção limpa: sem os usuários e dados antigos. Ficaram editais, fontes, coleta, órgãos federais, cache e `schema_migrations` (0001–0033). Conta nova: Aether (id 4, CNPJ 66849164000104), titular e admin Rodrigo Vanderlei Martini (usuário 5), módulo em cortesia.
- Banco local recriado do zero até a 0033, com permissões do `fingerence_tenders_local`.
- Arquivos antigos no R2 (`documentos/3/`, `editor/3/`, `commercial/3/`, `empresas/3/`, `usuarios/3/`, `usuarios/4/`): apagar pelo painel da Cloudflare (pendente com Rodrigo).
- Sem dados legados: migrations podem apagar e criar colunas sem converter dados.

## Fora desta demanda

Permissões de IA e chave da conta, contagem do teste de 15 dias durante o bloqueio, Termos e Privacidade do site (outro site será feito), código sem uso do `ProposalDraftsTab`, erro de tipos em `apps/tenders/api/src/collector/logger.ts:71`.
