import { useState } from 'react';
import type { Product, ProductInput, ProductProfile } from '../services/commercial';
import {
  billingNames,
  serviceNames,
  CatalogList,
  Picker,
  SaveBar,
  useCatalogSave,
} from '../components/commercial/Catalog';
import { card, control, Field, grid, muted, Workspace } from '../components/commercial/Kit';

const initial: ProductInput = {
  name: '',
  code: '',
  archived: false,
  revision: 0,
  materialIds: [],
  profile: {
    category: '',
    unit: 'Mês',
    billing: 'monthly',
    service: 'other',
    included: false,
    features: [],
    description: '',
    technical: '',
    relatedIds: [],
  },
};
function ProductForm({ account, item, close }: { account: number; item?: Product; close: () => void }) {
  const [form, set] = useState<ProductInput>(() => {
    if (!item) return initial;
    const { id, ...input } = item;
    return input;
  });
  const [features, setFeatures] = useState(form.profile.features.join('\n'));
  const save = useCatalogSave(account, 'products', item?.id, close);
  const p = form.profile;
  const patch = (changes: Partial<ProductProfile>) => set({ ...form, profile: { ...p, ...changes } });
  function submit(archived = false) {
    save.mutate({
      ...form,
      archived,
      profile: {
        ...p,
        features: features
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
      },
    });
  }
  return (
    <form
      className={card}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <fieldset disabled={save.isPending || form.archived} className="min-w-0 space-y-4">
        <div className={grid}>
          <Field label="Código">
            <input
              required
              maxLength={40}
              className={control}
              value={form.code}
              onChange={(e) => set({ ...form, code: e.target.value })}
            />
          </Field>
          <Field label="Nome">
            <input
              required
              maxLength={180}
              className={control}
              value={form.name}
              onChange={(e) => set({ ...form, name: e.target.value })}
            />
          </Field>
          <Field label="Categoria">
            <input
              required
              maxLength={180}
              className={control}
              value={p.category}
              onChange={(e) => patch({ category: e.target.value })}
            />
          </Field>
          <Field label="Cobrança">
            <select
              className={control}
              value={p.billing}
              onChange={(e) => {
                const billing = e.target.value as ProductProfile['billing'];
                patch({
                  billing,
                  unit: { monthly: 'Mês', hour: 'Hora', production: 'Página', once: 'Serviço' }[billing],
                });
              }}
            >
              {Object.entries(billingNames).map(([id, name]) => (
                <option value={id} key={id}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Unidade">
            <input
              className={control}
              required
              maxLength={40}
              value={p.unit}
              onChange={(e) => patch({ unit: e.target.value })}
            />
          </Field>
          {p.billing !== 'monthly' && (
            <Field label="Tipo de serviço">
              <select
                className={control}
                value={p.service}
                onChange={(e) => patch({ service: e.target.value as ProductProfile['service'] })}
              >
                {Object.entries(serviceNames).map(([id, name]) => (
                  <option value={id} key={id}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={p.included} onChange={(e) => patch({ included: e.target.checked })} />
          Incluso sem custo adicional ou já rateado
        </label>
        <div className="grid gap-4 lg:grid-cols-2">
          <Field label="Descrição comercial">
            <textarea
              rows={4}
              maxLength={6000}
              className={control}
              value={p.description}
              onChange={(e) => patch({ description: e.target.value })}
            />
          </Field>
          <Field label="Descrição técnica">
            <textarea
              rows={4}
              maxLength={12000}
              className={control}
              value={p.technical}
              onChange={(e) => patch({ technical: e.target.value })}
            />
          </Field>
          <Field wide label="Funcionalidades, uma por linha">
            <textarea rows={4} className={control} value={features} onChange={(e) => setFeatures(e.target.value)} />
          </Field>
          <Picker
            account={account}
            kind="products"
            label="Produtos relacionados"
            exclude={item ? [item.id] : []}
            ids={p.relatedIds}
            onChange={(relatedIds) => patch({ relatedIds })}
          />
          <Picker
            account={account}
            kind="materials"
            label="Materiais comerciais"
            ids={form.materialIds}
            onChange={(materialIds) => set({ ...form, materialIds })}
          />
        </div>
      </fieldset>
      <SaveBar
        archived={form.archived}
        busy={save.isPending}
        onArchive={item ? () => submit(!form.archived) : undefined}
        error={save.error}
      />
    </form>
  );
}
export default function ProductsScreen() {
  return (
    <Workspace>
      {(account) => (
        <CatalogList
          kind="products"
          account={account}
          title="Produtos e serviços"
          action="Cadastrar produto ou serviço"
          form={(item, close) => <ProductForm {...{ account, item, close }} />}
          summary={(item) => (
            <p className={muted}>
              {item.code} · {item.profile.category} · {billingNames[item.profile.billing]} · {item.profile.unit}
              {item.profile.included ? ' · Incluso' : ''} ·{' '}
              {item.materialIds.length === 1 ? '1 material' : item.materialIds.length + ' materiais'}
            </p>
          )}
        />
      )}
    </Workspace>
  );
}
