# Plano de sugestões da empresa em Editais

## Origem

O usuário pediu para reunir os filtros de Oportunidades na pesquisa de Editais e retirar a tela de Configurações. Plano aprovado no chat por meio de /implementar. Classificação frontend e documentação.

## Resumo

Reunir sugestões, palavras salvas e pesquisa na tela de Editais. Preservar o uso de CNAEs e atestados e retirar a prévia de resultados duplicada.

## Escopo

### Dentro do escopo

- Exibir Minhas palavras e uma seção recolhida de sugestões. Selecionar e retirar termos sem buscar ou gravar automaticamente.
- Reaproveitar a pesquisa, salvar etiquetas e permitir salvar a busca com os critérios compatíveis e escolha de avisos.
- Remover a entrada e a tela Oportunidades, redirecionar links antigos e atualizar documentação e testes.

### Fora do escopo

Contratos, coleta, algoritmo de classificação, API, banco, configurações de infraestrutura e demais produtos.

## Leitura de Contexto

AGENT.md, CLAUDE.md, apps/tenders/PREPARACAO.md, fluxo de busca, formulário compartilhado com Contratos, permissões e navegação de Configurações. Oportunidades hoje seleciona quatro sugestões e solicita uma prévia independente.

## Impacto por Área

### Frontend

Integrar apenas em Editais. Usar os componentes existentes da interface comum e a consulta de dados da conta sob demanda.

### Backend

Manter as APIs de empresa, documentos, interesses e buscas salvas.

### Banco de Dados

Nenhuma alteração de estrutura ou migração. Preservar buscas e preferências existentes.

### Infra/Deploy

Sem alterações. Publicação depende de autorização explícita na finalização.

## Arquivos Provavelmente Afetados

Em apps/tenders/web/src, revisar screens/SearchScreen.tsx, components/TenderSearchForm.tsx, components/SavedSearchFormDialog.tsx, components/settings/CompanyTools.tsx, components/settings/CompanyWorkspace.tsx, utils/companyReadiness.ts, utils/settings.ts, utils/savedSearchForm.ts e os testes correspondentes. Atualizar apps/tenders/PREPARACAO.md.

## Estratégia de Implementação

1. Manter a área recolhida e carregar dados apenas ao expandir. Reutilizar o cache da sessão. Mostrar até 16 sugestões, sem seleção automática.
2. Compartilhar o rascunho de palavras, respeitar o limite de 30, evitar duplicatas e conservar os filtros. Buscar aplica as escolhas.
3. Reutilizar o formulário de buscas salvas, apresentar os campos compatíveis e permitir escolher notificações.
4. Remover a página e a listagem antiga. Encaminhar endereços legados para /buscar sem perder parâmetros compatíveis.

## Segurança, Dados e Multi-Tenant

Respeitar manageCompany. Isolar os dados entre contas e usuários e impedir que falhas nas sugestões bloqueiem a pesquisa.

## Validações Necessárias

Executar os scripts disponíveis de TypeScript, testes e build de Licitações. Verificar rotas e responsividade.

## Testes Recomendados

Termos manuais, sugestões, acentos, exclusões, limites, filtros, notificações, falha de carregamento, permissões, troca de conta, navegação antiga e ausência do recurso em Contratos.

## Riscos e Pontos de Atenção

Evitar pedidos duplicados de prévia, vazamento de dados do acervo, substituição de filtros durante uma busca salva e alteração involuntária de alertas.

## Perguntas em Aberto

Nenhuma pendência para implementar o plano aprovado.

## Critérios de Aceite

- Editais é o único destino de sugestões e pesquisa de oportunidades. A rota antiga continua utilizável por redirecionamento.
- Seleções são reversíveis, sem alterar pesquisa ou preferências antes da ação adequada.
- Pesquisa e salvamento funcionam em telas grandes e pequenas, inclusive sem sugestões disponíveis.

## Instruções Para /implementar

Manter a alteração local e restrita ao plano. Não acessar o banco, publicar ou criar commit na implementação.
