import { useState, type FormEvent } from 'react';
import { Paperclip, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, Select } from '@ui/components/form';
import { useConfirm } from '@ui/context/ConfirmContext';
import { formatCpf, isValidCpf, onlyDigits } from '@ui/utils/brazilDocuments';
import {
  COMPANY_PARTNER_ROLES, isCompanyPartnerRole, type CompanyPartnerRole,
} from '../../../../api/src/domains';
import { useCreateVaultPerson, useUpdateVaultPerson, useVaultPeople } from '../../hooks/useVault';
import type { VaultPerson } from '../../types';
import { CompactTable } from '../ListView';
import { LoadError, LoadingBlock } from '../LoadStates';
import { profileError } from './CompanyDetailsDialogs';
import { ProfilePersonDocumentsDialog } from './ProfilePersonDocumentsDialog';
import { UserAvatar } from './UserAvatar';

const qualifications: Record<CompanyPartnerRole, string> = {
  SOCIO: 'Sócio', SOCIO_ADMINISTRADOR: 'Sócio-administrador',
};

function qualification(person: VaultPerson): CompanyPartnerRole {
  return person.roles.includes('SOCIO_ADMINISTRADOR') ? 'SOCIO_ADMINISTRADOR' : 'SOCIO';
}

function maskedCpf(cpf: string): string {
  const digits = onlyDigits(cpf);
  return digits.length === 11 ? `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**` : '—';
}

export function CompanyPartners() {
  const people = useVaultPeople(true);
  const update = useUpdateVaultPerson();
  const confirm = useConfirm();
  const [editor, setEditor] = useState<VaultPerson | 'new' | null>(null);
  const [documentPerson, setDocumentPerson] = useState<VaultPerson | null>(null);
  const all = people.data?.items ?? [];
  const partners = all.filter((person) => person.roles.some(isCompanyPartnerRole));
  const candidates = all.filter((person) => !person.roles.some(isCompanyPartnerRole));
  const canCreate = people.data !== undefined && all.length < people.data.limit;

  async function remove(person: VaultPerson) {
    if (await confirm({
      title: 'Retirar do quadro societário?',
      message: `${person.name} continuará disponível em Dependentes, com a mesma ficha e os documentos.`,
      confirmLabel: 'Retirar do quadro',
      variant: 'danger',
    })) update.mutate({ id: person.id, changes: { partnerRole: null } });
  }

  return <section aria-label="Quadro societário" className="grid min-w-0 gap-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-medium">
        <Users size={17} className="text-brand-700 dark:text-brand-300" aria-hidden="true" /> Quadro societário
      </h2>
      <Button type="button" size="sm" variant="secondary" disabled={!canCreate && candidates.length === 0}
        icon={<Plus size={15} aria-hidden="true" />} onClick={() => setEditor('new')}>Adicionar sócio</Button>
    </div>
    {people.isPending && <LoadingBlock label="Carregando o quadro societário…" />}
    {people.isError && <LoadError message={people.error.message} retrying={people.isFetching} onRetry={() => void people.refetch()} />}
    {update.error && <p role="alert" className={profileError}>{update.error.message}</p>}
    {people.data && partners.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">Nenhum sócio cadastrado.</p>}
    {partners.length > 0 && <div className="tenders-profile-table tenders-profile-partners">
      <CompactTable label="Quadro societário" items={partners} getKey={(person) => person.id}
        rowAction={{ label: (person) => 'Editar ' + person.name, run: setEditor }}
        columns={[
          { key: 'name', label: 'Sócio', render: (person) => <div className="flex min-w-0 items-center gap-2">
            <UserAvatar name={person.name} photoUrl={null} size={28} />
            <span className="break-words">{person.name}</span>
          </div> },
          { key: 'cpf', label: 'CPF', render: (person) => maskedCpf(person.cpf) },
          { key: 'role', label: 'Qualificação', render: (person) => qualifications[qualification(person)] },
          { key: 'docs', label: 'Documentos', render: (person) => <Button type="button" size="sm" variant="ghost"
            icon={<Paperclip size={14} aria-hidden="true" />} onClick={() => setDocumentPerson(person)}
            aria-label={'Documentos de ' + person.name}>
            {person.documentCount === 0 ? 'Anexar' : `${person.documentCount} ${person.documentCount === 1 ? 'arquivo' : 'arquivos'}`}
          </Button> },
          { key: 'actions', label: 'Ações', render: (person) => <div className="flex gap-1">
            <Button type="button" size="sm" variant="ghost" aria-label={'Editar ' + person.name}
              icon={<Pencil size={15} aria-hidden="true" />} onClick={() => setEditor(person)} />
            <Button type="button" size="sm" variant="ghost" aria-label={'Retirar ' + person.name + ' do quadro'}
              disabled={update.isPending} icon={<Trash2 size={15} aria-hidden="true" />} onClick={() => void remove(person)} />
          </div> },
        ]} />
    </div>}
    {editor && <CompanyPartnerEditor person={editor === 'new' ? undefined : editor} candidates={candidates}
      canCreate={canCreate} onClose={() => setEditor(null)} />}
    {documentPerson && <ProfilePersonDocumentsDialog person={documentPerson} onClose={() => setDocumentPerson(null)} />}
  </section>;
}

function CompanyPartnerEditor({ person, candidates, canCreate, onClose }: {
  person?: VaultPerson;
  candidates: readonly VaultPerson[];
  canCreate: boolean;
  onClose: () => void;
}) {
  const create = useCreateVaultPerson();
  const update = useUpdateVaultPerson();
  const [selected, setSelected] = useState('');
  const [role, setRole] = useState<CompanyPartnerRole>(() => person ? qualification(person) : 'SOCIO');
  const [name, setName] = useState(person?.name ?? '');
  const [cpf, setCpf] = useState(formatCpf(person?.cpf ?? ''));
  const [error, setError] = useState('');
  const linked = candidates.find(({ id }) => String(id) === selected);
  const pending = create.isPending || update.isPending;
  const closeAfterSave = { onSuccess: onClose };

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError('');
    if (linked) {
      update.mutate({ id: linked.id, changes: { partnerRole: role } }, closeAfterSave);
      return;
    }
    const cleanedName = name.trim();
    if (!cleanedName || !isValidCpf(cpf)) {
      setError('Informe o nome completo e um CPF válido.');
      return;
    }
    if (person) {
      update.mutate({ id: person.id, changes: {
        name: cleanedName, cpf: onlyDigits(cpf), partnerRole: role,
      } }, closeAfterSave);
    } else if (canCreate) {
      create.mutate({ name: cleanedName, cpf: onlyDigits(cpf), roles: [role] }, closeAfterSave);
    }
  }

  return <Dialog portal open title={person ? 'Editar sócio' : 'Adicionar sócio'} onClose={onClose}>
    <form onSubmit={submit} className="grid gap-3">
      {!person && candidates.length > 0 && <Field label="Cadastro">
        <Select aria-label="Cadastro" data-dialog-autofocus value={selected} onChange={(event) => setSelected(event.target.value)}>
          <option value="" disabled={!canCreate}>{canCreate ? 'Novo cadastro' : 'Selecione uma ficha existente'}</option>
          {candidates.map((item) => <option key={item.id} value={item.id}>{item.name} · {maskedCpf(item.cpf)}</option>)}
        </Select>
      </Field>}
      {(person || canCreate) && !linked && <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome completo" required>
          <Input aria-label="Nome completo" value={name} maxLength={120} onChange={(event) => setName(event.target.value)}
            autoComplete="off" required data-dialog-autofocus={person || candidates.length === 0 ? '' : undefined} />
        </Field>
        <Field label="CPF" required>
          <Input aria-label="CPF" value={cpf} maxLength={14} onChange={(event) => setCpf(formatCpf(event.target.value))}
            inputMode="numeric" autoComplete="off" required />
        </Field>
      </div>}
      <Field label="Qualificação">
        <Select aria-label="Qualificação" value={role} onChange={(event) => {
          if (isCompanyPartnerRole(event.target.value)) setRole(event.target.value);
        }}>
          {COMPANY_PARTNER_ROLES.map((id) => <option key={id} value={id}>{qualifications[id]}</option>)}
        </Select>
      </Field>
      {(error || create.error || update.error) && <p role="alert" className={profileError}>
        {error || create.error?.message || update.error?.message}
      </p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button type="submit" disabled={pending || (!person && !linked && !canCreate)}>{pending ? 'Salvando…' : 'Salvar'}</Button>
      </div>
    </form>
  </Dialog>;
}
