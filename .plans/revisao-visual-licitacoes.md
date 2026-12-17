# Plano integrado de revisão visual de Licitações

## Origem e classificação

[Task e checklist](tasks/revisao-visual-licitacoes.md). Revisão frontend-only aprovada em 17/12/2026 para implementação local e testes.

## Resumo e escopo

Corrigir as divergências visuais e de uso das telas autenticadas de Licitações. Incluir Comercial, Configurações, detalhes, estados de acesso, barras, editor e diálogos. Preservar o visual dos demais produtos e do conteúdo dos documentos. Não alterar o site de marketing, Finanças, regras de negócio, APIs ou dados.

## Leitura de contexto

AGENT.md, CLAUDE.md, TendersApp, utils/settings, utils/navigation, padrões em packages/ui/src e public/icons. Referência do experimento em DocumentIconButton e no histórico 91ded3c8, b3e271c9 e 6b6d5eff. Usar o estado mais recente do componente. Os planos anteriores de controles e grades recomendam ações compactas com nome, dica e traço fino, mantendo texto para salvar e cancelar.

## Impacto por área e arquivos prováveis

- Frontend em `apps/tenders/web/src`. Revisar `controls.css`, `layout`, `screens`, `components/DocumentIconButton.tsx`, `components/Tabs.tsx`, `components/ListView.tsx`, `components/ListPagination.tsx`, `components/commercial/Kit.tsx`, `components/documents/documents.css` e controles usados pelos formulários e diálogos.
- Usar os padrões de `packages/ui/src/components/button.tsx` e `dialog.tsx`. Conter os ajustes no produto, inclusive em portais.
- Backend, banco de dados, infraestrutura e deploy ficam inalterados.

## Estratégia de implementação

1. Mapear a navegação e medir a versão atual. Criar matriz por rota, perfil, viewport e tema. Diferenciar rolagem interna necessária de corte da página.
2. Padronizar estilo e estados nas bases de ações e campos. Ícone de referência de 22 px com traço 1,5 para ações de arquivo, proporções adequadas para conteúdo em linha, cantos arredondados, bordas finas e áreas de toque preservadas. Manter ação principal explícita e botões secundários discretos.
3. Corrigir telas e variações concretas, incluindo ações comerciais, bibliotecas, barras do editor e modais. Preservar conteúdo, prévia A4, seleção, atalhos, permissões e navegação por linhas.
4. Reexecutar a matriz e os fluxos locais com dados fictícios. Conferir testes e builds e entregar relatório com caminho das evidências, limitações e checklist por tela.

## Segurança, dados e isolamento

Usar perfil descartável e simulações da API. Bloquear tráfego externo. Nenhum segredo, dado cadastral real, escrita no banco, alteração de ambiente, migração, push ou deploy. Preservar mudanças paralelas.

## Validações necessárias e testes recomendados

Chromium isolado em 1440 × 940 e 390 × 844, dois temas, textos extensos, estados vazios, carregamento, erro e ações desabilitadas. Exercitar mouse, toque, foco, Enter, Espaço, Escape, seleção, ações secundárias e retorno. Verificar o fluxo de orçamento e controles de documentos. Rodar os comandos disponíveis de tipos, testes, builds e revisão do diff.

## Riscos e questões em aberto

CSS compartilhado pode afetar outros produtos, portais podem perder estilos e barras densas podem cortar ações no celular. Verificar os casos no navegador. Não há decisão funcional pendente. Serviços externos serão simulados.

## Aceite e instruções de implementação

Executar as quatro etapas aprovadas sem pausa entre elas. Usar o checklist, registrar evidência e declarar testes limitados. Entregar alterações locais revisáveis, sem publicação.
