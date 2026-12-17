import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@ui/components/button';
import { commercialKey, commercialPost } from '../../services/commercial';
import type { Customer } from '../../services/customers';
import type { Criterion, Measures, ProductOption, Suggestion } from '../../../../api/src/services/pricingRules';
import type { QuoteDetail } from './QuoteList';
import { localized, type useProposalItems } from '../ProposalItemsGrid';
import { Feedback, row } from './Kit';
import { MeasureField } from './MeasureField';
import { measureLabels, ProductSelector } from './ProductSelector';
import { currency } from './Pricing';

type Options = {
  account: number;
  customerId: string;
  profile?: Customer['profile'];
  saved?: QuoteDetail['snapshot']['pricing'];
  editor: ReturnType<typeof useProposalItems>;
  markChanged: () => void;
};
type Edits = Partial<Record<Criterion, number | null>>;

function criteria(products: ProductOption[]) {
  return [...new Set(products.flatMap((p) => (p.owner ? [p.owner.criterion] : [])))];
}

function applicableEdits(edits: Edits, products: ProductOption[]): Edits {
  const kept: Edits = {};
  for (const key of criteria(products)) {
    if (key in edits) kept[key] = edits[key];
  }
  return kept;
}

// O rascunho reaberto conserva os dados da revisão até o vendedor editar o cálculo.
export function useQuotePricing({ account, customerId, profile, saved, editor, markChanged }: Options) {
  const [selected, setSelected] = useState<ProductOption[]>(saved?.products ?? []);
  const [edits, setEdits] = useState<Edits>(() =>
    saved ? Object.fromEntries(criteria(saved.products).map((key) => [key, saved.measures[key] ?? null])) : {},
  );
  const [frozen, setFrozen] = useState(!!saved);
  const [refresh, setRefresh] = useState(0);
  const { lines, setLines } = editor;
  const first = lines[0];
  // A linha de destino é identificada pela chave, nunca pela posição após uma exclusão.
  const [target, setTarget] = useState(first?.key);
  const [manual, setManual] = useState(saved?.manual ?? !!(first?.unitPrice || first?.total));
  const automatic = !manual && !!first && target === first.key;
  const fields = criteria(selected);
  const measures: Measures = {};
  for (const key of fields) {
    const value = key in edits ? edits[key] : profile?.[key];
    if (value != null) measures[key] = value;
  }
  const productIds = selected.map((p) => p.id);
  const hasSelection = productIds.length > 0;
  const request = { productIds, measures };
  const query = useQuery({
    queryKey: [...commercialKey(account), 'pricing', 'suggest', customerId, request, refresh],
    queryFn: ({ signal }) => commercialPost<Suggestion>('pricing/suggest', request, 'POST', signal),
    enabled: hasSelection && !frozen && (!customerId || !!profile),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const result = frozen ? saved : query.isFetching || query.error ? undefined : query.data;
  // Se uma regra mudou de critério, atualize os campos e consulte com a nova medida.
  const changedRules =
    !!result &&
    result.products.some(
      (p, i) =>
        p.archived !== selected[i]?.archived ||
        p.name !== selected[i]?.name ||
        p.owner?.id !== selected[i]?.owner?.id ||
        p.owner?.version !== selected[i]?.owner?.version,
    );
  useEffect(() => {
    if (changedRules && result) {
      setSelected(result.products);
      setEdits((prev) => applicableEdits(prev, result.products));
    }
  }, [changedRules, result]);
  const suggestion = changedRules || !hasSelection ? undefined : result;
  const amount = suggestion?.unitCents;
  const unit = amount == null ? '' : localized((amount / 100).toFixed(2));
  useEffect(() => {
    if (!automatic || !hasSelection || frozen) return;
    setLines((rows) =>
      rows.map((line, index) =>
        index === 0 && line.key === target && line.basis === 'price' && line.unitPrice !== unit
          ? { ...line, unitPrice: unit, total: '' }
          : line,
      ),
    );
  }, [automatic, hasSelection, frozen, unit, setLines, target]);

  function resetCustomer() {
    setEdits({});
    setFrozen(false);
  }
  function toggle(item: ProductOption) {
    markChanged();
    setFrozen(false);
    const next = selected.some((p) => p.id === item.id)
      ? selected.filter((p) => p.id !== item.id)
      : [...selected, item];
    setSelected(next);
    setEdits((prev) => applicableEdits(prev, next));
    if (!next.length && automatic)
      setLines((rows) =>
        rows.map((line) => (line.key === target ? { ...line, unitPrice: '', total: '' } : line)),
      );
  }
  function negotiate(key: string) {
    if (key === target) setManual(true);
  }
  function accept() {
    if (!first || !unit) return;
    markChanged();
    setTarget(first.key);
    setManual(false);
    setLines((rows) =>
      rows.map((line) =>
        line.key === first.key ? { ...line, unitPrice: unit, total: '', basis: 'price' } : line,
      ),
    );
  }
  function review() {
    setFrozen(false);
    setManual(true);
    setRefresh((n) => n + 1);
  }
  const input = suggestion
    ? {
        productIds,
        measures: suggestion.measures,
        reference: suggestion.reference,
        manual: !automatic || amount === null,
      }
    : undefined;
  const current = editor.calculations[0];
  const actual = current && 'line' in current ? current.line : undefined;
  const applying = automatic && !frozen && amount != null && first?.unitPrice !== unit;
  return {
    resetCustomer,
    negotiate,
    review,
    input,
    pending: hasSelection && (!suggestion || applying),
    selector: <ProductSelector account={account} selected={selected} toggle={toggle} />,
    details: hasSelection && (
      <div className="space-y-3">
        <div className={row + ' items-end'}>
          {fields.map((key) => (
            <div key={customerId + key} className="w-56">
              <MeasureField
                label={measureLabels[key]}
                digits={key === 'revenueCents' ? 2 : 0}
                value={measures[key]}
                change={(value) => {
                  markChanged();
                  setFrozen(false);
                  setEdits((prev) => ({ ...prev, [key]: value }));
                }}
              />
            </div>
          ))}
          <Feedback pending={!suggestion && query.isFetching} error={query.error} />
          {query.error && (
            <Button type="button" variant="secondary" onClick={() => void query.refetch()}>
              Tentar novamente
            </Button>
          )}
          {amount != null && !automatic && first && (
            <>
              {actual && (
                <span>
                  {actual.basis === 'total' ? 'Total atual' : 'Unitário atual'} R${' '}
                  {localized(actual.basis === 'total' ? actual.total : actual.unitPrice) || '—'}
                </span>
              )}
              <Button type="button" variant="secondary" onClick={accept}>
                Usar unitário de {currency(amount)}
              </Button>
            </>
          )}
        </div>
        {suggestion?.products.some((p) => p.problem) && (
          <div role="status" className="text-sm text-amber-900 dark:text-amber-200">
            {suggestion.products
              .filter((p) => p.problem)
              .map((p) => (
                <p key={p.id}>
                  {p.name} — {p.problem}
                </p>
              ))}
            <p>Você pode preencher o valor manualmente.</p>
          </div>
        )}
      </div>
    ),
  };
}
