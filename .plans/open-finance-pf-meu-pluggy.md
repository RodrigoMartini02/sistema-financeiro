# Open Finance PF com Meu Pluggy

## Origem

Plano aprovado na conversa com o comando `/implementar`. Classificação fullstack, banco de dados e configuração de ambiente.

## Resumo e escopo

Importar extrato de conta corrente PF em reais para a carteira Pessoal do titular. Começar com uma conta real e permitir outras conexões do mesmo titular pela mesma API. Inclui vínculo, importação inicial com data de corte, sincronização, conciliação, revisão e regras aprovadas por descrição. O piloto cobre leitura de extrato. Cartões, baixa automática de fatura, iniciação de pagamentos, contas PJ e oferta a clientes ficam para etapas posteriores.

## Impacto por área

- Em Movimentações, incluir Extrato bancário com conexão, última sincronização, validade da autorização e revisão de pendências.
- No Express, validar a conexão MeuPluggy, ler a API v2 pelo backend e receber notificações assinadas. Persistir eventos e retomar o processamento após falha ou reinício.
- No PostgreSQL com Drizzle, guardar conexões, movimentações, vínculos com lançamentos, regras de classificação e eventos pendentes. Aplicar a migration em ambiente confirmado separadamente.
- No Render, configurar as credenciais da aplicação Pluggy, o identificador do titular do piloto e o segredo de assinatura. Registrar a URL HTTPS de webhook no painel do provedor.

## Estratégia

1. O titular autoriza o banco no Meu Pluggy e vincula a conexão no painel da Pluggy. No FinGerence, informa o identificador da conexão, seleciona a conta e define a data inicial.
2. A importação pagina as movimentações da conta e grava a origem. Notificações tratam mudanças, novas transações e remoções. Uma leitura manual pode recuperar o extrato já coletado pela Pluggy. A origem é atualizada pelo Meu Pluggy a cada 24 horas.
3. Conciliar por conta, valor, data e descrição. Usar baixa automática apenas com correspondência inequívoca e preservar lançamentos já pagos ou recebidos ao vinculá-los. Transferência própria confirmada fica fora dos totais. Estorno, possível pagamento de fatura e correspondências ambíguas ficam para revisão.
4. Permitir conciliar com lançamento candidato, classificar como transferência, marcar como revisado ou criar receita/despesa. A regra aprovada pelo titular vale para a mesma descrição e natureza na mesma conta bancária e pode ser removida.
5. Confirmar com extrato real antes de ativar as baixas automáticas. Banco e data inicial serão escolhidos no piloto.

## Segurança e dados

Restringir o piloto ao titular configurado e conferir o proprietário da carteira Pessoal no backend. Validar assinatura da notificação antes do JSON, vincular eventos a uma conexão cadastrada e usar a própria API para ler os dados. Gravar apenas os dados necessários à conciliação. Armazenar segredos no backend e preservar lançamentos conciliados quando o provedor corrigir ou remover uma transação, sinalizando a revisão.

## Critérios de aceite

- Comparar valores e datas com o extrato e testar paginação.
- Repetir a importação e uma notificação e verificar a unicidade. Reconectar com IDs novos e verificar o vínculo ou a revisão de possíveis duplicatas.
- Conciliar uma despesa em aberto uma única vez. Verificar fluxo correspondente para receita e preservação dos totais em transferências, faturas e ambiguidades.
- Testar consentimento expirado, assinatura inválida, repetição de evento e isolamento entre usuários.
- Rodar os comandos de teste e build do frontend e do backend. A verificação com conta real depende das credenciais e da autorização do titular.

## Arquivos de referência

`apps/finance/web/src/screens/finance/MovimentacoesScreen.tsx`, `apps/finance/web/src/services/financeService.ts`, `apps/finance/api/src/server.ts`, `apps/finance/api/src/services/expenseService.ts`, `apps/finance/api/src/services/incomeService.ts` e `apps/finance/api/src/db/schema/accounts.ts`.

## Instruções para implementação

Seguir os fluxos vigentes de receitas e despesas. A ativação, a aplicação da migration e a publicação no Render são etapas separadas da implementação local.

### Ativação do piloto

1. Confirmar o ambiente e aplicar a migration `0097_open_finance_pf.sql` com o mecanismo de migrations do projeto.
2. Configurar `PLUGGY_OWNER_USER_ID` com o ID do titular no FinGerence. Usar o Client ID e o Client Secret da aplicação Pluggy em `PLUGGY_CLIENT_ID` e `PLUGGY_CLIENT_SECRET`. Gerar a chave de assinatura no painel da Pluggy e configurar `PLUGGY_WEBHOOK_SECRET` no backend.
3. Usar a URL HTTPS do backend com o caminho `/api/pluggy/webhook`. No painel da Pluggy, selecionar eventos de criação, atualização e exclusão de transações e de atualização, falha e exclusão do item.
4. Vincular o Item ID e escolher a conta em **Movimentações → Extrato bancário**. Comparar o extrato inicial com o banco antes de ligar a conciliação automática para aquela conexão.

O botão **Ler extrato novamente** lê os dados já disponíveis na Pluggy. O intervalo de coleta junto ao banco é do Meu Pluggy.
