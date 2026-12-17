import { card, row, grid, muted, listRow } from './Kit';
import { currency } from './Pricing';
import type { QuotePrices } from './QuoteList';

export const charges = { bill: 'Cobrado', included: 'Incluso', rate: 'Apenas cotado' };
type Result = QuotePrices['items'][number];

export function QuoteTotals({ prices, months }: { prices: QuotePrices; months: number }) {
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
      <div className={listRow}>
        <strong className="text-lg">Total do período · {currency(prices.total)}</strong>
        <span className={muted}>{prices.words ?? 'Resolva as pendências antes de emitir.'}</span>
      </div>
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
