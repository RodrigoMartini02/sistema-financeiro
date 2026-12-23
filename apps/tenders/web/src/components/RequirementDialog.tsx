import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Input, Select } from '@ui/components/form';
import { DOCUMENT_PAGE_NAMES, findDocumentType } from '../../../api/src/domains';
import type { ChecklistItem } from '../../../api/src/services/preparationRules';
import type { SuggestedDocumentType } from '../../../api/src/services/proposalAnalysisTypes';
import type { PreparationCommand } from '../../../api/src/services/preparations';
import { useVaultPeople } from '../hooks/useVault';
import type { DocumentTypeInfo } from '../types';
import { attachableTypes } from '../utils/vault';
import { typeCreationLink } from '../utils/documentTabs';

const OTHER_CATEGORIES = ['Garantias', 'Obrigações complementares', 'Obrigações futuras'];
const PAGE_CATEGORIES = [DOCUMENT_PAGE_NAMES.proposta, DOCUMENT_PAGE_NAMES.habilitacao, DOCUMENT_PAGE_NAMES.declaracoes];

/** Inclui ou revisa uma exigência: só vincula tipos que a conta já tem; o que falta, a análise aponta para criar. */
export function RequirementDialog({
  item,
  missingType,
  noticeId,
  types,
  save,
  close,
  busy,
  error,
}: {
  item?: ChecklistItem;
  missingType?: SuggestedDocumentType;
  noticeId: number;
  types: readonly DocumentTypeInfo[] | undefined;
  save: (fields: NonNullable<PreparationCommand['fields']>) => void;
  close: () => void;
  busy: boolean;
  error?: string;
}) {
  const people = useVaultPeople(true);
  const [type, setType] = useState(item?.type && findDocumentType(types, item.type) ? item.type : '');
  const chosen = findDocumentType(types, type);
  const [category, setCategory] = useState(item?.category ?? DOCUMENT_PAGE_NAMES.habilitacao);
  const options = attachableTypes(types).filter((entry) => entry.id !== item?.type || !entry.archived);
  const current = item?.type ? findDocumentType(types, item.type) : undefined;
  const categories = [...new Set([...PAGE_CATEGORIES, ...OTHER_CATEGORIES, category])];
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
            category: chosen && chosen.page !== 'orcamento' ? DOCUMENT_PAGE_NAMES[chosen.page] : category,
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
          Tipo de documento
          <Select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Conferência manual com observação</option>
            {current?.archived && <option value={current.id}>{current.name} (arquivado)</option>}
            {options.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {DOCUMENT_PAGE_NAMES[t.page]}
              </option>
            ))}
          </Select>
        </label>
        <label>
          Grupo
          <Select value={chosen && chosen.page !== 'orcamento' ? DOCUMENT_PAGE_NAMES[chosen.page] : category}
            disabled={!!chosen} onChange={(e) => setCategory(e.target.value)}>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </label>
        {missingType && !type && (
          <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900 sm:col-span-2 dark:bg-amber-950 dark:text-amber-200">
            A análise sugere o tipo «{missingType.name}» ({DOCUMENT_PAGE_NAMES[missingType.page]}), que a conta ainda não tem.{' '}
            <Link className="font-semibold underline" to={typeCreationLink(noticeId, missingType.name, missingType.page)}>Criar tipo</Link>
            {' '}e depois vincule aqui.
          </p>
        )}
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
