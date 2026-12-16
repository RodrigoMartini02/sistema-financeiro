import { useState, type FormEvent, type ReactNode } from 'react';
import { Contact, Files, Landmark, MapPin, Pencil, UserRound, type LucideIcon } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, Select } from '@ui/components/form';
import { formatCep } from '@ui/utils/brazilDocuments';
import { findDocumentType, isAccountingDocument } from '../../../../api/src/domains';
import { useDomainLists } from '../../hooks/useDomainLists';
import { useOwnerProfile } from '../../hooks/useOwnerProfile';
import { useAddVaultAccountingYear, useVaultDocuments } from '../../hooks/useVault';
import type { CompanyProfile } from '../../types';
import { formatIsoDate, getBrasiliaTodayIso } from '../../utils/dates';
import { cnaeLabel, legalNatureLabel } from '../../utils/companyProfile';
import { fullName } from '../../utils/teamMembers';
import { DocumentationFilesTab } from '../DocumentationFilesTab';
import { LoadError } from '../LoadStates';
import { CompanyDetailsEditor, CompanyFact, CompanyLookupDialog } from './CompanyDetailsDialogs';
import { DocumentIntake } from './DocumentIntake';
import { useCompanyRegistry } from './PartnerSuggestions';
import { CompanyPartners } from './CompanyPartners';
import { OwnerProfileDialog } from './OwnerProfileDialog';

function CompanyAccountingDocuments() {
  const documents = useVaultDocuments();
  const addYear = useAddVaultAccountingYear();
  const [selectedYear, setSelectedYear] = useState<string>();
  const [newYear, setNewYear] = useState('');
  const [adding, setAdding] = useState(false);
  const currentYear = getBrasiliaTodayIso().slice(0, 4);
  const years = documents.data?.accountingYears ?? [];
  const hasUnassigned = documents.data?.items.some((document) => {
    const type = findDocumentType(document.type);
    return document.accountingYear == null && type && isAccountingDocument(type);
  });
  const latestYear = years[0]?.toString() ?? '';
  const active = selectedYear === '' && hasUnassigned ? '' : selectedYear || latestYear;

  function saveYear(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{4}$/.test(newYear)) return;
    addYear.mutate(Number(newYear), {
      onSuccess: ({ year }) => {
        setSelectedYear(String(year));
        setAdding(false);
      },
    });
  }

  return <div className="grid min-w-0 gap-4">
    <section className="grid gap-3" aria-label="Ano">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Ano">
          <Select aria-label="Ano" value={active} disabled={documents.isPending}
            onChange={(event) => setSelectedYear(event.target.value)}>
            {(!years.length || hasUnassigned) && <option value="">{hasUnassigned ? 'Exercício a informar' : 'Selecione um ano'}</option>}
            {years.map((year) => <option key={year} value={year}>
              {year}{String(year) === currentYear ? ' · Ano vigente' : ''}
            </option>)}
          </Select>
        </Field>
        {!adding && <Button type="button" variant="secondary" onClick={() => {
          setNewYear(currentYear);
          addYear.reset();
          setAdding(true);
        }}>Adicionar ano</Button>}
      </div>
      {adding && <form className="flex flex-wrap items-end gap-2" onSubmit={saveYear}>
        <Field label="Novo ano" error={addYear.error?.message}>
          <Input aria-label="Novo ano" type="number" min={1900} max={2100} value={newYear} required
            onChange={(event) => setNewYear(event.target.value)} />
        </Field>
        <Button type="submit" disabled={addYear.isPending}>Salvar ano</Button>
        <Button type="button" variant="ghost" disabled={addYear.isPending} onClick={() => setAdding(false)}>Cancelar</Button>
      </form>}
    </section>
    <DocumentationFilesTab key={active} section="accounting" year={active ? Number(active) : undefined} />
  </div>;
}

const factsGrid = 'grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-4';
const panelClass = 'divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-800/50';

function ProfileBlock({ icon: Icon, label, action, children }: {
  icon: LucideIcon;
  label: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return <section aria-label={label} className="grid min-w-0 gap-4 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-semibold">
        <Icon size={17} className="text-brand-700 dark:text-brand-300" aria-hidden="true" /> {label}
      </h2>
      {action}
    </div>
    {children}
  </section>;
}

export function CompanyProfileSection({ company, canManageCompany, canManageTeam }: {
  company: CompanyProfile;
  canManageCompany: boolean;
  canManageTeam: boolean;
}) {
  const lists = useDomainLists();
  const registry = useCompanyRegistry(canManageCompany ? company.document : null).data;
  const yesNo = (value?: boolean | null) => value == null ? 'Não informado' : value ? 'Sim' : 'Não';
  const ownerQuery = useOwnerProfile(canManageTeam);
  const owner = ownerQuery.data?.profile;
  const [dialog, setDialog] = useState<'edit' | 'lookup' | 'owner' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const size = lists.data?.companySizes.find(({ id }) => id === company.size)?.name ?? company.size;
  const nature = legalNatureLabel(company.legalNature)
    ?? (lists.data?.legalTypes.find(({ id }) => id === company.legalType)?.name || company.legalType);
  const address = [company.street, company.number, company.complement].filter(Boolean).join(', ');
  const city = [company.city, company.state].filter(Boolean).join(' / ');
  const close = () => setDialog(null);
  const saved = (message: string) => {
    close();
    setNotice(message);
  };
  const open = (next: typeof dialog) => {
    setNotice(null);
    setDialog(next);
  };

  return <div className="grid min-w-0 gap-3">
    <div className={panelClass}>
      <ProfileBlock icon={Landmark} label="Dados cadastrais" action={canManageCompany && (
        <div className="flex flex-wrap items-center gap-2">
          {company.document && <Button type="button" variant="ghost" size="sm"
            onClick={() => open('lookup')}>Conferir na Receita</Button>}
          <Button type="button" variant="secondary" size="sm" icon={<Pencil size={15} aria-hidden="true" />}
            onClick={() => open('edit')}>Editar dados</Button>
        </div>
      )}>
        <dl className={factsGrid}>
          <CompanyFact label="Razão social">{company.legalName}</CompanyFact>
          <CompanyFact label="Natureza jurídica">{nature}</CompanyFact>
          <CompanyFact label="Porte">{size}</CompanyFact>
          <CompanyFact label="Data de abertura">{company.openingDate && formatIsoDate(company.openingDate)}</CompanyFact>
        </dl>
        {registry && <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 px-3 py-3 dark:bg-slate-900/70 lg:grid-cols-4">
          <CompanyFact label="Capital social">{registry.capital == null ? null : registry.capital.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</CompanyFact>
          <CompanyFact label="Simples Nacional">{yesNo(registry.simples)}</CompanyFact>
          <CompanyFact label="MEI">{yesNo(registry.mei)}</CompanyFact>
          <CompanyFact label="Situação desde">{company.registrationStatus?.since && formatIsoDate(company.registrationStatus.since)}</CompanyFact>
        </dl>}
        <div className="text-sm">
          <span className="mb-1 block text-xs text-slate-500 dark:text-slate-400">CNAE principal</span>
          {company.mainCnae ? cnaeLabel(company.mainCnae) : 'Não informado'}
          {!!company.secondaryCnaes.length && <details className="mt-2 text-xs">
            <summary className="cursor-pointer font-medium text-teal-700 dark:text-teal-300">Atividades secundárias ({company.secondaryCnaes.length})</summary>
            {company.secondaryCnaes.map(activity => <p className="mt-2" key={activity.code}>{cnaeLabel(activity)}</p>)}
          </details>}
        </div>
        {notice && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">{notice}</p>}
      </ProfileBlock>
      {canManageCompany && <CompanyPartners key={company.document} cnpj={company.document} legalName={company.legalName} />}
      <ProfileBlock icon={Contact} label="Contato">
        <dl className="grid gap-3 sm:grid-cols-2">
          <CompanyFact label="E-mail da empresa">{company.email}</CompanyFact>
          <CompanyFact label="Telefone">{company.phone}</CompanyFact>
        </dl>
      </ProfileBlock>
      <ProfileBlock icon={MapPin} label="Endereço da sede">
        <dl className={factsGrid}>
          <CompanyFact label="Logradouro e número">{address}</CompanyFact>
          <CompanyFact label="Bairro">{company.district}</CompanyFact>
          <CompanyFact label="Cidade / UF">{city}</CompanyFact>
          <CompanyFact label="CEP">{company.zipCode && formatCep(company.zipCode)}</CompanyFact>
        </dl>
      </ProfileBlock>
      {canManageTeam && <ProfileBlock icon={UserRound} label="Acesso do titular" action={owner?.inlinePasswordChangeAvailable && (
        <Button type="button" size="sm" variant="secondary" onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          open('owner');
        }}>Alterar senha</Button>
      )}>
        {owner ? (
          <dl className="grid gap-3 sm:grid-cols-2">
            <CompanyFact label="Titular">{fullName(owner)}</CompanyFact>
            <CompanyFact label="E-mail de login">{owner.email}</CompanyFact>
          </dl>
        ) : ownerQuery.isError ? (
          <LoadError title="Não foi possível carregar o titular" message={ownerQuery.error.message}
            onRetry={() => void ownerQuery.refetch()} retrying={ownerQuery.isFetching} />
        ) : <p role="status" className="text-sm text-slate-500 dark:text-slate-400">Carregando dados do titular…</p>}
      </ProfileBlock>}
    </div>
    {canManageCompany && dialog === 'edit' && <CompanyDetailsEditor company={company} lists={lists.data} onClose={close}
      onSaved={() => saved('Dados da empresa atualizados.')} />}
    {canManageCompany && dialog === 'lookup' && <CompanyLookupDialog company={company} lists={lists.data} onClose={close}
      onSaved={() => saved('Dados da Receita Federal atualizados.')} />}
    {canManageTeam && dialog === 'owner' && <OwnerProfileDialog profile={owner ?? null} onClose={close} focusPassword />}
  </div>;
}


export function CompanyDocuments({ company, canManageCompany }: { company: CompanyProfile; canManageCompany: boolean }) {
  const [accounting, setAccounting] = useState(false);
  return <div className={panelClass}>
    {canManageCompany && <DocumentIntake company={company} />}
    <ProfileBlock icon={Files} label="Dados societários">
      <DocumentationFilesTab section="corporate" />
    </ProfileBlock>
    <ProfileBlock icon={Files} label="Habilitação econômico-financeira" action={
      <Button type="button" size="sm" variant="secondary" onClick={() => setAccounting(true)}>Ver exercícios e certidão</Button>
    } />
    {accounting && <Dialog portal open centered title="Habilitação econômico-financeira" size="xl" onClose={() => setAccounting(false)}>
      <CompanyAccountingDocuments />
    </Dialog>}
  </div>;
}
