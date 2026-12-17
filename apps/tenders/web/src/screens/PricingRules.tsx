import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { Button } from '@ui/components/button';
import { ConfirmDialog } from '@ui/components/ConfirmDialog';
import { commercialGet, commercialKey, commercialPost } from '../services/commercial';
import { updateBand, type DraftBand } from '../utils/pricingNumbers';
import { focusRow, rowActionProps } from '../components/listActions';
import {
  card,
  control,
  Feedback,
  Field,
  Heading,
  muted,
  Pager,
  row,
  Search,
  useSearch,
} from '../components/commercial/Kit';
import { MeasureField } from '../components/commercial/MeasureField';
import { measureLabels, ProductSelector } from '../components/commercial/ProductSelector';
import { bandProblem } from '../../../api/src/services/pricingBands';
import type {
  Criterion,
  PriceBand,
  ProductOption,
  RuleDetail,
  RuleInput,
  RuleSummary,
} from '../../../api/src/services/pricingRules';

const endpoint = 'pricing/rules';
export function PricingRules({ account }: { account: number }) {
  const [params, go] = useSearchParams();
  const id = params.get('id');
  const editing = !!id || params.has('novo');
  const filters = useSearch(account + ':rules');
  const { q, page, archived } = filters;
  const keys = [...commercialKey(account), 'pricing'];
  const list = useQuery({
    queryKey: [...keys, 'rules', q, page, archived],
    queryFn: ({ signal }) =>
      commercialGet<RuleSummary[]>(
        endpoint + '?' + new URLSearchParams({ q, page: String(page), archived: String(archived) }),
        signal,
      ),
    enabled: !editing,
  });
  const detail = useQuery({
    queryKey: [...keys, 'rule', id],
    queryFn: ({ signal }) => commercialGet<RuleDetail>(endpoint + '/' + encodeURIComponent(id!), signal),
    enabled: !!id,
    gcTime: 0,
  });
  return (
    <section className="min-w-0 space-y-5 text-sm text-slate-900 dark:text-slate-100">
      {editing ? (
        <>
          <header className={row}>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Voltar à lista"
              title="Voltar à lista"
              onClick={() => go({})}
            >
              <ArrowLeft size={18} />
            </Button>
            <h1 className="font-semibold uppercase tracking-widest text-brand-700 dark:text-cyan-300">
              {id ? 'Editar regra' : 'Nova regra'}
            </h1>
          </header>
          {id && <Feedback pending={detail.isLoading} error={detail.error} />}
          {(!id || detail.data) && (
            <RuleEditor
              key={id ?? 'new'}
              account={account}
              source={id ? detail.data : undefined}
              done={(active) => {
                if (active === archived) filters.archive(!active);
                go({}, { replace: true });
              }}
            />
          )}
        </>
      ) : (
        <>
          <Heading title="Regras de precificação">
            <Button onClick={() => go({ novo: '1' })}>Nova regra</Button>
          </Heading>
          <div className={card}>
            <div className={row}>
              <div className="flex-1">
                <Search state={filters} label="Buscar regra" />
              </div>
              <select
                className={control + ' sm:max-w-44'}
                aria-label="Situação"
                value={String(archived)}
                onChange={(e) => filters.archive(e.target.value === 'true')}
              >
                <option value="false">Ativas</option>
                <option value="true">Inativas</option>
              </select>
            </div>
            <Feedback
              pending={list.isLoading}
              error={list.error}
              empty={list.data?.length === 0 ? 'Nenhuma regra encontrada.' : undefined}
            />
            {!!list.data?.length && (
              <table aria-label="Regras de precificação" className="w-full table-fixed text-left text-sm">
                <thead className={muted}>
                  <tr>
                    <th className="p-2">Nome</th>
                    <th className="p-2">Critério</th>
                    <th className="w-24 p-2 text-right">Produtos</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.slice(0, 20).map((r) => (
                    <tr
                      key={r.id}
                      className={'border-t border-slate-200 dark:border-slate-700 ' + focusRow}
                      {...rowActionProps<HTMLTableRowElement>('Abrir regra ' + r.name, () => go({ id: r.id }))}
                    >
                      <td className="break-words px-2 py-3 font-medium">{r.name}</td>
                      <td className="p-2">{measureLabels[r.criterion]}</td>
                      <td className="p-2 text-right">{r.productCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <Pager state={filters} more={(list.data?.length ?? 0) > 20} />
          </div>
        </>
      )}
    </section>
  );
}

function newBand(min: number | null, automaticMin = false): DraftBand {
  return { key: crypto.randomUUID(), min, max: null, factor: 10000, automaticMin };
}
type Rate = ProductOption & { baseCents: number | null };
function RuleEditor({
  account,
  source: initial,
  done,
}: {
  account: number;
  source?: RuleDetail;
  done: (active: boolean) => void;
}) {
  const cache = useQueryClient();
  // Uma reconexão pode atualizar a consulta, mas a versão precisa acompanhar os campos abertos.
  const [source] = useState(initial);
  const [name, setName] = useState(source?.name ?? '');
  const [criterion, setCriterion] = useState<Criterion>(source?.criterion ?? 'population');
  const [active, setActive] = useState(source?.active ?? true);
  const [bands, setBands] = useState<DraftBand[]>(
    () => source?.bands.map((b) => ({ ...b, key: crypto.randomUUID() })) ?? [newBand(0)],
  );
  const [products, setProducts] = useState<Rate[]>(source?.products ?? []);
  const [confirm, setConfirm] = useState(false);
  const money = criterion === 'revenueCents';
  const transfers = active ? products.filter((p) => p.owner && p.owner.id !== source?.id) : [];
  const validBands: PriceBand[] = bands.flatMap(({ min, max, factor }) =>
    min === null || !factor ? [] : [{ min, max, factor }],
  );
  const problem = bandProblem(validBands);
  const save = useMutation({
    mutationFn: async () => {
      const data: RuleInput = {
        version: source?.version ?? 0,
        name,
        criterion,
        bands: validBands,
        active,
        products: products.map((item) => ({
          productId: item.id,
          baseCents: item.baseCents!,
          transferFrom: transfers.includes(item)
            ? { id: item.owner!.id, version: item.owner!.version }
            : undefined,
        })),
      };
      return commercialPost(source ? endpoint + '/' + source.id : endpoint, data, source ? 'PUT' : 'POST');
    },
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: [...commercialKey(account), 'pricing'] });
      done(active);
    },
  });
  function toggle(item: ProductOption) {
    setProducts((prev) =>
      prev.some((p) => p.id === item.id)
        ? prev.filter((p) => p.id !== item.id)
        : [...prev, { ...item, baseCents: null }],
    );
  }
  const last = bands.at(-1)!;
  const max = money ? 999999999999999 : 2147483647;
  const update = (key: string, patch: Partial<DraftBand>) =>
    setBands((prev) => updateBand(prev, key, patch, max));
  return (
    <>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (
            save.isPending ||
            problem ||
            validBands.length !== bands.length ||
            products.some((p) => !p.baseCents)
          )
            return;
          if (transfers.length) setConfirm(true);
          else save.mutate();
        }}
      >
        <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
          <div className={card + ' !space-y-0 grid items-end gap-4 md:grid-cols-[2fr_1fr_auto]'}>
            <Field label="Nome">
              <input
                className={control}
                maxLength={180}
                required
                pattern=".*\S.*"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field label="Critério">
              <select
                className={control}
                value={criterion}
                onChange={(e) => {
                  const next = e.target.value as Criterion;
                  if ((next === 'revenueCents') !== money) {
                    if (
                      (bands.length > 1 || last.min || last.max !== null || last.factor !== 10000) &&
                      !window.confirm('A unidade de cálculo vai mudar. Reiniciar as faixas?')
                    )
                      return;
                    setBands([newBand(0)]);
                  }
                  setCriterion(next);
                }}
              >
                {Object.entries(measureLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <label className="flex min-h-10 items-center gap-2">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
              Ativa
            </label>
          </div>
          <div className="grid items-start gap-4 xl:grid-cols-2">
            <div className={card}>
              <div className={row + ' justify-between'}>
                <h2 className="font-semibold">Faixas</h2>
                <Button
                  type="button"
                  variant="secondary"
                  icon={<Plus size={16} />}
                  disabled={bands.length >= 100 || last.max === max}
                  onClick={() => setBands([...bands, newBand(last.max === null ? null : last.max + 1, true)])}
                >
                  Adicionar faixa
                </Button>
              </div>
              {bands.map((b, i) => (
                <div
                  key={b.key}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(5rem,0.7fr)_auto] items-end gap-2"
                >
                  <MeasureField
                    hideLabel={i > 0}
                    description={'Faixa ' + (i + 1)}
                    label={money ? 'De (R$)' : 'De'}
                    required
                    value={b.min}
                    digits={money ? 2 : 0}
                    change={(min) => update(b.key, { min })}
                  />
                  <MeasureField
                    hideLabel={i > 0}
                    description={'Faixa ' + (i + 1)}
                    label={money ? 'Até (R$)' : 'Até'}
                    required={i < bands.length - 1}
                    value={b.max}
                    digits={money ? 2 : 0}
                    change={(max) => update(b.key, { max })}
                  />
                  <MeasureField
                    hideLabel={i > 0}
                    description={'Faixa ' + (i + 1)}
                    label="Fator"
                    required
                    positive
                    digits={4}
                    max={1000000}
                    value={b.factor}
                    change={(factor) => update(b.key, { factor })}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={'Remover faixa ' + (i + 1)}
                    title="Remover faixa"
                    disabled={bands.length === 1}
                    onClick={() => setBands(bands.filter((item) => item.key !== b.key))}
                  >
                    <Trash2 size={16} />
                  </Button>
                </div>
              ))}
              {problem ? (
                <p role="alert">{problem}</p>
              ) : (
                <p className={muted}>Deixe o último limite em branco para uma faixa sem máximo.</p>
              )}
            </div>
            <div className={card}>
              <ProductSelector account={account} settings selected={products} toggle={toggle} />
              {products.map((item, i) => (
                <div key={item.id} className="grid grid-cols-[minmax(0,1fr)_10rem_auto] items-end gap-2">
                  <span className="self-center break-words">
                    {item.name}
                    {item.archived && ' (arquivado)'}
                  </span>
                  <MeasureField
                    hideLabel={i > 0}
                    description={item.name}
                    label="Preço base (R$)"
                    digits={2}
                    required
                    positive
                    max={99999999999}
                    value={item.baseCents}
                    change={(baseCents) =>
                      setProducts((prev) => prev.map((p) => (p.id === item.id ? { ...p, baseCents } : p)))
                    }
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    title="Remover produto"
                    aria-label={'Remover ' + item.name}
                    onClick={() => toggle(item)}
                  >
                    <Trash2 size={16} />
                  </Button>
                </div>
              ))}
            </div>
          </div>
          <Feedback error={save.error} />
          <div className={row + ' justify-end'}>
            <Button type="submit" disabled={!!problem}>
              {save.isPending ? 'Salvando…' : 'Salvar'}
            </Button>
          </div>
        </fieldset>
      </form>
      <ConfirmDialog
        open={confirm}
        title="Transferir produtos?"
        variant="default"
        confirmLabel="Transferir e salvar"
        message={
          transfers.map((p) => p.name + ' pertence a ' + p.owner!.name + '.').join(' ') +
          ' Ao salvar, os produtos passarão para esta regra.'
        }
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          save.mutate();
        }}
      />
    </>
  );
}
