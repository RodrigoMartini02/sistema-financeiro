import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CustomerPicker } from '../CustomerPicker';
import { customerKeys, historyFor, bidLabel, type Customer } from '../../services/customers';
import type { StudioWriting } from './studio';

type Props = {
  account: number;
  model: StudioWriting;
  customer?: Customer;
  onCustomer: (id?: string) => void;
  onNotice: (id: number | null) => void;
  onDetails: (patch: Partial<StudioWriting>) => void;
};
export function CustomerFields({ account, model, customer, onCustomer, onNotice, onDetails }: Props) {
  const [page, setPage] = useState(0);
  const { data, error } = useQuery({
    queryKey: [...customerKeys(account), 'history', customer?.id, page],
    queryFn: ({ signal }) => historyFor(customer!.id, page, signal),
    enabled: !!customer,
  });
  const profile = customer?.profile;
  return (
    <>
      <CustomerPicker
        account={account}
        disabled={!!model.requirementId || !!model.noticeId}
        label={model.kind === 'template' ? 'Cliente para prévia' : 'Cliente'}
        id={customer?.id ?? model.customerId}
        onChange={(v) => onCustomer(v || undefined)}
      />
      {model.noticeId && (
        <a
          className="underline"
          href={'/licitacoes/app/clientes?edital=' + model.noticeId}
          target="_blank"
          rel="noreferrer"
        >
          Conferir vínculo do edital
        </a>
      )}
      {error && <p role="alert">{error.message}</p>}
      {profile && (
        <>
          {!!profile.departments.length && (
            <label>
              Setor
              <select
                value={model.department ?? ''}
                onChange={(event) =>
                  onDetails({ department: event.target.value || undefined, contactId: undefined })
                }
              >
                <option value="">Selecionar setor</option>
                {profile.departments.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          )}
          {!!profile.contacts.length && (
            <label>
              Contato
              <select
                value={model.contactId ?? ''}
                onChange={(event) => onDetails({ contactId: event.target.value || undefined })}
              >
                <option value="">Selecionar contato</option>
                {profile.contacts
                  .filter((c) => !model.department || !c.department || c.department === model.department)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.role}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {!model.requirementId && (
            <label>
              Editais do cliente
              <select
                value={model.noticeId ?? ''}
                onChange={(event) => onNotice(Number(event.target.value) || null)}
              >
                <option value="">Sem edital</option>
                {model.noticeId && !data?.bids.slice(0, 20).some((x) => x.id === model.noticeId) && (
                  <option value={model.noticeId}>Edital selecionado</option>
                )}
                {data?.bids.slice(0, 20).map((item) => (
                  <option key={item.id} value={item.id}>
                    {bidLabel(item)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!model.requirementId && (page > 0 || (data?.bids.length ?? 0) > 20) && (
            <div>
              <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>
                Anteriores
              </button>
              <button type="button" disabled={(data?.bids.length ?? 0) <= 20} onClick={() => setPage(page + 1)}>
                Próximos
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
