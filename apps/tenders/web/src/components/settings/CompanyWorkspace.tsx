import { Link } from 'react-router-dom';
import { useState } from 'react';
import { CheckCircle2, ChevronDown, CircleDashed } from 'lucide-react';
import { Dialog } from '@ui/components/dialog';
import { useCompanyLogo, useCompanyProfile } from '../../hooks/useCompanyProfile';
import { useVaultDocuments, useVaultPeople } from '../../hooks/useVault';
import type { CompanyProfile } from '../../types';
import { registrationStatusView } from '../../utils/companyProfile';
import { companyReadiness } from '../../utils/companyReadiness';
import { formatCnpj } from '../../utils/labels';
import type { SettingsItem } from '../../utils/settings';
import { LoadError, LoadingBlock } from '../LoadStates';
import { TabPanel, Tabs } from '../Tabs';
import { CompanyDocuments, CompanyProfileSection } from './CompanyProfileSection';
import { OpportunitySuggestions } from './CompanyTools';
import { DependentsSection } from './DependentsSection';
import { useCompanyRegistry } from './PartnerSuggestions';
import { UserAvatar } from './UserAvatar';

type CompanyTab = 'perfil' | 'usuarios';
type Page = CompanyTab | 'docs' | 'opportunities' | 'drafts';

function Checklist({ company }: { company: CompanyProfile }) {
  const [open, setOpen] = useState(false);
  const people = useVaultPeople(true);
  const documents = useVaultDocuments();
  const registry = useCompanyRegistry(company.document);
  if (!people.data || !documents.data) return null;
  const { checks, progress } = companyReadiness(company, people.data.items, documents.data.items, registry.data?.partners);
  return <>
    <button type="button" aria-label={'Conferir cadastro, ' + progress + '% completo'} onClick={() => setOpen(true)}
      className="ml-auto flex shrink-0 items-center gap-2 rounded-lg py-1 text-white hover:bg-white/10 sm:px-2">
      <span className="relative grid size-11 place-items-center">
        <svg aria-hidden="true" className="absolute inset-0 -rotate-90" viewBox="0 0 44 44">
          <circle cx="22" cy="22" r="19" fill="none" stroke="#ffffff30" strokeWidth="3" />
          <circle cx="22" cy="22" r="19" fill="none" stroke="#74ebcd" strokeWidth="3" strokeLinecap="round"
            pathLength="100" strokeDasharray={progress + ' 100'} />
        </svg>
        <span className="text-xs font-semibold tabular-nums">{progress}%</span>
      </span>
      <span className="hidden text-left text-xs lg:block"><span className="block font-semibold">Cadastro</span>
        <span className="text-teal-100">Ver pendências</span></span>
      <ChevronDown size={14} className="hidden lg:block" />
    </button>
    {open && <Dialog portal centered open title="Conferência do cadastro" onClose={() => setOpen(false)} size="lg">
      <p className="mb-3 text-sm">Cada item representa uma das seis partes do cadastro. Confira os requisitos de cada edital separadamente.</p>
      {checks.map(({ label, done, hint }) => <div key={label} className="flex items-center gap-3 border-t py-3 dark:border-slate-700">
        {done ? <CheckCircle2 aria-label="Completo" size={18} className="text-teal-600" /> : <CircleDashed aria-label="Pendente" size={18} className="text-amber-600" />}
        <div><p className="text-sm font-semibold">{label}</p><p className="text-xs text-slate-500 dark:text-slate-300">{hint}</p></div>
      </div>)}
    </Dialog>}
  </>;
}

export function CompanyWorkspace({ active, items, accountId, canManageCompany, canManageTeam, onChange }: {
  active: CompanyTab;
  items: readonly SettingsItem[];
  accountId: number;
  canManageCompany: boolean;
  canManageTeam: boolean;
  onChange: (tab: CompanyTab) => void;
}) {
  const canRead = items.some(item => item.id === 'perfil');
  const canSeePeople = items.some(item => item.id === 'usuarios');
  const profile = useCompanyProfile(canRead);
  const logo = useCompanyLogo(accountId, canRead);
  const company = profile.data?.company;
  const name = company?.tradeName || company?.legalName || 'Empresa';
  const status = company?.registrationStatus && registrationStatusView(company.registrationStatus);
  const [page, setPage] = useState<Page>('perfil');
  const current = active === 'usuarios' ? active : page;
  const tabs: { id: Page; label: string }[] = [];
  if (canRead) tabs.push({ id: 'perfil', label: 'Cadastro' });
  if (canSeePeople) tabs.push({ id: 'usuarios', label: 'Dependentes' });
  if (canRead) tabs.push({ id: 'docs', label: 'Documentos' });
  if (canRead && canManageCompany) tabs.push({ id: 'opportunities', label: 'Oportunidades' }, { id: 'drafts', label: 'Minutas e timbrados' });
  function select(id: Page) {
    setPage(id === 'usuarios' ? 'perfil' : id);
    if (id === 'usuarios' || active === 'usuarios') onChange(id === 'usuarios' ? 'usuarios' : 'perfil');
  }

  return <div className="company-space flex min-h-0 min-w-0 flex-1 flex-col">
    {company && <div className="company-banner flex shrink-0 items-center gap-3 rounded-xl px-4 py-3 sm:gap-4 sm:px-5 sm:py-4">
      <UserAvatar name={name} photoUrl={logo.data?.url ?? null} size={38} desktopSize={52} variant="company" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="line-clamp-2 break-words text-base font-semibold leading-tight tracking-tight text-white sm:text-xl" title={name}>{name}</h1>
          {status && <span className={'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ' +
            (status.tone === 'income' ? 'bg-teal-300/15 text-teal-200' : 'bg-amber-200/20 text-amber-200')}>
            <span className="size-1.5 rounded-full bg-current" />{status.label}</span>}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-slate-200">
          {company.document && <span className="tabular-nums">CNPJ {formatCnpj(company.document)}</span>}
          {company.city && <span className="hidden sm:inline">{[company.city, company.state].filter(Boolean).join(' / ')}</span>}
        </div>
      </div>
      {canManageCompany && canSeePeople && <Checklist company={company} />}
    </div>}
    <div className="mt-2 shrink-0">
      <Tabs<Page> idPrefix="company-profile" label="Configurações da empresa" tabs={tabs} active={current} onChange={select} />
    </div>
    {tabs.map(({ id }) => {
      const visible = current === id;
      return <div key={id} hidden={!visible} className={visible ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
        <TabPanel idPrefix="company-profile" tabId={id} className={id === 'usuarios' ? 'flex min-h-0 flex-1 flex-col'
          : 'scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain'}>
          {id === 'usuarios' && visible && <DependentsSection accountId={accountId} canManageTeam={canManageTeam} />}
          {id !== 'usuarios' && !company && (profile.isError
            ? <LoadError message={profile.error.message} retrying={profile.isFetching} onRetry={() => void profile.refetch()} />
            : <LoadingBlock label="Carregando os dados da empresa…" />)}
          {company && id === 'perfil' && <CompanyProfileSection company={company} canManageCompany={canManageCompany} canManageTeam={canManageTeam} />}
          {company && id === 'docs' && <CompanyDocuments company={company} canManageCompany={canManageCompany} />}
          {company && id === 'opportunities' && visible && <OpportunitySuggestions company={company} />}
          {company && id === 'drafts' && <div className="grid gap-4 p-5 text-sm">
            <p>Use o cadastro de {name} para criar documentos com timbre e dados da licitação.</p>
            <div className="flex flex-wrap gap-3">
              <Link className="rounded-lg bg-teal-700 px-4 py-2 font-semibold text-white" to="/documentos?aba=modelos">Criar documento</Link>
              <Link className="rounded-lg border px-4 py-2 font-semibold" to="/documentos?aba=timbrados">Editar timbrados</Link>
            </div>
          </div>}
        </TabPanel>
      </div>;
    })}
  </div>;
}
