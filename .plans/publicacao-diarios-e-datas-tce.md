# Plano de Implementação: publicação dos diários mais rápida e datas dos TCEs corrigidas

## Origem

- Contexto: revisão do R2 em 20/12/2026. O R2 está íntegro, com 28.241 originais. Só 337 deles foram abertos pela publicação e só 1 foi concluído. A tabela `edital_fonte` tem datas impossíveis vindas dos TCEs.
- Data do planejamento: 2026-12-20
- Classificação: `backend-only`. Não há migration; o reparo de datas escreve no banco só com confirmação separada.

## Diagnóstico

1. A publicação pede a trava `collection` até para ligar o diário a um edital que já existe. O PNCP segura essa trava por horas, e por isso todas as UFs foram adiadas.
2. A vazão é de 20 diários por UF por dia, e não há tarefa para o acervo antigo.
3. Uma edição com atos sem correspondência volta a cada 24 h, para sempre.
4. O plano só é gerado no início da rodada. Uma rodada longa deixa o dia seguinte sem PNCP e sem publicações.
5. A função `civilDay` aceita qualquer data válida no calendário. Hoje há 92 referências com data impossível (3023, 2260, 0002...), que chegaram a 85 editais.

## Parte A — publicação dos diários

1. Separar a localização do edital, feita sem a trava `collection`, da criação de edital municipal, que continua sob a trava. Com a trava ocupada, só os atos que precisam de criação ficam pendentes.
2. Os contratos continuam sob a trava de contratos, sem bloquear os vínculos de edital da mesma edição.
3. A publicação sai com 75 só quando nada avançou por causa de trava ou de recursos.
4. Tarefa de acervo por UF, criada uma única vez, com prioridade abaixo da diária e 60 diários por vez. Com `--drain`, ela sai com 75 enquanto restar trabalho na UF.
5. Revisão espaçada das edições incompletas: 1, 2, 4… dias, até 30.
6. O executor replaneja quando a data de Brasília muda.

## Parte B — datas dos TCEs

1. Filtro de plausibilidade na leitura das fontes municipais:
   - publicação entre 1990 e hoje + 7 dias;
   - datas alternativas entre 1990 e hoje + 1 ano;
   - fora disso, a data fica vazia.
2. Script de reparo: só lista por padrão, e `--apply` zera as datas fora do intervalo. **Executar em produção só com confirmação separada.**

## Fora do escopo

- O limite de memória da publicação.
- As edições que não produziram atos, que são um problema de extração por fonte.
- O ritmo das fontes municipais.

## Critérios de aceite

- Os vínculos de edital avançam com o PNCP rodando.
- O acervo de cada UF é processado continuamente até zerar.
- Rodadas longas replanejam o dia.
- Datas impossíveis não entram mais no banco.
- Typecheck, testes e build passam, e a versão é publicada.
