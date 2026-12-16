# Documentos de Licitações

## Origem e escopo aprovado
Proposta aprovada em conversa. Fullstack e banco. Evoluir Minutas para módulo com documentos, oito modelos, timbrados e variáveis. Adaptar o editor do Portal, sem rotinas municipais ou assinatura eletrônica.

## Contexto e impacto
Aplicativo em apps/tenders/web, rotas em apps/tenders/api, componentes de packages/ui. Entrada no menu de Licitações e atalho na empresa. Isolar o carregamento do editor e das ferramentas de Word e PDF. Preservar Documentação, propostas e Cofre.

## Estratégia e segurança
Tiptap com dados estruturados, timbre por empresa em A4, resolver campos com pessoas, edital e proposta autorizados. Armazenar imagens e PDF no R2. Migração aditiva com histórico, concorrência por revisão e escopo de conta derivado do acesso autenticado. Mesmo isolamento da aplicação sem RLS existente. Validar conteúdo e impedir marcadores sem valor na emissão.

## Aceite e testes
Conferir edição, prévia, Word, campos, arquivo final, histórico e timbre em desktop e celular com dados fictícios. Testar formatos, permissões, build, tipos e regressões. Risco de divergência entre folha e PDF, usar o PDF final na prévia. Não aplicar migração nem publicar nesta etapa.
