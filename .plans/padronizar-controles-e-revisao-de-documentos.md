# Plano: Padronizar controles e revisão do editor de documentos

## Origem

- Pedido aprovado no chat após o teste do Cartão CNPJ.
- Classificação: `frontend-only` em Licitações.
- O plano anterior de OCR está em `.plans/ocr-e-prazos-de-documentos.md`. Este plano substitui a confirmação manual de ausência de validade prevista naquele fluxo.

## Resumo

Aplicar ao editor compartilhado o padrão visual dos controles de Licitações. Mostrar a revisão interna de 60 dias assim que a leitura completa identificar uma emissão confiável e o arquivo não informar vencimento. O usuário salva pelo fluxo habitual.

## Escopo

### Dentro do escopo

- Modal de anexo e edição de Documentação e dos perfis que usam o mesmo editor.
- Campos de data, selects, botões do modal e ações do arquivo. Usar a mesma altura, borda, raio e peso de fonte dos controles de Licitações.
- Ícones de traço fino, com fundo discreto, tooltip e nome acessível para anexar ou trocar, ler datas, pré-visualizar e excluir. Manter Salvar e Cancelar com texto.
- Remoção da ação “Confirmar ausência de validade”. A regra de leitura e revisão vale para qualquer tipo de anexo.

### Fora do escopo

- Redesenho de telas fora do fluxo de documentos.
- Alteração do esquema do banco, do catálogo de tipos ou recálculo em massa dos prazos.

## Leitura de Contexto

O editor usa `Button`, `Select` e `DocumentDateField`. O modal abre por portal. A classe `tenders-controls` está no contêiner da aplicação, por isso seus estilos de campos e selects deixam de alcançar o conteúdo do portal. Os ícones de arquivo passam por `DocumentIconButton`, com tamanho, traço e cores definidos para esse conjunto.

O teste local com o Cartão CNPJ original e com uma imagem dele identificou a emissão em 17/11/2026. O arquivo não apresentava vencimento. A revisão para 16/01/2027 só apareceu após o clique de confirmação. O backend já valida a emissão e calcula os 60 dias quando recebe a ausência de validade pelo fluxo existente.

## Impacto por Área

### Frontend

- Aplicar os estilos existentes de Licitações dentro do modal e centralizar a aparência das ações de arquivo no componente compartilhado. Alinhar calendário e chevron dentro dos seus campos. Usar o padrão de toque em celular e conferir foco visível e tooltip.
- Separar na leitura os casos de vencimento identificado, arquivo lido integralmente sem vencimento informado e leitura inconclusiva. Tratar falha, leitura parcial, datas contraditórias e indícios de validade que o extrator não resolveu como inconclusivos.
- Mostrar `Revisar em` automaticamente quando a ausência de vencimento for determinada pela leitura completa e a emissão for confiável. Usar os campos editáveis e avisos já disponíveis para conferir datas incertas.
- Uma validade oficial identificada ou preenchida pelo usuário tem precedência sobre a revisão. Preservar datas já gravadas ou corrigidas quando a nova leitura divergir.

### Backend

Reutilizar a validação e o cálculo existentes na API, com o mesmo payload de gravação.

### Banco de Dados

Usar os campos existentes de emissão, validade e revisão.

### Infra e publicação

Publicação no Render após a etapa de finalização e autorização de envio.

## Arquivos Provavelmente Afetados

- `apps/tenders/web/src/controls.css`
- `apps/tenders/web/src/components/DocumentFormDialog.tsx`
- `apps/tenders/web/src/components/DocumentIconButton.tsx`
- `apps/tenders/web/src/components/DocumentDateField.tsx`
- `apps/tenders/web/src/utils/certificateDates.ts`
- `apps/tenders/web/src/utils/certificateReader.ts`
- `apps/tenders/web/src/utils/vault.ts`
- Testes existentes de leitura e edição de documentos.

## Estratégia de Implementação

1. Usar os tokens de Licitações no conteúdo do portal e o componente comum para as ações com ícones.
2. Apoiar a decisão de revisão na conclusão da leitura. Solicitar conferência quando uma página não foi processada, quando houver datas conflitantes ou quando a leitura indicar um prazo cuja data não pôde ser determinada.
3. Retirar o botão de confirmação e calcular a revisão pelo caminho atual quando a leitura completa sustentar a ausência de validade. Deixar o vencimento em branco e mostrar a revisão separadamente.
4. Verificar os fluxos de anexo, substituição, releitura e atualização no mesmo editor. Garantir que o prazo da grade corresponda ao campo retornado pelo backend após salvar.

## Segurança, Dados e Multi-Tenant

A leitura permanece local no navegador. O acesso a anexos salvos usa as rotas autenticadas existentes. Usar somente uma execução local com respostas simuladas para o teste com o Cartão CNPJ.

## Validações Necessárias

- Checagem de tipos, testes e build do frontend de Licitações.
- Conferência visual no desktop e celular, com foco por teclado, ícones, tooltips e consistência dos controles.
- Validação no navegador do prazo antes de salvar e na grade após salvar com API simulada.

## Testes Recomendados

- Cartão CNPJ original e imagem dele. A emissão de 17/11/2026 deve mostrar revisão para 16/01/2027 automaticamente.
- Documento de outro tipo sem vencimento e com emissão clara, incluindo PDF ou imagem.
- Documento com vencimento oficial. Exibir essa data e limpar eventual revisão ao salvar.
- Leitura incompleta, datas conflitantes ou emissão ilegível. Manter os campos disponíveis para conferência e evitar criar revisão com dados incertos.
- Ações de arquivo no celular e por teclado. Conferir prévia, releitura, troca e remoção.

## Riscos e Pontos de Atenção

OCR pode omitir uma data que está no documento. A revisão automática depende de leitura concluída e ausência de sinais de vencimento ilegível ou contraditório. O usuário pode informar ou corrigir uma data no editor antes de salvar.

## Perguntas em Aberto

Nenhuma.

## Critérios de Aceite

- Botões, selects e campos do modal usam o padrão visual de Licitações.
- Ações de arquivo usam ícones de traço fino com tooltip e nomes acessíveis.
- “Confirmar ausência de validade” sai do formulário. O Cartão CNPJ mostra o prazo de revisão automaticamente.
- Qualquer tipo de anexo segue o mesmo fluxo de leitura. Um vencimento oficial tem prioridade, e casos incertos pedem conferência.

## Instruções Para /implementar

Reaproveitar os componentes de Licitações, os estados de leitura e a gravação de revisão existentes. Validar com o PDF do Cartão CNPJ e com imagens locais em ambiente simulado.
