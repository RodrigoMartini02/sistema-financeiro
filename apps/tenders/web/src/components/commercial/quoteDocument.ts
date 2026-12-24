import { formatIsoDate } from '../../utils/dates';
import { newWriting, type EditorNode } from '../documents/studio';
import { token } from '../documents/variables';
import { money } from '../documents/money';
import type { Resolved } from '../documents/variables';
import type { QuoteDetail } from './QuoteList';

export function quoteIssueProblem(record: QuoteDetail) {
  const { values, template } = record.snapshot;
  if (template?.missing.length)
    return 'Complete os campos do modelo antes de emitir. ' + template.missing.join(', ') + '.';
  if (!values['company.name'] || !values['company.cnpj'])
    return 'Complete o cadastro da empresa e salve novamente para emitir.';
  if (record.total === null) return 'Confira os preços antes de emitir.';
  if (record.status === 'expired') return 'O orçamento está vencido. Salve uma nova revisão para emitir.';
  return '';
}

const currency = (value: number | null) => (value === null ? 'Pendente' : money(BigInt(value)));
const numeric = (value: number | null) => currency(value).replace(/^R\$ /, '');
const text = (value: string): EditorNode => ({ type: 'text', text: value });
const variable = (key: string) => token(key, key);
const paragraph = (...content: EditorNode[]): EditorNode => ({ type: 'paragraph', content });
const heading = (value: string): EditorNode => ({
  type: 'heading',
  attrs: { level: 2, format: { size: 12, heavy: true, keepNext: true } },
  content: [text(value)],
});
const bodyText = (value: string) =>
  value
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => paragraph(text(line)));

export function quoteDocument(record: QuoteDetail) {
  const { input, solutions, prices, materials } = record.snapshot;
  const values: Record<string, string> = {
    ...record.snapshot.values,
    'quote.reference': record.number + '/' + record.year + ' · Revisão ' + record.revision,
    'quote.salesperson': input.salesperson,
    'quote.validity': input.validDays + ' dias, até ' + formatIsoDate(record.expires),
    'quote.monthly': currency(prices.monthly),
    'quote.period': currency(prices.period),
    'quote.extra': currency(prices.services),
    'quote.total': currency(prices.total),
    'quote.words': prices.words ?? 'Pendente',
  };
  if (record.snapshot.template) {
    const { writing, grids, hasRepresentative } = record.snapshot.template;
    const context: Resolved = { values, grids, fields: [], hasRepresentative };
    return { writing, context };
  }
  // As revisões emitidas antes da escolha de modelos conservam o formato original.
  const grids: Record<string, string[][]> = {};
  const content: EditorNode[] = [
    { type: 'heading', attrs: { level: 1, styleName: 'title' }, content: [text(input.title)] },
    paragraph(text('Orçamento nº '), variable('quote.reference'), text(' · '), variable('date.today')),
    { type: 'paragraph', attrs: { styleName: 'recipient' }, content: [variable('customer.recipient')] },
  ];
  if (values['customer.cnpj']) content.push(paragraph(text('CNPJ '), variable('customer.cnpj')));
  for (const [key, label] of [
    ['quote.unit', 'Unidade solicitante'],
    ['customer.department', 'Setor'],
    ['customer.contact', 'Aos cuidados de'],
    ['customer.role', 'Função'],
    ['notice.number', 'Edital'],
  ]) {
    if (values[key]) content.push(paragraph(text(label + ' · '), variable(key)));
  }
  content.push(
    heading('Apresentação'),
    paragraph(variable('company.name'), text(' · CNPJ '), variable('company.cnpj')),
    ...bodyText(input.presentation),
    heading('Objeto da proposta'),
    ...bodyText(input.object),
    heading('Soluções e serviços'),
  );
  const rows = prices.items.map((item, index) => {
    const number = String(index + 1);
    const mode = item.components[0].mode;
    const detail =
      item.description +
      (input.lines[index].description && mode ? (mode === 'onsite' ? ' · presencial' : ' · remota') : '');
    content.push(...bodyText(number + '. ' + detail));
    for (const component of item.components) {
      const product = solutions.find((p) => p.id === component.productId);
      if (!product || (!product.description && !product.features.length)) continue;
      content.push(...bodyText((item.components.length > 1 ? product.name + ' · ' : '') + product.description));
      for (const feature of product.features) content.push(...bodyText('• ' + feature));
    }
    const label = detail.length > 135 ? 'Conforme item ' + number : detail;
    const suffix =
      item.charge === 'rate'
        ? ' · apenas cotado'
        : item.charge === 'included'
          ? ' · incluso'
          : item.discount
            ? ' · desconto de ' + (item.discount / 100).toLocaleString('pt-BR') + '%'
            : '';
    const quantity =
      (item.quantity ?? '—').replace('.', ',') + (item.billing === 'monthly' ? ' × ' + input.months : '');
    const row = [
      number,
      label + suffix,
      item.unit,
      quantity,
      item.charge === 'included' ? 'Incluso' : numeric(item.unitCents),
      numeric(item.total),
    ];
    return { monthly: item.billing === 'monthly', row };
  });
  const header = ['Item', 'Descrição', 'Un.', 'Qtd.', 'Unitário (R$)', 'Global (R$)'];
  const recurring = rows.filter((item) => item.monthly);
  const services = rows.filter((item) => !item.monthly);
  if (recurring.length) {
    grids['quote.recurring'] = [header, ...recurring.map((item) => item.row)];
    content.push(
      heading('Sistemas continuados · ' + input.months + ' meses'),
      paragraph(variable('quote.recurring')),
      paragraph(
        text('Mensalidade de '),
        variable('quote.monthly'),
        text(' · Subtotal do período de '),
        variable('quote.period'),
      ),
    );
  }
  if (services.length) {
    grids['quote.services'] = [header, ...services.map((item) => item.row)];
    content.push(
      heading('Serviços'),
      paragraph(variable('quote.services')),
      paragraph(text('Subtotal de serviços de '), variable('quote.extra')),
    );
  }
  content.push(
    heading('Total do período'),
    paragraph(variable('quote.total'), text(' ('), variable('quote.words'), text(').')),
    heading('Condições de pagamento e validade'),
    ...bodyText(input.payment),
    ...bodyText(input.conditions),
    paragraph(text('Validade de '), variable('quote.validity'), text('.')),
    paragraph(text('Responsável comercial · '), variable('quote.salesperson')),
  );
  if (materials.length)
    content.push(
      heading('Anexos'),
      ...materials.map((m, i) => paragraph(text(i + 1 + '. ' + m.name + ' · ' + m.file.name))),
    );
  content.push(
    {
      type: 'paragraph',
      attrs: { styleName: 'date' },
      content: [variable(values['date.place'] ? 'date.place' : 'date.long')],
    },
    { type: 'signatureBlock' },
  );
  const writing = newWriting('document', input.paperId, { type: 'doc', content });
  writing.layout = { ...writing.layout, showSigner: false, repeatHeader: true, spacing: 1.2 };
  const context: Resolved = { values, grids, fields: [], hasRepresentative: false };
  return { writing, context };
}
