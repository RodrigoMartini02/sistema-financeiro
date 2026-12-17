# Plano de precificação do Comercial

## Origem

- Solicitação de Rodrigo para o FinGerence Licitações, após a simplificação de Clientes, Produtos e Orçamentos. Plano e salvaguardas aprovados para registro em 17/12/2026.
- Classificação **fullstack e banco de dados**. Escopo restrito ao módulo privado de Licitações.
- Referências em `.plans/tasks/comercial-orcamentos.md`, `.plans/comercial-orcamentos.md`, `.plans/clientes-por-municipio.md`, `.plans/catalogo-produtos.md` e `.plans/orcamentos-modelo-proposta.md`.
- Este plano atualiza as decisões de precificação de COM-003 e COM-004. A aprovação atual cobre o plano e o checklist. Implementação, operações de banco, commit e publicação ficam para autorizações posteriores.

## Resumo

O comercial seleciona o cliente e o modelo, com edital e produtos opcionais. Se escolher produtos, o sistema traz da ficha do cliente apenas os dados necessários para calcular os preços. O vendedor pode corrigir a quantidade atendida para aquela contratação. A soma dos preços sugeridos preenche o valor unitário da primeira linha. O vendedor continua livre para negociar, escrever o descritivo e preencher outras linhas.

O menu **Comercial** fica com **Clientes**, **Produtos** e **Orçamentos**. A manutenção dos preços passa para **Configurações → Regras de precificação**.

## Escopo

### Dentro do escopo

1. **Clientes.** Manter a ficha única e os dados de população. Acrescentar receita anual, frota de veículos e número de colaboradores. Todos opcionais.
2. **Regras de precificação.** Administrar faixas, fatores e preços base por produto dentro da regra. A mesma regra atende vários produtos. Cada produto pertence a no máximo uma regra ativa da conta.
3. **Orçamentos.** Vincular produtos à proposta, calcular a sugestão, permitir ajustes locais e manter o preenchimento manual completo. Retirar o requisito de tabela vigente e substituir a tela antiga após validar o novo fluxo.

### Fora do escopo

- Alterar o cadastro de Produtos. Nome, descrição e materiais permanecem como estão. Os anexos servem para consulta rápida na ficha do produto. Não sugerir, copiar, anexar ou enviar materiais nos novos orçamentos.
- Automatizar implantação, treinamento, horas técnicas e outros serviços adicionais. O vendedor pode incluí-los nas demais linhas da proposta.
- Criar campos dinâmicos em Clientes, novo simulador, preços de pacote ou avulsos, acréscimos por seleção parcial ou arredondamento comercial por múltiplos.
- Alterar os modelos, o editor, a grade de propostas de licitação, a emissão de PDF ou o conteúdo de documentos anteriores. A grade compartilhada deve continuar atendendo os dois fluxos.
- Converter tabelas antigas automaticamente, cadastrar produtos fictícios no catálogo da empresa, excluir dados, mudar permissões de produção ou atuar em Finanças e no site público.

## Leitura de contexto

- O catálogo simples já está no commit local `e57ef59d`. O seletor de preços anterior exige código e perfil de cobrança. Produtos novos podem ficar de fora. A consulta do catálogo atual já lista produtos pelo identificador interno da conta.
- A ficha e o histórico de Orçamentos estão no commit local `2c31f49a`. Há alterações locais posteriores nos seletores de unidade e quantidade. Preservá-las, assim como a edição paralela do checklist em `.plans/tasks/comercial-orcamentos.md`.
- A grade atual aceita texto livre, preço unitário, total digitado, desconto e quantidade. O formulário exige uma tabela ativa mesmo para preços digitados. A API consulta essa tabela na gravação e na emissão. A migração 0026 exige tabela e versão em cada revisão.
- As regras anteriores combinam população, pacotes, acréscimos e múltiplos de arredondamento. A nova precificação substitui esse comportamento nas operações novas. Os valores históricos continuam associados às referências originais.
- A tela de configurações já possui navegação por permissões. O pacote de interface já fornece campos, seletores, botões e confirmação. Os recursos públicos não precisam mudar.

## Impacto por área

### Frontend

#### Clientes

Usar os espaços da ficha atual, sem abas, seções recolhíveis ou telas extras. Manter ano e fonte da população. Aplicar a formatação brasileira de moeda e de contagens. Um campo em branco indica dado desconhecido. Zero informado é um valor válido.

| Campo fixo | Formato | Uso no orçamento |
|---|---|---|
| População | Inteiro não negativo | Habitantes atendidos |
| Receita anual | R$ com centavos, não negativa | Receita considerada no cálculo |
| Frota de veículos | Inteiro não negativo | Veículos atendidos |
| Número de colaboradores | Inteiro não negativo | Colaboradores atendidos |

Preservar dados digitados ao consultar CNPJ ou CEP. Abrir fichas antigas sem exigir complementação. Na clonagem, manter o comportamento existente para população e conferir a política dos demais dados antes de copiá-los entre órgãos.

#### Configurações

- Uma lista de regras com nome, critério e quantidade de produtos, ação **Nova regra**, linha inteira para abrir, foco de teclado e controles secundários independentes. Seguir o padrão de navegação e de **Salvar** do sistema.
- Na ficha, exibir nome e um dos quatro critérios fixos. Incluir uma grade **De | Até | Fator**, com ações para adicionar, alterar e remover faixas.
- Sugerir o próximo início após o limite anterior, somando uma unidade nas contagens ou R$ 0,01 na receita. Permitir última faixa sem máximo. Validar sobreposição, limites invertidos e fator positivo. Intervalos inclusivos. Uma lacuna não autoriza escolher a faixa vizinha.
- Na mesma ficha, escolher vários produtos ativos do catálogo e definir o preço base individual, em reais, junto ao nome. Permitir busca e seleção sem perder escolhas ao paginar. O cadastro de Produtos permanece intacto.
- Ao escolher produto vinculado a outra regra ativa, identificar a regra atual e confirmar antes de transferir. Cancelar preserva o vínculo. A troca deve ser atômica, inclusive se duas pessoas editarem ao mesmo tempo.
- Permitir corrigir vínculos e desativar uma regra preservando as referências já utilizadas. A versão técnica é administrada pelo sistema.

#### Orçamentos

1. Cabeçalho com **Cliente**, **Modelo**, **Edital (opcional)** e **Produtos (opcional)**. Preservar o filtro por editais em **Vou participar**. O multisseletor de produtos deve aceitar inclusão e remoção sem duplicação.
2. Mostrar apenas os critérios exigidos pelos produtos selecionados, uma vez por critério. Reutilizar o valor salvo no orçamento ao reabrir. Para uma nova escolha, buscar o valor na ficha do cliente. Permitir preencher o que faltar e editar sem gravar de volta em Clientes.
3. Exemplo de contratação parcial. Um cliente possui 500 colaboradores, mas o orçamento considera 30. A faixa é determinada por 30. A ficha continua com 500. A quantidade da linha pode permanecer em 12 meses.
4. Recalcular ao trocar cliente, produtos ou dados de cálculo. Não transportar alterações locais de um cliente para outro. Preservar o que ainda se aplica ao mesmo cliente. Descartar respostas atrasadas de cálculos anteriores.
5. Quando o cálculo estiver completo, preencher apenas o **valor unitário da primeira linha**. Manter descrição, unidade, quantidade, desconto e demais linhas. Os produtos ficam vinculados ao orçamento, sem criar uma linha por produto ou substituir o texto do modelo.
6. Se o preço foi digitado ou o total foi negociado, mostrar o valor atual e a nova sugestão antes de substituir. Recusar mantém a negociação. Aceitar passa a calcular a linha pelo unitário e mantém o desconto. A sugestão não deve ser reaplicada a cada renderização ou ao reabrir o documento.
7. Sem produtos, manter o fluxo manual. Se faltar um dado, preço, faixa ou regra, identificar a pendência perto do controle e permitir informar o preço manualmente. Nunca lançar a soma dos produtos restantes, converter ausência em zero ou apresentar uma sugestão desatualizada como válida.
8. Se a primeira linha for removida, não aplicar o cálculo automaticamente a uma linha de serviço que passou a ocupar seu lugar. Preservar o conteúdo ao desfazer. Ao retirar o último produto, preservar valores negociados e deixar o orçamento em modo manual.
9. Manter os seletores já implementados em Orçamentos. Cada linha nova inicia em **Mês** e **12**. Quantidades de 1 a 12 e opção **Outra…**. Preservar unidades personalizadas e quantidades superiores ou fracionárias.
10. Manter **Salvar rascunho** sem abrir modal e **Pré-visualizar** para abrir o PDF. O histórico continua mostrando somente PDFs salvos. O ícone de olho abre a prévia e o download fica dentro dela.

### Backend

- Validar os dados opcionais no perfil do cliente e no orçamento. Tratar receita em centavos ou decimal exato. Reaproveitar as validações do cadastro atual.
- A API gerencia regras, faixas e vínculos por conta. Usar identificadores dos produtos ativos, sem exigir código, categoria, perfil antigo de cobrança ou materiais. Recuperar preços e vínculos em lote.
- Uma mesma rotina de cálculo atende à sugestão e à conferência no salvamento. Receber produtos e valores dos critérios. Obter da conta as regras, versões e preços base. Não confiar em fatores ou preços de referência enviados pela interface.
- Por produto, selecionar pela medida informada a faixa do respectivo critério e multiplicar o preço base pelo fator. Manter precisão decimal exata, com ajuste apenas ao centavo monetário. Somar uma vez cada produto. Aplicar quantidade e desconto só na grade existente, usando a lógica compartilhada da proposta.
- Distinguir valor sugerido e valor comercial efetivo. Se a regra mudar entre a sugestão e a gravação, atualizar a referência e pedir revisão antes de substituir o valor. Preservar valores manuais e a proteção contra edições concorrentes.
- Guardar por revisão os produtos escolhidos, os dados usados, as regras e suas versões, faixas, fatores, bases, resultados, sugestão e indicação de preço manual. Conservar os valores efetivos dos itens. Ao reabrir ou emitir PDF, usar os dados da revisão salva. Uma alteração posterior na regra ou no cliente não modifica uma proposta anterior.
- Manter a leitura e emissão de revisões antigas conforme o formato original. Isolar os cálculos antigos que ainda forem necessários. Remover código exclusivo das telas retiradas depois de verificar consumidores e compatibilidade com sessões abertas.

### Banco de dados

- Preferir os campos opcionais no perfil JSON já existente em Clientes. Conferir validação de perfis antigos, atualização parcial e compatibilidade com abas antigas.
- Planejar armazenamento por conta para regras, versões, faixas e vínculo produto/preço base. Garantir por restrição do banco a unicidade do vínculo ativo por conta e produto. Preservar versões utilizadas e impedir vínculos entre contas.
- Preparar migração nova do módulo Licitações. A sequência local vai até 0029. Verificar o próximo número disponível antes de criar o arquivo. Não editar migrações já aplicadas.
- Tornar opcionais em conjunto `tabela_id` e `versao` de `licitacoes.orcamento_revisao`. Manter a chave estrangeira composta para vínculos antigos. Recusar pares incompletos. O orçamento manual e o calculado por regras novas não precisam de uma tabela fictícia.
- Usar o conteúdo versionado da revisão para guardar a memória do cálculo. Não reescrever propostas anteriores. Conferir as dependências 0028 e 0029 no ambiente de destino, sem presumir que estejam aplicadas.
- Nenhuma operação de banco faz parte deste planejamento. Testar o esquema e a preservação de dados apenas em PostgreSQL descartável autorizado, com arquivos simulados.

### Infra e publicação

Sem mudanças em ambiente, segredos, CI/CD ou Render. Uma futura publicação requer autorização específica e verificação de compatibilidade entre esquema, API e interface. A retirada do menu antigo ocorre só quando o orçamento sem tabela funcionar de ponta a ponta.

## Arquivos provavelmente afetados

Caminhos relativos a `apps/tenders/`. A lista identifica os pontos de integração verificados, sem fixar a divisão interna dos novos arquivos.

| Área | Arquivos de referência |
|---|---|
| Cadastro | `web/src/components/CustomerForm.tsx`, `web/src/utils/customerForm.ts`, `web/src/services/customers.ts`, `api/src/services/customerInput.ts`, `api/src/services/customers.ts` |
| Navegação | `web/src/TendersApp.tsx`, `web/src/layout/TendersSidebar.tsx`, `web/src/utils/navigation.ts`, `web/src/utils/settings.ts` |
| Catálogo e preços | `web/src/screens/PriceTablesScreen.tsx`, `web/src/components/commercial/PriceForm.tsx`, `Simulator.tsx`, `Pricing.tsx`, `Catalog.tsx`, `web/src/services/commercial.ts` |
| Ficha e proposta | `web/src/components/commercial/QuoteForm.tsx`, `web/src/components/ProposalItemsGrid.tsx`, `web/src/screens/QuotesScreen.tsx` |
| API comercial | `api/src/routes/commercial.ts`, `api/src/services/commercialCatalog.ts`, `commercialPrices.ts`, `commercialPricing.ts`, `commercialQuote.ts`, `commercialQuotes.ts`, `commercialSnapshot.ts`, `proposalPricing.ts` |
| Persistência | `api/src/db/schema.ts` e uma nova migração em `api/migrations/` |
| Testes | `web/src/utils/customerForm.test.ts`, `settings.test.ts`, `tendersUtils.test.ts`, `api/src/services/customers.test.ts`, `commercialPricing.test.ts`, `commercialQuotes.db.test.ts`, `commercialAccess.test.ts` |

## Estratégia de implementação e checklist

### COM-PRE-01 — Dados de Clientes

- [x] Confirmar a base local e preservar os arquivos em edição. Ampliar o perfil, a validação e a ficha de Clientes.
- [x] Cobrir cadastro, edição, clonagem, CNPJ, campos vazios, zero e dados anteriores.
- [x] Validar a ficha no navegador e rodar tipos e testes da área. Registrar os resultados antes de avançar.

### COM-PRE-02 — Regras de precificação

- [x] Definir o contrato de regras, faixas e vínculos, a precisão monetária e a representação dos valores no orçamento.
- [x] Preparar a migração e atualizar o esquema Drizzle. Aguardar autorização específica antes de qualquer execução em banco.
- [x] Implementar as validações, o cálculo por produto, a soma, a transferência de vínculos e a proteção por conta e versão.
- [x] Criar a lista e a ficha em Configurações com o catálogo atual e os componentes compartilhados.
- [x] Testar faixas, versões, dados ausentes, permissões, transferência e concorrência. Comparar os resultados calculados com os exemplos de aceite.

### COM-PRE-03 — Orçamento e retirada da tabela antiga

- [x] Permitir gravar e emitir orçamentos sem tabela. Manter leitura de documentos e vínculos antigos.
- [x] Integrar produtos opcionais, critérios editáveis e preenchimento do primeiro valor unitário.
- [x] Proteger negociações, mudanças de cliente, recálculos, descontos e linhas manuais. Preservar valores usados por revisão.
- [x] Conferir todos os cenários de aceite com a nova tela e os registros anteriores.
- [x] Retirar o menu de Tabelas de preços, a tela, o simulador e o código sem consumidores. Tratar links antigos conforme as permissões. Preservar utilitários compartilhados, inclusive formatação monetária.
- [x] Retestar a navegação, o orçamento manual sem tabela, a proposta de licitação, os PDFs e o histórico. Registrar arquivos, testes, pendências e riscos para a finalização.

## Segurança, dados e isolamento por conta

- Derivar a conta da sessão de Licitações. Aplicar Drizzle e o filtro por `conta_id` em consultas, junções, gravações e acesso a versões. Conferir as relações com cliente, edital, modelo, regra, produto, orçamento e arquivo.
- Seguir o padrão de Configurações para edição e conferir a permissão novamente no servidor. Hoje `manageCompany` contempla titular e dependente. Não presumir que equivale a acesso exclusivo do titular.
- Avaliar RLS na revisão do novo esquema. O isolamento atual é da aplicação. Manter chaves compostas, privilégios mínimos e restrições também no banco.
- Evitar consultas por produto em laço. Buscar somente os dados necessários. Não incluir receita, frota, colaboradores ou parâmetros internos nos PDFs, nos logs ou em áreas públicas por efeito da precificação.

## Validações necessárias

- Em cada etapa, revisar o diff e registrar testes, falhas, correções e pendências no checklist. Não marcar execução que ainda dependa de autorização.
- Na raiz, verificar os scripts antes de executar `npm run typecheck`, `npm test`, `npm run build:tenders` e `npm run test:build`. Na API, verificar `npm --prefix apps/tenders/api run build` e `npm --prefix apps/tenders/api test`.
- Testes de banco exigem confirmação do alvo descartável, dados fictícios, isolamento por conta e armazenamento simulado. Conferir revisões, vínculos e PDFs antes e depois da migração.
- Em navegador isolado, testar desktop claro e escuro, teclado, foco, nomes longos, estados vazios, erro, edição e retorno à lista. A revisão específica de celular segue adiada.

## Testes recomendados e resultados esperados

| Cenário | Resultado esperado |
|---|---|
| Cliente com 15.000 habitantes, fator 1,30 e bases de R$ 1.700, R$ 2.500 e R$ 2.500 | Sugestões de R$ 2.210, R$ 3.250 e R$ 3.250. Unitário de R$ 8.710 e total de R$ 104.520 em 12 meses. Com 10% de desconto, R$ 94.068. |
| Selecionar apenas o primeiro produto | R$ 2.210 sem acréscimo avulso nem arredondamento para R$ 2.200. |
| Duas regras usam população e outra usa frota | Mostrar população e frota uma vez cada. Calcular com a faixa de cada regra. |
| Cliente com 500 colaboradores, ajuste para 30 | Calcular para 30 e manter 500 no cadastro. Reabrir o orçamento com 30. |
| Faixas de 0 a 5.000 e de 5.001 a 10.000 | Validar ambos os extremos. Rejeitar limites sobrepostos. Testar faixa aberta e lacuna. |
| Receita anual de R$ 1.000.000,00 e R$ 1.000.000,01 | Selecionar a faixa correta com precisão de centavos. |
| Produto novo sem código, arquivado, sem regra ou sem preço | Aceitar o produto ativo sem código. Preservar o histórico dos arquivados. Informar o que impede a sugestão completa e permitir preço manual. |
| Conta sem nenhuma regra ou tabela | Salvar um orçamento manual, reabrir, pré-visualizar, emitir e baixar o PDF. |
| Alterar produtos após negociar o unitário ou o total | Confirmar a substituição. Testar aceitar e cancelar. Manter desconto, descritivo e outras linhas, incluindo serviços manuais. |
| Editar cliente, produto ou regra depois da emissão | O PDF e as informações históricas da revisão permanecem iguais. Nenhum rascunho aparece como PDF emitido. |
| Duas contas, edições simultâneas e respostas fora de ordem | Impedir referência cruzada e vínculo ativo duplicado. A sugestão antiga não substitui a atual. |

## Riscos e pontos de atenção

- Uma revisão antiga pode depender do cálculo, da tabela e dos produtos originais. Validar a leitura antes de retirar qualquer rotina antiga.
- Uma regra baseada em faixa pode não cobrir todo o intervalo. Ausência de informação e valor zero precisam de tratamento distinto.
- A grade calcula tanto a partir do unitário quanto do total. Quando o preço sugerido for aceito, garantir a base correta do cálculo e evitar aplicar quantidade, prazo ou desconto duas vezes.
- Não atualizar o cadastro do cliente pela ficha do orçamento. Não converter automaticamente valores digitados em sugestões.

## Perguntas em aberto

Não há pendência que impeça o registro deste plano. Para a implementação, as seguintes escolhas de detalhe são recomendações, sujeitas a ajuste por Rodrigo.

- Na clonagem entre clientes, manter a população já copiada e deixar receita, frota e colaboradores em branco para evitar transferir dados de outra secretaria.
- Usar a permissão atual de gestão da empresa para configurar regras. Confirmar se futuramente haverá restrição só ao titular.
- Definir e testar a precisão dos fatores e o tratamento de frações de centavo. Recomenda-se manter quatro casas no fator e ajustar ao centavo mais próximo por produto antes da soma, com empate para cima.

## Critérios de aceite

- [x] O menu Comercial exibe somente Clientes, Produtos e Orçamentos. Regras de precificação aparece em Configurações para quem tem permissão.
- [x] O vendedor conclui uma proposta sem cadastrar produtos ou tabelas. Quando houver produtos, vê apenas os critérios necessários e pode ajustar as referências naquele orçamento.
- [x] O preço sugerido corresponde à soma dos produtos. O texto livre, o valor negociado e as linhas manuais são preservados.
- [x] A manutenção cadastral não altera preços ou documentos já salvos. O sistema mantém o isolamento entre contas.
- [x] O fluxo atual de seletores, rascunho, prévia, emissão e histórico continua funcional. Materiais permanecem para consulta em Produtos.

## Instruções para /implementar

Ler o plano integral e as regras do projeto. Aguardar autorização para implementar. Executar uma etapa por vez, atualizar o checklist e validar antes de avançar. Preservar o trabalho paralelo e os seletores de Orçamentos já presentes no Git. Não executar migrações, alterar dados reais, modificar `.env`, criar commits, fazer push ou deploy com base apenas na aprovação deste plano.

## Execução local em 17/12/2026

### COM-PRE-01 concluída

- Preservados os dois arquivos da grade e o checklist anterior. Perfil JSON com receita em centavos, frota e colaboradores opcionais. Abas que omitem os novos campos preservam os valores. Clonagem mantém somente a população entre as medidas.
- Tipos do web e build da API passaram. Web com 296 testes aprovados e API com 864 aprovados e um ignorado. Chromium isolado em claro e escuro validou cadastro por CNPJ simulado, zero, centavos, edição, reabertura e clonagem. Corrigido o teste que procurava o nome da cidade fora do campo de texto.
- Autorizado apenas o PostgreSQL descartável de testes, com dados fictícios e armazenamento simulado.

### COM-PRE-02 concluída

- Adicionadas regras, faixas inclusivas, fatores em décimos de milésimo e preços base em centavos. Ajuste ao centavo mais próximo por produto, empate para cima. A permissão de gestão permanece para titular e colaborador habilitados. Conta derivada da sessão, chaves compostas e índices únicos, sem RLS nova em um esquema que usa isolamento de aplicação.
- Migração 0030 aplicada apenas em 127.0.0.1 no banco descartável conferido por nome, porta, usuário, diretório e histórico. Conferidas 73 revisões sem mudanças, incluindo 23 pares de arquivos, e as 29 migrações anteriores.
- Tipos, 296 testes web e 867 testes de API passaram. Uma execução da suíte de banco falhou no carregamento de commercialQuotes.db.test.ts sem diagnóstico adicional. Na repetição integral, 385 passaram, quatro ignorados e nenhuma falha, incluindo o arquivo anterior. Dois pedidos concorrentes de criação e de edição resultaram em 200 e 409 em cada caso.
- Navegador claro e escuro com inclusão de três produtos, seleção, limites, transferência, cancelamento, confirmação e abertura da linha por espaço livre e teclado. Testada a conta sem tabela antiga.

### COM-PRE-03 concluída

- Orçamento manual sem tabela e orçamento com produtos opcionais, medidas locais, preço sugerido e negociação. A mesma rotina de cálculo confere a gravação. O PDF usa os itens salvos. As APIs de tabelas anteriores continuam disponíveis para revisões e abas antigas. O link antigo redireciona conforme a permissão.
- Validado no Chromium isolado em desktop claro e escuro. Três produtos a 1,30 deram R$ 8.710,00 por mês e R$ 104.520,00 no ano, ou R$ 94.068,00 com desconto de 10%. O primeiro isolado deu R$ 2.210,00. Duas regras de população e uma de frota usaram apenas dois campos.
- Conferidos dados em branco e zero, faixas de receita consecutivas por centavo, sobreposição, lacunas, transferência, troca de cliente, respostas atrasadas, unidade e quantidade, remoção e desfazer, preço digitado, total negociado e mudança de regra entre cálculo e gravação. O conflito retornou HTTP 412, sem substituir o preço. Uma contratação para 30 preservou os 500 colaboradores do cadastro e os 12 meses da linha.
- Corrigidos durante a verificação o foco em valor já formatado, o fechamento do seletor ao trocar de página e a retirada de produto arquivado após uma revisão. Repetida a seleção com busca e duas páginas de catálogo simulado. Retestada a grade de proposta de licitação com teclado, quantidade livre e desconto.
- Na primeira simulação com edital, a API recusou corretamente a referência sem vínculo. Ajustada a prévia para listar os editais fictícios efetivamente acompanhados pela conta no banco de testes. Gravação com e sem edital, emissão, histórico e prévia pelo olho da lista passaram. Extraído e conferido o texto dos PDFs em ambos os temas, sem os critérios internos do cálculo.

### Validações e pendências

- Na raiz, `npm run typecheck`, `npm test` (709 aprovados), `npm run build:tenders` e `npm run test:build` (3 aprovados) concluídos. Após os ajustes finais dos campos e do seletor, repetidos os tipos e os 296 testes de Licitações web, o build de Licitações e os três testes de build com Node 22.17.0 e npm 10.9.2. Vite avisou sobre pacotes acima de 500 kB e tempo dos plugins. Sem script de lint na raiz nem na API de Licitações.
- Na API, `npm --prefix apps/tenders/api run build` e `npm --prefix apps/tenders/api test` concluídos. 867 aprovados e um ensaio de volume ignorado pela suíte. Nas execuções de banco com Node 24 houve falhas intermitentes no carregamento dos arquivos commercialQuotes.db.test.ts e federalRuns.db.test.ts, sem causa determinada. Ambos passaram em repetições integrais. Resultado final de `npm --prefix apps/tenders/api run test:tenders-db` com Node 22.17.0 e npm 10.9.2, 385 aprovados, zero falhas e quatro ignorados por ausência de papel restrito do coletor ou coluna antiga de migração.
- `git diff --check` passou. Preservados o checklist paralelo e os seletores existentes. A etapa não alterou ambiente, dados reais, staging ou publicação. Celular continua para revisão posterior. Antes de qualquer publicação, verificar as dependências 0028 e 0029, obter autorização específica e aplicar 0030 no destino correto antes da nova API. As tabelas antigas não são convertidas automaticamente.

### Revisão do Comercial em 17/12/2026

Escopo aprovado para a limpeza em Produtos (`e57ef59d`), Orçamentos (`2c31f49a`) e precificação em aberto. Os cinco achados confirmados foram corrigidos.

- [x] Manter a versão de abertura da regra ao salvar após reconexão. Em teste com conflito simulado, a edição iniciada na versão 2 enviou a versão 2 mesmo com a 3 disponível. O rascunho permaneceu no formulário.
- [x] Recalcular o início sugerido da faixa seguinte a cada dígito. Digitar 5.000 sugeriu 5.001 e uma edição manual para 6.200 foi respeitada. Teste unitário incluído para limites, limpeza e faixas manuais e salvas.
- [x] Atualizar o catálogo de precificação ao salvar um produto. Com cadastro simulado no navegador, o novo produto apareceu ao voltar à regra na mesma sessão.
- [x] Retirar do componente compartilhado do Comercial os estilos, opções e funções sem uso após a saída das telas antigas.
- [x] Centralizar a seleção dos critérios que mantêm ajustes locais no orçamento. Ao remover o último produto de um critério e adicioná-lo novamente, voltou a valer o dado da ficha.

Chromium isolado em desktop claro e escuro com dados fictícios. Conferidos catálogo, paginação, limites de receita por centavo, sobreposição, negociação, desconto, remoção e restauração de item, rascunho, reabertura, prévia, histórico e gravação do PDF em armazenamento simulado. A proposta usou 30 colaboradores e a ficha manteve 500. Os dois PDFs conferidos totalizaram R$ 112.528,00 e omitiram os critérios internos.

### Validação da limpeza e finalização local

- Node 22.17.0 e npm 10.9.2. Na raiz passaram `npm run typecheck`, `npm test` com 710 testes, `npm run build:tenders` e `npm run test:build` com três testes. O Vite avisou sobre pacotes acima de 500 kB. Não há script de lint na raiz nem na API de Licitações.
- Na API passou `npm --prefix apps/tenders/api run build`. O teste de leitura de PDF em `proposalAiProvider.test.ts` excedeu 10 segundos na primeira execução da suíte. O arquivo passou isolado com quatro testes, sem alterações de código ou de tempo limite. A repetição integral de `npm --prefix apps/tenders/api test` teve 867 aprovados e um ensaio de volume ignorado.
- `npm --prefix apps/tenders/api run test:tenders-db` no PostgreSQL descartável teve 385 aprovações e quatro casos ignorados pela ausência do papel restrito do coletor ou de uma coluna antiga. Nenhuma falha nas execuções finais.
- A autorização de finalização cobre o commit local após as verificações. Sem nova execução de migrações nesta revisão, sem push ou deploy. O checklist paralelo em `.plans/tasks/comercial-orcamentos.md` permanece fora do commit.

### Arquivos da implementação

Caminhos relativos a `apps/tenders/`. Este próprio plano contém o checklist e o registro de execução.

| Diretório | Arquivos |
|---|---|
| `api/migrations/` | `0030_pricing_rules.sql` (novo) |
| `api/src/db/` | `schema.ts` |
| `api/src/routes/` | `commercial.ts`, `overview.ts` |
| `api/src/services/` | `access.ts`, `commercialQuote.ts`, `commercialQuotes.db.test.ts`, `commercialQuotes.ts`, `commercialSnapshot.ts`, `customerInput.ts`, `customers.db.test.ts`, `customers.test.ts`, `customers.ts`, `pricingBands.ts` (novo), `pricingRules.db.test.ts` (novo), `pricingRules.test.ts` (novo), `pricingRules.ts` (novo), `pricingStore.ts` (novo) |
| `web/src/components/commercial/` | `Catalog.tsx` (removido), `Kit.tsx`, `PriceForm.tsx` (removido), `Pricing.tsx`, `QuoteForm.tsx`, `Simulator.tsx` (removido), `MeasureField.tsx` (novo), `ProductSelector.tsx` (novo), `QuotePricing.tsx` (novo) |
| `web/src/components/` | `CustomerForm.tsx`, `ProposalItemsGrid.tsx` |
| `web/src/screens/` | `PriceTablesScreen.tsx` (removido), `ProductsScreen.tsx`, `SettingsScreen.tsx`, `PricingRules.tsx` (novo) |
| `web/src/services/` | `commercial.ts` |
| `web/src/utils/` | `customerForm.test.ts`, `navigation.ts`, `settings.test.ts`, `settings.ts`, `tendersUtils.test.ts`, `pricingNumbers.test.ts` (novo), `pricingNumbers.ts` (novo) |
| `web/src/layout/` | `TendersSidebar.tsx` |
| `web/src/` | `TendersApp.tsx` |
