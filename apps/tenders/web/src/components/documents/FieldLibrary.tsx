import { useState } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { catalog, configurable, groups } from './variables';
import { type StudioSettings } from './studio';

type Field = StudioSettings['fields'][number];
export function FieldLibrary({
  settings,
  save,
}: {
  settings: StudioSettings;
  save: (settings: StudioSettings) => Promise<void>;
}) {
  const [fields, setFields] = useState(settings.fields);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const all = catalog({ ...settings, fields });
  const edit = (field: Field) => {
    setSaved(false);
    setFields((old) => [...old.filter((f) => f.key !== field.key), field]);
  };
  const custom = fields.filter((f) => f.key.startsWith('custom.'));
  return (
    <form
      className="ds-fields"
      onChange={() => setSaved(false)}
      onSubmit={async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
          await save({ ...settings, fields });
          setSaved(true);
        } catch {
          setSaved(false);
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="ds-row">
        <label className="ds-search">
          <Search size={16} />
          <input placeholder="Buscar variável" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <button
          type="button"
          onClick={() => {
            setSearch('');
            edit({ key: 'custom.' + crypto.randomUUID(), label: '', value: '', required: true });
          }}
        >
          <Plus size={16} />
          Nova variável
        </button>
        <button className="primary" disabled={saving}>
          {saving ? 'Salvando…' : saved ? 'Salvo' : 'Salvar variáveis'}
        </button>
      </div>
      <div className="ds-card">
        <h3>Personalizadas</h3>
        <p>
          O valor padrão pode ser alterado em cada documento. Os campos obrigatórios impedem a emissão se estiverem vazios.
        </p>
        {custom.map((field) => (
          <div className="ds-row" key={field.key}>
            <label>
              Nome
              <input
                required
                maxLength={80}
                value={field.label}
                onChange={(e) => setFields(fields.map((f) => (f === field ? { ...f, label: e.target.value } : f)))}
              />
            </label>
            <label>
              Valor padrão
              <input
                maxLength={4000}
                value={field.value}
                onChange={(e) => setFields(fields.map((f) => (f === field ? { ...f, value: e.target.value } : f)))}
              />
            </label>
            <label className="ds-check">
              <input
                type="checkbox"
                checked={field.required}
                onChange={(e) => setFields(fields.map((f) => (f === field ? { ...f, required: e.target.checked } : f)))}
              />
              Obrigatória
            </label>
            <button
              type="button"
              aria-label="Excluir variável"
              onClick={() => {
                if (window.confirm('Remover a variável? Modelos que a utilizam precisarão de revisão.')) {
                  setSaved(false);
                  setFields(fields.filter((f) => f !== field));
                }
              }}
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
      </div>
      <div className="ds-card">
        <h3>Dados complementares da empresa</h3>
        <div className="ds-field-grid">
          {all
            .filter((f) => configurable(f.key) && !f.key.startsWith('custom.'))
            .map((f) => (
              <label key={f.key}>
                {f.label}
                <input maxLength={180} value={f.value} onChange={(e) => edit({ ...f, value: e.target.value })} />
              </label>
            ))}
        </div>
      </div>
      <div className="ds-field-grid">
        {Object.entries(groups).map(([key, label]) => {
          const entries = all.filter(
            (f) =>
              f.key.startsWith(key + '.') &&
              !configurable(f.key) &&
              (label + ' ' + f.label).toLowerCase().includes(search.toLowerCase()),
          );
          return entries.length ? (
            <section className="ds-card" key={key}>
              <h3>{label}</h3>
              {entries.map((f) => (
                <div className="ds-key" key={f.key}>
                  {f.label}
                  <code>{f.key}</code>
                </div>
              ))}
            </section>
          ) : null;
        })}
      </div>
    </form>
  );
}
