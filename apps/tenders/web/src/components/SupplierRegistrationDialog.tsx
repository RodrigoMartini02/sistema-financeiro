import { useState } from 'react';
import { Dialog } from '@ui/components/dialog';
import { Field, Select } from '@ui/components/form';
import { formatCep, formatCnpj } from '@ui/utils/brazilDocuments';
import { useCompanyProfile } from '../hooks/useCompanyProfile';
import { useVaultPeople } from '../hooks/useVault';
import { DocumentationFilesTab } from './DocumentationFilesTab';
import { LoadError, LoadingBlock } from './LoadStates';

export function SupplierRegistrationDialog({ onClose }: { onClose: () => void }) {
  const profile = useCompanyProfile();
  const people = useVaultPeople(true);
  const [selectedId, setSelectedId] = useState<string>();
  const company = profile.data?.company;
  const representatives = people.data?.items.filter(({ roles }) => roles.includes('REPRESENTANTE_LEGAL') || roles.includes('PROCURADOR')) ?? [];
  const representativeId = selectedId ?? (representatives.length === 1 ? String(representatives[0]?.id) : '');
  const representative = representatives.find(({ id }) => String(id) === representativeId);
  const address = company && [company.street, company.number, company.complement, company.district,
    [company.city, company.state].filter(Boolean).join('/'), company.zipCode && formatCep(company.zipCode)].filter(Boolean).join(', ');

  return <Dialog portal open title="Ficha Cadastral do Fornecedor" size="xl" onClose={onClose}>
    <div className="grid min-w-0 gap-4">
      {profile.isPending && <LoadingBlock label="Carregando dados da empresa…" />}
      {profile.error && <LoadError message={profile.error.message} onRetry={() => void profile.refetch()} retrying={profile.isFetching} />}
      {company && <dl className="grid gap-2 break-words text-sm sm:grid-cols-2">
        <div><dt className="text-slate-500">Razão social</dt><dd>{company.legalName || '—'}</dd></div>
        <div><dt className="text-slate-500">CNPJ</dt><dd>{company.document ? formatCnpj(company.document) : '—'}</dd></div>
        <div><dt className="text-slate-500">E-mail</dt><dd>{company.email || '—'}</dd></div>
        <div><dt className="text-slate-500">Telefone</dt><dd>{company.phone || '—'}</dd></div>
        <div className="sm:col-span-2"><dt className="text-slate-500">Endereço</dt><dd>{address || '—'}</dd></div>
      </dl>}
      {people.error && <LoadError message={people.error.message} onRetry={() => void people.refetch()} retrying={people.isFetching} />}
      {representatives.length > 0 && <Field label="Representante">
        <Select aria-label="Representante" value={representativeId} onChange={(event) => setSelectedId(event.target.value)}>
          <option value="">Selecione</option>
          {representatives.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </Select>
      </Field>}
      {representative && <div className="break-words text-sm">
        {[representative.email, representative.phone].filter(Boolean).join(' · ') || 'Contato do representante não informado.'}
      </div>}
      <DocumentationFilesTab section="supplier" />
    </div>
  </Dialog>;
}
