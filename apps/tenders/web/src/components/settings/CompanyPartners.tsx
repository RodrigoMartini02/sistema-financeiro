import { useState, type FormEvent } from 'react';
import { Plus, Trash2, Users } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, Select } from '@ui/components/form';
import { useConfirm } from '@ui/context/ConfirmContext';
import { formatCpf, isValidCpf, onlyDigits } from '@ui/utils/brazilDocuments';
import {
  COMPANY_PARTNER_ROLES, isCompanyPartnerRole, type CompanyPartnerRole,
} from '../../../../api/src/domains';
import { useDocumentWriteAccess } from '../../hooks/useDocumentWriteAccess';
import { useTenderAccess } from '../../hooks/useTenderAccess';
import { useCreateVaultPerson, useUpdateVaultPerson, useVaultPeople } from '../../hooks/useVault';
import type { VaultPerson, VaultPersonDetails } from '../../types';
import { withRepresentative } from '../../utils/vault';
import { DocumentationFilesTab } from '../DocumentationFilesTab';
import { CompactTable } from '../ListView';
import { LoadError, LoadingBlock } from '../LoadStates';
import { profileError } from './CompanyDetailsDialogs';
import { PartnerFields } from './PartnerFields';
import { PartnerSuggestions } from './PartnerSuggestions';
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

export function CompanyPartners({ cnpj }: { cnpj: string | null }) {
  const [notice, setNotice] = useState('');
  // O quadro societário (fichas de outras pessoas) só o titular altera; o dependente consulta (task F).
  const titular = useTenderAccess(true).data?.role !== 'DEPENDENTE';
  const people = useVaultPeople(true);
  const update = useUpdateVaultPerson();
  const confirm = useConfirm();
  const [editor, setEditor] = useState<VaultPerson | 'new' | null>(null);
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
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Users size={17} className="text-brand-700 dark:text-brand-300" aria-hidden="true" /> Quadro societário
      </h2>
      <div className="flex flex-wrap gap-2">
        {titular && <Button type="button" size="sm" variant="secondary" disabled={!canCreate && candidates.length === 0}
          icon={<Plus size={15} aria-hidden="true" />} onClick={() => setEditor('new')}>Adicionar sócio</Button>}
      </div>
    </div>
    {notice && <p role="status" className="text-sm">{notice}</p>}
    {titular && cnpj && people.data && <PartnerSuggestions cnpj={cnpj} people={people.data} onSaved={setNotice} />}
    {people.isPending && <LoadingBlock label="Carregando o quadro societário…" />}
    {people.isError && <LoadError message={people.error.message} retrying={people.isFetching} onRetry={() => void people.refetch()} />}
    {update.error && <p role="alert" className={profileError}>{update.error.message}</p>}
    {!cnpj && people.data && partners.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">Nenhum sócio cadastrado.</p>}
    {partners.length > 0 && <div className="tenders-profile-table tenders-profile-partners">
      <CompactTable label="Quadro societário" items={partners} getKey={(person) => person.id}
        rowAction={{ label: (person) => 'Editar ' + person.name, run: (person, row) => {
          row.focus({ preventScroll: true });
          setEditor(person);
        } }}
        columns={[
          { key: 'name', label: 'Sócio', render: (person) => <div className="flex min-w-0 items-center gap-2">
            <UserAvatar name={person.name} photoUrl={null} size={28} />
            <span className="break-words">{person.name}</span>
          </div> },
          { key: 'cpf', label: 'CPF', render: (person) => maskedCpf(person.cpf) },
          { key: 'role', label: 'Qualificação', render: (person) => qualifications[qualification(person)] },
          ...(titular ? [{ key: 'actions', label: 'Ações', render: (person: VaultPerson) => (
            <Button type="button" size="sm" variant="ghost" aria-label={'Retirar ' + person.name + ' do quadro'}
              disabled={update.isPending} icon={<Trash2 size={15} aria-hidden="true" />} onClick={() => void remove(person)} />
          ) }] : []),
        ]} />
    </div>}
    {editor && <CompanyPartnerEditor person={editor === 'new' ? undefined : editor} candidates={candidates}
      canCreate={canCreate} onClose={() => setEditor(null)} />}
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
  // Titular altera qualquer sócio; o dependente, só a própria ficha (a API confere de novo).
  const { canWrite } = useDocumentWriteAccess();
  const readOnly = !canWrite(person?.id ?? null);
  const [selected, setSelected] = useState('');
  const [role, setRole] = useState<CompanyPartnerRole>(() => person ? qualification(person) : 'SOCIO');
  const [representative, setRepresentative] = useState(() => person?.roles.includes('REPRESENTANTE') ?? false);
  const [name, setName] = useState(person?.name ?? '');
  const [cpf, setCpf] = useState(formatCpf(person?.cpf ?? ''));
  const [changes, setChanges] = useState<VaultPersonDetails>({});
  const [error, setError] = useState('');
  const linked = candidates.find(({ id }) => String(id) === selected);
  const pending = create.isPending || update.isPending;
  const closeAfterSave = { onSuccess: onClose };

  /** A qualificação de sócio escolhida, os outros papéis da ficha e a marcação Representante. */
  const rolesFor = (current: readonly string[]) =>
    withRepresentative([...current.filter((id) => !isCompanyPartnerRole(id)), role], representative);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || readOnly) return;
    setError('');
    if (linked) {
      update.mutate({ id: linked.id, changes: { roles: rolesFor(linked.roles) } }, closeAfterSave);
      return;
    }
    const cleanedName = name.trim();
    if (!cleanedName || !isValidCpf(cpf)) {
      setError('Informe o nome completo e um CPF válido.');
      return;
    }
    if (person) {
      update.mutate({ id: person.id, changes: {
        ...changes, name: cleanedName, cpf: onlyDigits(cpf), roles: rolesFor(person.roles),
      } }, closeAfterSave);
    } else if (canCreate) {
      create.mutate({ ...changes, name: cleanedName, cpf: onlyDigits(cpf), roles: rolesFor([]) }, closeAfterSave);
    }
  }

  return <Dialog portal open title={readOnly ? 'Sócio' : person ? 'Editar sócio' : 'Adicionar sócio'} onClose={onClose} size="lg">
    <form onSubmit={submit} className="grid gap-3">
      <fieldset disabled={readOnly} className="contents">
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
      <div className="grid gap-1">
        <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-sm dark:border-slate-600">
          <input type="checkbox" className="size-4 shrink-0 accent-brand-600" checked={representative} disabled={pending}
            onChange={(event) => setRepresentative(event.target.checked)} />
          Representante
        </label>
        <p className="text-xs text-slate-500 dark:text-slate-400">O sócio-administrador já assina; marque para um sócio assinar propostas e declarações.</p>
      </div>
      {(person || canCreate) && !linked && <details className="text-xs">
        <summary className="tenders-disclosure font-medium">Dados pessoais e endereço</summary>
        <PartnerFields value={{ ...person, ...changes }} disabled={pending} postalLookup
          onChange={patch => setChanges(current => ({ ...current, ...patch }))} />
      </details>}
      </fieldset>
      {person && <fieldset className="grid min-w-0 gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
        <legend className="pr-2 text-sm">Documentos pessoais</legend>
        <DocumentationFilesTab section="personal" person={{ id: person.id, roles: rolesFor(person.roles), disabled: pending }} />
      </fieldset>}
      {(error || create.error || update.error) && <p role="alert" className={profileError}>
        {error || create.error?.message || update.error?.message}
      </p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>{readOnly ? 'Fechar' : 'Cancelar'}</Button>
        {!readOnly && <Button type="submit" disabled={pending || (!person && !linked && !canCreate)}>{pending ? 'Salvando…' : 'Salvar'}</Button>}
      </div>
    </form>
  </Dialog>;
}
