# Plano de implementação do Rastreador de Licitações

## Origem

- Especificação: “Escopo — Reorganização de telas do Rastreador de Licitações”, anexo `Texto colado.txt` de 6 de dezembro de 2026.
- Planejamento e aprovação: 6 de dezembro de 2026.
- Classificação: frontend + backend + banco de dados, com impacto operacional na API e no coletor.

## Resumo

Corrigir primeiro a varredura travada, a lentidão no Início e na página do CNPJ e as notificações duplicadas. Padronizar em seguida a navegação, os filtros, as listas e os detalhes. Entregar cada fase de forma independente, com atenção aos dados existentes e aos links compartilhados.

## Decisões aplicadas

1. A marca é **Fin-Gerence** no cabeçalho e no título da aba, alinhada ao domínio `fin-gerence.com.br`.
2. Favoritos de contratos aparecem no filtro **Monitorados** de Contratos.
3. O recorte inicial de Contratos e as sugestões de concorrentes usam os termos das buscas de contratos salvas pela própria pessoa na conta ativa.
4. A coleta mantém o agendamento **diário**. Medir o ganho do paralelismo antes de escolher outro intervalo.

## Escopo

### Dentro do escopo

- Estabilidade da coleta e da API, desempenho do Início e do CNPJ, deduplicação de notificações e ajustes de layout.
- Navegação, cabeçalho, componentes de interface e fluxos de Início, Editais, Contratos, Concorrentes, Pipeline, Notificações e Configurações.
- Paralelismo limitado no incremental, sugestões de concorrentes e contraste do modo escuro.

### Fora do escopo

- Perfil completo de preparação da empresa, Cofre com validade, Declarações, Participações e consulta de Sanções. O grupo Licitação fica reservado para essa etapa.
- Mudança de frequência da coleta e migração de domínio. Uma eventual revisão do plano de hospedagem depende das medições da Fase 1.

## Leitura de contexto

- `AGENTS.md`, `AGENT.md` e `CLAUDE.md` na raiz.
- Especificação anexada e `apps/tenders/api/README.md`, que documenta o serviço web, o coletor no PC dedicado e o Cron suspenso.
- `.portal/plans/limites-coleta-pncp.md` e `.portal/plans/alimentacao-continua-licitacoes.md`, para os padrões de retomada, prazos por consulta e medição de cobertura.
- Rotas e serviços de dashboard, CNPJ, concorrentes, editais, acompanhamento, buscas salvas, notificações e coleta. Layout, telas, serviços e componentes equivalentes no frontend de Licitações.
- [Documentação do Render sobre o plano Free](https://render.com/docs/free) e [manuais oficiais do PNCP](https://www.gov.br/pncp/pt-br/pncp/manuais).

## Impacto por área

### Frontend

- Reaproveitar o drawer de `packages/ui`, os componentes existentes de abas, filtros, carregamento e lista e as query keys centralizadas de Licitações.
- Estender o contexto de esfera, a navegação e o modal de Configurações. Invalidar dados privados da conta anterior ao trocar de conta e incluir esfera e filtros nas chaves correspondentes.
- Manter as rotas antigas de favoritos, buscas, acompanhamento e configuração úteis por meio de redirecionamentos para as novas entradas ou seções, preservando filtros e destinos válidos. Manter links diretos de editais, contratos, CNPJs e retorno de cobrança.

### Backend

- Instrumentar dashboard, CNPJ e coletor. Reusar os serviços atuais de busca e detalhes e ampliar as rotas de notificações, acompanhamento e concorrentes.
- Aproveitar `GET /api/tenders/competitors/summary`, que já consulta os CNPJs em lote. Implementar agregações e sugestões no leitor do acervo conforme o recorte e paginar resultados quando necessário.
- Validar no servidor os filtros, ordenações, paginação, enumerações, parâmetros de CNPJ e identificadores. Preservar a observação ao mover um edital, inclusive quando a alteração de etapa for simultânea a uma edição de texto.
- Aplicar a permissão de superadmin no backend aos dados operacionais de Coleta e Contas habilitadas. Preservar o acesso a informações de cobertura usadas pelas buscas.

### Banco de dados

- Prever mudança aditiva em `licitacoes.coleta_execucao` para o último heartbeat, revisão da restrição de status do acompanhamento para **Participei** e persistência das preferências de notificações por conta, pessoa e tipo.
- Conferir o índice de notificações existente e ajustar a chave ou o índice conforme a causa comprovada da duplicata. Usar migrations próprias da API de Licitações para alterações de schema, com compatibilidade durante a atualização do coletor e da API.
- Usar Drizzle nas consultas novas ao PostgreSQL. Avaliar índices a partir dos planos de execução. Revisar a necessidade de RLS; o isolamento atual é feito pela aplicação.

### Infraestrutura e operação

- A configuração registrada no repositório usa Render Free para a API e mantém o coletor no PC dedicado. Medir separadamente partida a frio, disponibilidade do acervo R2 e execução das consultas antes de propor mudança no serviço.
- A rotina segue diária no PC dedicado. Preservar travas, retomada, reserva de tempo para persistência e publicação da revisão do acervo. Aumentar concorrência de leitura dentro dos limites estabelecidos pelo piloto.
- Documentar a configuração dos canais de e-mail e resumo diário, a janela de envio e a forma de observar falhas e reenvios. Usar um destino de teste para validar os envios.

## Arquivos provavelmente afetados

- `tenders.html` e `apps/tenders/web/src/TendersApp.tsx`.
- `apps/tenders/web/src/layout/`, `screens/`, `components/`, `hooks/`, `services/queryKeys.ts` e `utils/`.
- `apps/tenders/api/src/routes/`, `services/`, `collector/`, `contractStore/`, `domains.ts` e `db/schema.ts`.
- `apps/tenders/api/migrations/`, scripts do coletor e `apps/tenders/api/README.md`, conforme as mudanças operacionais.

## Estratégia de implementação

### Fase 1 — Estabilidade

1. Instrumentar duração, espera na fila e disponibilidade para medir as causas da latência. Registrar timeout e heartbeat de cada varredura. Uma verificação independente deve finalizar como **Falha** a execução que perdeu o sinal, com um alerta por incidente ao superadmin. Proteger as transições contra gravações tardias e compatibilizar a verificação com execuções legadas.
2. Aproveitar o dashboard existente e manter os agregados de mercado por esfera em cache de 5–10 minutos. Preservar o isolamento dos dados personalizados. No CNPJ, otimizar as consultas do resumo e carregar seções pesadas sob demanda. Medir a meta de resumo em menos de 3 segundos e registrar também o tempo após reinício.
3. Manter skeleton durante a primeira carga e durante novas tentativas de falhas transitórias, com intervalo crescente. Ao esgotar as tentativas, mostrar mensagem e botão manual. Na indisponibilidade do acervo, distinguir atualização de ausência de dados.
4. Eliminar a rolagem horizontal do Início a 1280 e 1440 px com itens de grid que podem encolher e gráficos de largura fluida. Rastrear a duplicata observada e deduplicar pelo número de controle do PNCP antes da gravação. Manter tipos de eventos e prazos legítimos do mesmo contrato.

### Fase 2 — Componentes e navegação

1. Padronizar `PageHeader`, `Tabs`, `FilterChips`, `FilterPanel`, `DetailDrawer`, `StatusBadge`, `ListView` e `TrackAction`. Usar título, subtítulo curto e ação principal nos cabeçalhos. Mostrar quatro filtros principais e manter os restantes em **Mais filtros**, com uma rolagem. Abas mudam o conjunto de dados, e chips exibem filtros rápidos com contagem.
2. No drawer, colocar ações no topo, navegação anterior/próximo e link **Abrir em página própria**. Preservar filtros e posição ao voltar do detalhe. Entrar pelo menu começa no topo. Tratar foco, teclado e ausência de item anterior ou seguinte. Salvar por tela a escolha de cards ou tabela compacta ordenável.
3. Centralizar rótulos e cores de status. Usar verde para vigente, âmbar para vencendo, vermelho para vencido e azul para prorrogado, com categorias neutras. Exibir texto de objetos em caixa alta em formato de frase, preservando valor armazenado. Adotar o estado vazio com ícone, texto e ação correspondente.
4. Exibir **Início, Editais, Contratos, Concorrentes e Pipeline** em Rastreador, com rótulos no hover e no foco e opção de fixar o menu aberto. Reservar o grupo Licitação e manter Configurações no rodapé.
5. Mover a esfera Municipal/Estadual/Federal para o header. Manter sua consistência com links filtrados e requisições de catálogo. Agrupar sugestões de busca em Editais, Contratos, Concorrentes, Órgãos e CNPJ enquanto a pessoa digita. Quando houver busca própria, encaminhar para o campo local. Limitar resultados de sugestão e tratar requisições superadas por uma digitação mais recente.
6. Completar o menu de perfil com nome, e-mail, Meus dados, Configurações, Trocar de conta e Sair. Organizar o modal em Empresa (Perfil e Usuários), Conta (Assinatura e Notificações) e Admin (Contas habilitadas e Coleta). Mostrar a situação na Receita em Perfil e linkar para ele nas demais telas, respeitando as permissões.

### Fase 3 — Telas

1. **Início.** Mostrar prazos do Pipeline nos próximos 7 dias, novos nas buscas, contratos de concorrentes a vencer em 90 dias, publicados ontem e editais abertos agora. Linkar os indicadores de mercado aos respectivos filtros. Trocar os 13 cards de modalidade por barras horizontais clicáveis de publicações dos últimos 30 dias. Manter **Publicações** com 30 dias e 12 meses e o **Funil de acompanhamento**.
2. **Editais.** Usar abas Abertos e Histórico, com Situação apenas em Histórico. Expor UF/Município, Modalidade, Valor e Encerramento no painel principal. Retirar filtros redundantes de abertos, prazo curto e favoritos/acompanhamento. Manter o acesso a prazo curto pelo aviso e unificar o acompanhamento em **No Pipeline**. Integrar **Minhas buscas**, **Salvar esta busca** e a contagem de novos. No vazio, oferecer **Procurar em Contratos** e **Abrir CNPJ** quando aplicável. Nos cards, usar `TrackAction` e link externo. No topo do drawer, expor a ação de Interesse/Favoritar no mesmo fluxo de acompanhamento, sem duas ações equivalentes. Mostrar quantidade de itens e item de maior valor antes das abas. **Acompanhamento** reúne observação e histórico.
3. **Contratos.** Usar abas Vigentes e Histórico, painel de filtros e visualização em cards ou tabela. Aplicar os termos das buscas salvas de contratos da pessoa no recorte inicial. Orientar a criação da primeira busca quando não houver termos. Excluir Empenho do recorte padrão e mantê-lo disponível no filtro de tipo. Usar chips de 30, 90, 180 e 365 dias e oferecer **Monitorados**. Incorporar **Minhas buscas**, com ação para salvar e contador de novos.
4. **Concorrentes.** Mostrar nome/apelido, CNPJ, Contratos, Vigentes, Novos 30d, Vencendo 90d, Valor vigente, Último publicado, sino e menu de ações. Ordenar por Vencendo 90d. Ampliar o resumo em lote que já existe. Permitir adicionar por nome ou CNPJ. Dar acesso pelo drawer à página própria com **Visão geral** (KPIs, contratos por UF e evolução mensal), **Contratos** (mesma lista filtrada pelo CNPJ) e **Órgãos clientes**. Manter os links de CNPJ válidos para órgãos e fornecedores, inclusive nos usos fora da lista de concorrentes.
5. **Pipeline.** Usar Kanban e tabela com Interesse, Analisar, Vou participar, Participei e Descartado. Mostrar prazo, órgão/UF e valor, com abertura no mesmo drawer de Editais. Os favoritos existentes aparecem como Interesse para quem os marcou quando o edital ainda não tem etapa compartilhada. A etapa compartilhada prevalece quando existe, com preservação de notas e histórico. Disponibilizar a mudança de etapa no quadro e refletir o estado atual nas ações de Editais.
6. **Notificações.** Agrupar novos contratos por concorrente, com ação **Ver** e órgão, UF e valor quando disponíveis. Usar ponto e negrito para não lidas, contador real até 99, abas Todas e Não lidas e filtros de Editais, Concorrentes, Prazos e Documentos. Priorizar prazos e documentos com o tratamento visual do seu status. Implementar preferências por tipo para sino, e-mail e resumo diário, com prevenção de reenvio ao repetir o processamento.

### Fase 4 — Coleta e refinamentos

1. Testar paralelismo limitado na coleta incremental diária. Respeitar limites, `Retry-After` e janelas pendentes. Comparar duração, completude, respostas `429` e consumo de recursos com a referência anterior. Manter o agendamento diário.
2. Sugerir concorrentes entre fornecedores recorrentes nos contratos que correspondem aos termos das buscas salvas da pessoa, dentro da esfera ativa.
3. Revisar o contraste no modo escuro, com relação mínima de 4,5:1 no link **Limpar**.

## Regras de negócio identificadas

- Buscas salvas, favoritos de contratos, favoritos de editais, concorrentes e preferências de notificações são pessoais dentro da conta. As etapas e o histórico do acompanhamento são compartilhados pela equipe da conta.
- Os prazos são calculados no fuso de Brasília. Chips e indicadores que abrem uma lista devem reproduzir o mesmo recorte que gerou a contagem.
- Agrupar notificações é uma decisão de apresentação. A deduplicação precisa distinguir conta, pessoa, tipo, identidade do registro e referência do evento quando ela representa uma atualização ou um prazo distinto.

## Regras multi-tenant e segurança

- Derivar conta e pessoa da sessão autenticada e do vínculo validado com Licitações. Aplicar `accountId` às leituras, agregações e escritas da conta e `userId` aos dados pessoais. Usar chaves de cache com esses recortes nos dados privados.
- Confirmar as permissões também nas rotas de Admin. Usar as fontes de catálogo públicas para resultados globais, mantendo dados da pessoa e da conta no contexto autorizado da requisição.
- Nenhum fluxo de relatório ou PDF exige alteração.

## Validações e testes necessários

- **Frontend:** verificar filtros, seleção da esfera, links filtrados e antigos, persistência Cards/Tabela, TrackAction, troca de conta, permissões do modal e estados de carregamento, erro e vazio.
- **Backend e banco de teste isolado:** simular perda de heartbeat e finalização tardia; verificar alerta único, reprocessamento, deduplicação e preservação de eventos legítimos. Cobrir privacidade de buscas e favoritos, transições do Pipeline, agregados por esfera, filtros de notificações e rejeição de acessos indevidos.
- **Ponta a ponta:** simular API lenta; navegar por teclado e por links compartilhados; confirmar retorno à posição anterior só a partir do detalhe; medir o CNPJ; conferir layout a 1280 e 1440 px e contraste no modo escuro. Validar as quatro fases de forma independente.

## Comandos de validação sugeridos

```powershell
npm run typecheck --workspace @fingerence/tenders-web
npm run test --workspace @fingerence/tenders-web
npm run build:tenders
npm --prefix apps/tenders/api run build
npm --prefix apps/tenders/api test
npm --prefix apps/tenders/api run test:collector-panel
```

O script `test:tenders-db` fica reservado a uma instância de teste isolada com o destino confirmado. A validação de frontend pode usar os checks de fronteira da raiz quando a mudança afetar `packages/ui` ou os vínculos entre workspaces.

## Riscos e pontos de atenção

- A partida a frio do Render e a disponibilidade inicial da cópia do acervo no R2 podem dominar a latência percebida. Medir ambas junto à consulta do CNPJ antes de decidir sobre hospedagem.
- Reaproveitar o índice existente depende da causa da duplicata. Comparar identificador PNCP, referência e caminho de gravação ao reproduzir o incidente.
- Paralelismo pode aumentar limitação da fonte ou uso de recursos. Confirmar que os checkpoints e a publicação só registram intervalos realmente completos.
- A convivência de API e coletor de versões diferentes exige cuidado no rollout do heartbeat. A migração das etapas do Pipeline precisa preservar os acompanhamentos e dados anteriores.

## Perguntas em aberto

As quatro decisões de escopo foram resolvidas. A capacidade de entrega dos canais de e-mail e resumo e a necessidade de rever a hospedagem serão verificadas durante as fases correspondentes.

## Critérios de aceite

- Varredura com timeout, heartbeat, falha detectável e alerta único ao superadmin. Avisos PNCP deduplicados antes da gravação.
- Primeira carga com skeleton e novas tentativas automáticas em falhas transitórias. Resumo do CNPJ abaixo de 3 segundos nas medições de referência, com medição após reinício registrada. Início sem rolagem horizontal a 1280 e 1440 px.
- Cinco itens no grupo Rastreador. Itens das listas abrem no drawer compartilhado. Filtros e ações aparecem uma vez por tela e cada status tem rótulo e cor consistentes em todo o Rastreador.
- Entregas funcionais das telas e preferências verificadas com dados existentes e com isolamento entre contas. Na coleta diária, medir o paralelismo e a completude. Contraste do link Limpar de pelo menos 4,5:1.

## Observações para a skill implementar

- Usar este plano como base e seguir as instruções da raiz. Implementar na ordem das quatro fases.
- A aprovação do plano autoriza salvar o documento. Mudanças de código seguem o fluxo de implementação do projeto. Migrations só podem ser executadas com confirmação explícita porque o ambiente pode apontar para produção. O arquivo `.env` permanece protegido pelas regras do projeto.
- Revisão, commit e publicação seguem o fluxo de finalização. Confirmar explicitamente antes de publicar via push, merge ou deploy.
