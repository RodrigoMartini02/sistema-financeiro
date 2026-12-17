import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@ui/components/button';
import { commercialKey, commercialPost } from '../../services/commercial';
import { getBrasiliaTodayIso } from '../../utils/dates';
import { card, Field, Feedback, grid, control, muted, row, listRow } from './Kit';
import { Picker, useSelection, billingNames } from './Catalog';
import { CountField, DecimalField, type PriceSheet, type SheetInput } from './Pricing';

function initial(sheet?: PriceSheet): SheetInput {
  if (sheet) {
    const { id, products, ...input } = sheet;
    return input;
  }
  return {
    version: 0,
    name: '',
    start: getBrasiliaTodayIso(),
    end: null,
    rules: { partial: false, markup: 5000, increment: 5000, rates: [], bands: [{ min: 0, max: 5000, factor: 10000 }] },
  };
}
export function PriceForm({
  account,
  table,
  open,
}: {
  account: number;
  table?: PriceSheet;
  open: (sheet: PriceSheet) => void;
}) {
  const [form, set] = useState(() => initial(table));
  const { rates, bands } = form.rules;
  const ids = rates.map((rate) => rate.productId);
  const products = useSelection(account, 'products', ids);
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () => {
      if (!ids.length) throw Error('Adicione pelo menos um produto à tabela.');
      if (
        bands.some(
          (band, i) =>
            band.min > band.max || bands.some((other, j) => j !== i && other.min <= band.max && other.max >= band.min),
        )
      )
        throw Error('Confira os limites das faixas e remova sobreposições.');
      const entries = rates.map((rate) => {
        const p = products.data?.find((p) => p.id === rate.productId);
        if (!p || p.archived) throw Error('Revise os produtos selecionados. Remova itens indisponíveis ou arquivados.');
        const hour = p.profile.billing === 'hour';
        return {
          ...rate,
          base: hour || p.profile.included ? null : rate.base,
          onsite: hour && !p.profile.included ? rate.onsite : null,
          remote: hour && !p.profile.included ? rate.remote : null,
        };
      });
      return commercialPost<PriceSheet>('prices' + (table ? '/' + table.id : ''), {
        ...form,
        rules: { ...form.rules, rates: entries },
      });
    },
    onSuccess: (data) => {
      void client.invalidateQueries({ queryKey: [...commercialKey(account), 'prices'] });
      open(data);
    },
  });
  const patch = (change: Partial<SheetInput['rules']>) => set({ ...form, rules: { ...form.rules, ...change } });
  const updateBand = (index: number, change: Partial<(typeof bands)[number]>) =>
    patch({ bands: bands.map((b, i) => (i === index ? { ...b, ...change } : b)) });
  const updateRate = (index: number, change: Partial<(typeof rates)[number]>) =>
    patch({ rates: rates.map((r, i) => (i === index ? { ...r, ...change } : r)) });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <fieldset className={card} disabled={save.isPending}>
        <h2 className="text-lg font-semibold">Versão {form.version + 1}</h2>
        <p className={muted}>
          A versão vigente de maior número prevalece nas datas em comum. Versões anteriores mantêm seus valores e
          produtos.
        </p>
        <div className={grid}>
          <Field label="Nome da tabela">
            <input
              className={control}
              required
              maxLength={180}
              value={form.name}
              onChange={(e) => set({ ...form, name: e.target.value })}
            />
          </Field>
          <Field label="Início da vigência">
            <input
              className={control}
              type="date"
              required
              value={form.start}
              onChange={(e) => set({ ...form, start: e.target.value })}
            />
          </Field>
          <Field label="Fim da vigência">
            <input
              className={control}
              type="date"
              min={form.start}
              value={form.end ?? ''}
              onChange={(e) => set({ ...form, end: e.target.value || null })}
            />
          </Field>
          <DecimalField
            label="Arredondar ao múltiplo de (R$)"
            value={form.rules.increment}
            required
            change={(v) => patch({ increment: v ?? 0 })}
          />
          <DecimalField
            label="Acréscimo avulso (%)"
            value={form.rules.markup}
            required
            allowZero
            max={100000}
            change={(v) => patch({ markup: v ?? 0 })}
          />
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form.rules.partial}
              onChange={(e) => patch({ partial: e.target.checked })}
            />
            Permitir preço de pacote na seleção parcial
          </label>
        </div>
        <h3 className="font-semibold">Faixas de população</h3>
        <p className={muted}>
          Limites inclusivos. Municípios fora das faixas ficam sob consulta. O fator vale apenas para mensalidades.
        </p>
        {bands.map((band, i) => (
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]" key={i}>
            <CountField label="De" value={band.min} required change={(min) => updateBand(i, { min: min ?? 0 })} />
            <CountField label="Até" value={band.max} required change={(max) => updateBand(i, { max: max ?? 0 })} />
            <DecimalField
              label="Fator"
              value={band.factor}
              required
              digits={4}
              max={1000000}
              change={(v) => updateBand(i, { factor: v ?? 0 })}
            />
            <Button
              aria-label={'Remover faixa ' + (i + 1)}
              variant="secondary"
              type="button"
              disabled={bands.length === 1}
              onClick={() => patch({ bands: bands.filter((_, j) => i !== j) })}
            >
              Remover
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="secondary"
          disabled={bands.length >= 100}
          onClick={() => {
            const last = bands[bands.length - 1];
            patch({ bands: [...bands, { min: last.max + 1, max: last.max + 5000, factor: last.factor }] });
          }}
        >
          Adicionar faixa
        </Button>
      </fieldset>
      <fieldset className={card} disabled={save.isPending}>
        <Picker
          account={account}
          kind="products"
          label="Itens da tabela"
          ids={ids}
          onChange={(next) =>
            patch({
              rates: next.map(
                (productId) =>
                  rates.find((r) => r.productId === productId) ?? { productId, base: null, onsite: null, remote: null },
              ),
            })
          }
        />
        <p className={muted}>
          As mensalidades formam o pacote completo. Deixe valores em branco apenas para preços sob consulta.
        </p>
        {rates.map((rate, i) => {
          const p = products.data?.find((p) => p.id === rate.productId);
          return (
            p && (
              <div className={listRow} key={p.id}>
                <div className="min-w-0 flex-1 basis-56 break-words">
                  <strong>
                    {p.code} · {p.name}
                  </strong>
                  <p className={muted}>
                    {billingNames[p.profile.billing]} · {p.profile.unit}
                  </p>
                </div>
                {p.profile.included ? (
                  <span>Incluso sem custo adicional</span>
                ) : p.profile.billing === 'hour' ? (
                  <div className={row}>
                    <DecimalField
                      label="Presencial (R$)"
                      value={rate.onsite}
                      change={(onsite) => updateRate(i, { onsite })}
                    />
                    <DecimalField
                      label="Remota (R$)"
                      value={rate.remote}
                      change={(remote) => updateRate(i, { remote })}
                    />
                  </div>
                ) : (
                  <DecimalField
                    label={p.profile.billing === 'monthly' ? 'Base mensal (R$)' : 'Tarifa unitária (R$)'}
                    value={rate.base}
                    change={(base) => updateRate(i, { base })}
                  />
                )}
              </div>
            )
          );
        })}
        <Feedback error={save.error} />
        <Button type="submit" disabled={save.isPending || products.isFetching}>
          Salvar versão {form.version + 1}
        </Button>
      </fieldset>
    </form>
  );
}
