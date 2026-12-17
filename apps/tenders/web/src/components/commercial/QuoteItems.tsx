import { useState } from 'react';
import { Button } from '@ui/components/button';
import { Trash2 } from 'lucide-react';
import { DocumentIconButton } from '../DocumentIconButton';
import { card, control, row, grid, muted, Field, listRow } from './Kit';
import { type PriceSheet, type Component, currency, DecimalField } from './Pricing';
import { billingNames, serviceNames } from './Catalog';
import type { QuoteLine, QuotePrices } from './QuoteList';

export const charges = { bill: 'Cobrado', included: 'Incluso', rate: 'Apenas cotado' };
const categories = { ...billingNames, ...serviceNames };
const keyOf = (component: Component) => component.productId + '-' + (component.mode ?? '');
const modeLabel = (mode?: string) => (mode === 'onsite' ? ' · presencial' : mode === 'remote' ? ' · remota' : '');
type Result = QuotePrices['items'][number];

export function QuoteTotals({
  prices,
  months,
  compact = false,
}: {
  prices: QuotePrices;
  months: number;
  compact?: boolean;
}) {
  const range = prices.range;
  return (
    <section className={card} aria-live="polite">
      <div className={row + ' justify-between'}>
        <h2 className="font-semibold">Resumo do orçamento</h2>
        <span className={muted}>
          {range
            ? range.min.toLocaleString('pt-BR') + ' a ' + range.max.toLocaleString('pt-BR') + ' habitantes'
            : 'Sem faixa populacional'}{' '}
          · {prices.bundle ? 'Pacote' : 'Avulso'}
        </span>
      </div>
      <div className={grid}>
        {(
          [
            ['Mensalidade', prices.monthly],
            ['Sistemas em ' + months + ' meses', prices.period],
            ['Serviços', prices.services],
          ] as const
        ).map(([title, value]) => (
          <div key={title}>
            <p className={muted}>{title}</p>
            <strong>{currency(value)}</strong>
          </div>
        ))}
      </div>
      {!compact && (
        <div className={listRow}>
          <strong className="text-lg">Total do período · {currency(prices.total)}</strong>
          <span className={muted}>{prices.words ?? 'Resolva as pendências antes de emitir.'}</span>
        </div>
      )}
    </section>
  );
}
export function LineValues({ item }: { item: Result }) {
  return (
    <div className="space-y-1">
      <div className={row}>
        <span>Referência {currency(item.suggested)}</span>
        <span>Unitário {currency(item.unitCents)}</span>
        {!!item.discount && <span>Desconto {(item.discount / 100).toLocaleString('pt-BR')}%</span>}
        {item.billing === 'monthly' && <span>Mensal {currency(item.subtotal)}</span>}
        <strong>Total {currency(item.total)}</strong>
      </div>
      {item.pending && (
        <p role="status" className="text-amber-800 dark:text-amber-300">
          {item.pending}
        </p>
      )}
    </div>
  );
}
export function QuoteItems({
  sheet,
  lines,
  change,
  prices,
}: {
  sheet: PriceSheet;
  lines: QuoteLine[];
  change: (lines: QuoteLine[]) => void;
  prices?: QuotePrices;
}) {
  const [choices, choose] = useState<string[]>([]);
  const used = new Set(lines.flatMap((line) => line.components.map(keyOf)));
  const available = sheet.products
    .flatMap((product) => {
      const modes: Component['mode'][] = product.profile.billing === 'hour' ? ['onsite', 'remote'] : [undefined];
      return modes.map((mode) => ({ product, component: { productId: product.id, mode } }));
    })
    .filter((entry) => !used.has(keyOf(entry.component)));
  const selected = available.filter((entry) => choices.includes(keyOf(entry.component)));
  const monthly = selected.every((entry) => entry.product.profile.billing === 'monthly');
  function add(group: boolean) {
    const additions = (group ? [selected] : selected.map((entry) => [entry])).map((entries): QuoteLine => {
      const profile = entries[0].product.profile;
      return {
        components: entries.map((entry) => entry.component),
        unit: profile.unit,
        description: '',
        discount: 0,
        negotiated: null,
        quantity: profile.billing === 'production' ? null : '1',
        charge: entries.every((entry) => entry.product.profile.included) ? 'included' : 'bill',
      };
    });
    change([...lines, ...additions]);
    choose([]);
  }
  return (
    <>
      <section className={card}>
        <h2 className="font-semibold">Produtos e serviços da tabela</h2>
        {available.length ? (
          <>
            <div className="grid max-h-72 gap-3 overflow-y-auto py-1 sm:grid-cols-2">
              {available.map(({ component, product }) => {
                const key = keyOf(component);
                return (
                  <label key={key} className="flex items-start gap-2 break-words">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={choices.includes(key)}
                      onChange={(e) => choose(e.target.checked ? [...choices, key] : choices.filter((c) => c !== key))}
                    />
                    <span className="min-w-0">
                      {product.code} · {product.name}
                      {modeLabel(component.mode)}
                      <small className={'block ' + muted}>
                        {
                          categories[
                            product.profile.billing === 'once' ? product.profile.service : product.profile.billing
                          ]
                        }
                        {product.profile.included ? ' · incluso' : ''}
                      </small>
                    </span>
                  </label>
                );
              })}
            </div>
            <div className={row}>
              <Button
                type="button"
                variant="secondary"
                disabled={!selected.length || lines.length + selected.length > 100}
                onClick={() => add(false)}
              >
                Adicionar separados
              </Button>
              <Button
                type="button"
                disabled={!monthly || selected.length < 2 || lines.length === 100}
                onClick={() => add(true)}
              >
                Agrupar em uma linha
              </Button>
              <p className={muted}>Agrupe dois ou mais módulos mensais para negociar uma solução.</p>
            </div>
          </>
        ) : (
          <p className={muted}>Todos os itens foram adicionados.</p>
        )}
      </section>
      {lines.map((line, index) => {
        const item = prices?.items[index];
        const products = line.components.map((c) => sheet.products.find((p) => p.id === c.productId)!);
        const profile = products[0].profile;
        const billing = profile.billing;
        const title = products.map((p) => p.name).join(' + ') + modeLabel(line.components[0].mode);
        const update = (patch: Partial<QuoteLine>) =>
          change(lines.map((l, i) => (i === index ? { ...l, ...patch } : l)));
        return (
          <section className={card} key={line.components.map(keyOf).join(',')}>
            <div className={row + ' justify-between'}>
              <h3 className="min-w-0 flex-1 break-words font-semibold">
                {index + 1}. {title}
              </h3>
              <DocumentIconButton
                label="Remover linha"
                ariaLabel={'Remover linha ' + (index + 1)}
                icon={Trash2}
                tone="delete"
                onClick={() => change(lines.filter((_, i) => i !== index))}
              />
            </div>
            <p className={muted}>
              {categories[billing === 'once' ? profile.service : billing]} ·{' '}
              {item?.components.map((c) => c.code + ' ' + currency(c.suggested)).join(' + ')}
            </p>
            <div className={grid}>
              <Field wide label="Descrição apresentada">
                <textarea
                  className={control}
                  value={line.description}
                  placeholder={title}
                  maxLength={6000}
                  onChange={(e) => update({ description: e.target.value })}
                />
              </Field>
              <Field label="Cobrança">
                <select
                  className={control}
                  value={line.charge}
                  disabled={products.every((p) => p.profile.included)}
                  onChange={(e) => {
                    const charge = e.target.value as QuoteLine['charge'];
                    update({
                      charge,
                      quantity: charge === 'rate' ? '0' : line.charge === 'rate' ? '1' : line.quantity,
                      discount: charge === 'bill' ? line.discount : 0,
                      negotiated: charge === 'included' ? null : line.negotiated,
                    });
                  }}
                >
                  <option value="bill">Cobrado</option>
                  <option value="included">Incluso</option>
                  {billing === 'hour' && <option value="rate">Apenas cotado</option>}
                </select>
              </Field>
              <Field label="Unidade">
                <input
                  className={control}
                  value={line.unit}
                  placeholder={profile.unit}
                  maxLength={40}
                  onChange={(e) => update({ unit: e.target.value })}
                />
              </Field>
              <Field
                label={
                  billing === 'production'
                    ? 'Produção mínima'
                    : billing === 'monthly'
                      ? 'Quantidade por mês'
                      : 'Quantidade'
                }
              >
                <input
                  className={control}
                  value={(line.quantity ?? '').replace('.', ',')}
                  inputMode="decimal"
                  disabled={line.charge === 'rate'}
                  onChange={(e) => {
                    const value = e.target.value.replace(',', '.');
                    if (/^(0|[1-9]\d{0,8})(\.\d{0,6})?$/.test(value) || !value) update({ quantity: value || null });
                  }}
                />
              </Field>
              {line.charge !== 'included' && (
                <DecimalField
                  value={line.negotiated}
                  label="Unitário negociado (R$)"
                  change={(negotiated) => update({ negotiated })}
                />
              )}
              {line.charge === 'bill' && (
                <DecimalField
                  label="Desconto adicional (%)"
                  max={9999}
                  value={line.discount}
                  allowZero
                  change={(discount) => update({ discount: discount ?? 0 })}
                />
              )}
            </div>
            {item && <LineValues item={item} />}
          </section>
        );
      })}
    </>
  );
}
