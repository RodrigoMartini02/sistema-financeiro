import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { commercialPost, commercialKey } from '../../services/commercial';
import { card, Feedback, control, Field, grid, muted, listRow } from './Kit';
import { sheetLabel, CountField, currency, type PriceSheet, type Simulation, type SimulationInput } from './Pricing';

export function Simulator({ account, table }: { account: number; table: PriceSheet }) {
  const [people, setPopulation] = useState<number | null>(null);
  const [months, setMonths] = useState(12);
  const all = table.products.flatMap((p) =>
    (p.profile.billing === 'hour' ? (['onsite', 'remote'] as const) : [undefined]).map((mode) => ({
      productId: p.id,
      mode: mode as 'onsite' | 'remote' | undefined,
      quantity: p.profile.billing === 'hour' ? '0' : p.profile.billing === 'production' ? null : '1',
      name: p.name + (mode === 'onsite' ? ' · presencial' : mode ? ' · remota' : ''),
      billing: p.profile.billing,
      included: p.profile.included,
      unit: p.profile.unit,
    })),
  );
  const [lines, set] = useState(() => all.map((item) => ({ ...item, selected: true })));
  const selections = lines
    .filter((l) => l.selected)
    .map(({ productId, mode, quantity }) => ({ productId, mode, quantity }));
  const input: SimulationInput = { version: table.version, population: people, months, selections };
  const result = useQuery({
    queryKey: [...commercialKey(account), 'simulation', table.id, input],
    enabled: !!selections.length && months > 0 && months <= 1200,
    queryFn: ({ signal }) => commercialPost<Simulation>('prices/' + table.id + '/simulate', input, 'POST', signal),
  });
  const prices = result.data;
  const update = (index: number, change: Partial<(typeof lines)[number]>) =>
    set(lines.map((line, i) => (i === index ? { ...line, ...change } : line)));
  return (
    <>
      <div className={card}>
        <h2 className="text-lg font-semibold">{sheetLabel(table)}</h2>
        <div className={grid}>
          <CountField label="População" value={people} change={setPopulation} />
          <CountField
            label="Duração em meses"
            min={1}
            max={1200}
            required
            value={months}
            change={(v) => setMonths(v ?? 0)}
          />
          <div>
            <span className={muted}>Faixa e fator</span>
            <p className="mt-2 font-semibold">
              {prices?.range
                ? prices.range.min.toLocaleString('pt-BR') +
                  ' a ' +
                  prices.range.max.toLocaleString('pt-BR') +
                  ' · × ' +
                  (prices.range.factor / 10000).toLocaleString('pt-BR', { maximumFractionDigits: 4 })
                : 'Sob consulta'}
            </p>
          </div>
        </div>
        <Feedback
          pending={result.isLoading}
          error={result.error}
          empty={!selections.length ? 'Selecione pelo menos um item.' : undefined}
        />
        {prices && (
          <div className="grid gap-3 rounded-xl bg-slate-50 p-4 tabular-nums dark:bg-slate-900 sm:grid-cols-3">
            <div>
              Mensalidade<strong className="block text-lg">{currency(prices.monthly)}</strong>
            </div>
            <div>
              Serviços<strong className="block text-lg">{currency(prices.services)}</strong>
            </div>
            <div>
              Total em {months} meses
              <strong className="block text-xl text-brand-700 dark:text-cyan-300">{currency(prices.total)}</strong>
            </div>
          </div>
        )}
      </div>
      <div className={card}>
        <h2 className="font-semibold">Composição</h2>
        <p className={muted}>
          Os valores de pacote e avulso são referências. A coluna de preço usa a regra da seleção atual.
        </p>
        {lines.map((l, i) => {
          const price = prices?.items.find((item) => item.productId === l.productId && item.mode === l.mode);
          return (
            <div key={i} className={listRow}>
              <label className="flex min-w-0 flex-1 basis-52 items-center gap-2 break-words">
                <input
                  type="checkbox"
                  checked={l.selected}
                  onChange={(e) => update(i, { selected: e.target.checked })}
                />
                <span>
                  {l.name}
                  <span className={'block ' + muted}>{price?.reason}</span>
                </span>
              </label>
              {l.selected && l.billing !== 'monthly' && !l.included && (
                <div className="w-36">
                  <Field label={l.billing === 'production' ? 'Produção mínima' : 'Qtd. · ' + l.unit}>
                    <input
                      className={control}
                      type="number"
                      min={0}
                      step="0.000001"
                      value={l.quantity ?? ''}
                      onChange={(e) => update(i, { quantity: e.target.value || null })}
                    />
                  </Field>
                </div>
              )}
              {price && (
                <div className="grid w-full grid-cols-2 gap-x-4 gap-y-2 text-right tabular-nums sm:flex sm:w-auto sm:flex-wrap">
                  {l.billing === 'monthly' && (
                    <>
                      <div>
                        Pacote<p>{currency(price.packageCents)}</p>
                      </div>
                      <div>
                        Avulso<p>{currency(price.standaloneCents)}</p>
                      </div>
                    </>
                  )}
                  <div>
                    Preço<p>{currency(price.suggested)}</p>
                  </div>
                  <div>
                    Total{l.billing === 'monthly' ? ' mensal' : ''}
                    <strong className="block">{currency(price.total)}</strong>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
