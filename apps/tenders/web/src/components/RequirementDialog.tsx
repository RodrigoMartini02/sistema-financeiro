import { useState } from 'react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Input, Select } from '@ui/components/form';
import { DOCUMENT_TYPES } from '../../../api/src/domains';
import type { ChecklistItem } from '../../../api/src/services/preparationRules';
import type { PreparationCommand } from '../../../api/src/services/preparations';
import { useVaultPeople } from '../hooks/useVault';

const categories = [
  'Habilitação jurídica',
  'Regularidade fiscal e trabalhista',
  'Qualificação econômico-financeira',
  'Qualificação técnica',
  'Declarações',
  'Proposta comercial',
  'Garantias',
  'Obrigações complementares',
  'Obrigações futuras',
];
export function RequirementDialog({
  item,
  save,
  close,
  busy,
  error,
}: {
  item?: ChecklistItem;
  save: (fields: NonNullable<PreparationCommand['fields']>) => void;
  close: () => void;
  busy: boolean;
  error?: string;
}) {
  const people = useVaultPeople(true);
  const [type, setType] = useState(item?.type ?? '');
  return (
    <Dialog portal open centered title={item ? 'Revisar exigência' : 'Incluir exigência'} size="lg" onClose={close}>
      <form
        className="grid gap-3 text-sm sm:grid-cols-2 [&_label]:grid [&_label]:min-w-0 [&_label]:gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const get = (key: string) => String(form.get(key) ?? '');
          save({
            label: get('label'),
            type: type || null,
            category: get('category'),
            reference: get('reference'),
            condition: get('condition'),
            notes: get('notes'),
            phase: get('phase'),
            lot: get('lot'),
            due: get('due'),
            maxAgeDays: Number(get('age')) || null,
            scope: get('scope') as ChecklistItem['scope'],
            signature: form.has('signature'),
            anonymous: form.has('anonymous'),
            officialModel: get('model'),
            personId: Number(get('person')) || null,
            year: Number(get('year')) || null,
          });
        }}
      >
        <label className="sm:col-span-2">
          Exigência
          <Input required name="label" defaultValue={item?.label} maxLength={280} />
        </label>
        <label>
          Categoria
          <Select name="category" defaultValue={item?.category}>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </label>
        <label>
          Tipo documental
          <Select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Conferência manual com observação</option>
            {DOCUMENT_TYPES.filter((t) => !t.legacy || t.id === type).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Aplicabilidade
          <Select name="scope" defaultValue={item?.scope ?? 'current'}>
            <option value="current">Fase atual</option>
            <option value="evaluate">A avaliar</option>
            <option value="future">Exigência futura</option>
            <option value="excluded">Não aplicável</option>
          </Select>
        </label>
        <label>
          Referência
          <Input name="reference" defaultValue={item?.reference} maxLength={280} placeholder="Cláusula ou anexo" />
        </label>
        <label>
          Condição
          <Input name="condition" defaultValue={item?.condition} maxLength={450} />
        </label>
        <label>
          Fase
          <Input name="phase" defaultValue={item?.phase} maxLength={120} />
        </label>
        <label>
          Data de referência
          <Input name="due" type="date" defaultValue={item?.due} />
        </label>
        <label>
          Prazo máximo de emissão em dias
          <Input name="age" type="number" min={1} max={3650} defaultValue={item?.maxAgeDays ?? ''} />
        </label>
        <label>
          Lote
          <Input name="lot" defaultValue={item?.lot} maxLength={100} />
        </label>
        <label>
          Pessoa ou representante
          <Select name="person" defaultValue={item?.personId ?? ''}>
            <option value="">Selecionar quando aplicável</option>
            {people.data?.items.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Exercício contábil
          <Input name="year" type="number" min={1900} max={2199} defaultValue={item?.year ?? ''} />
        </label>
        <label>
          Modelo oficial
          <Input name="model" maxLength={180} defaultValue={item?.officialModel} />
        </label>
        <label className="grid-cols-[auto_1fr]">
          <input type="checkbox" name="signature" defaultChecked={item?.signature} /> Exige assinatura
        </label>
        <label className="grid-cols-[auto_1fr]">
          <input type="checkbox" name="anonymous" defaultChecked={item?.anonymous} /> Veda identificação
        </label>
        <label className="sm:col-span-2">
          Observações ou justificativa
          <textarea
            className="rounded-md border bg-transparent p-2 dark:border-slate-600"
            name="notes"
            maxLength={2000}
            defaultValue={item?.notes}
          />
        </label>
        {error && (
          <p role="alert" className="text-red-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button type="button" variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button type="submit" disabled={busy}>
            Salvar exigência
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
