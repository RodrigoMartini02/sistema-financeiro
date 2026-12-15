import { useCompanyLogo, useCompanyProfile } from '../../hooks/useCompanyProfile';
import { registrationStatusView } from '../../utils/companyProfile';
import { formatCnpj } from '../../utils/labels';
import type { SettingsItem } from '../../utils/settings';
import { LoadError, LoadingBlock } from '../LoadStates';
import { Pill } from '../Pill';
import { TabPanel, Tabs } from '../Tabs';
import { CompanyProfileSection } from './CompanyProfileSection';
import { DependentsSection } from './DependentsSection';
import { UserAvatar } from './UserAvatar';

type CompanyTab = 'perfil' | 'usuarios';

export function CompanyWorkspace({ active, items, accountId, canManageCompany, canManageTeam, onChange }: {
  active: CompanyTab;
  items: readonly SettingsItem[];
  accountId: number;
  canManageCompany: boolean;
  canManageTeam: boolean;
  onChange: (tab: CompanyTab) => void;
}) {
  const tabs = items.flatMap((item) => item.id === 'perfil' || item.id === 'usuarios' ? [{ id: item.id, label: item.label }] : []);
  const canReadCompany = tabs.some(({ id }) => id === 'perfil');
  const profile = useCompanyProfile(canReadCompany);
  const logo = useCompanyLogo(accountId, canReadCompany);
  const company = profile.data?.company;
  const name = company?.tradeName || company?.legalName || 'Empresa';
  const status = company?.registrationStatus && registrationStatusView(company.registrationStatus);

  return <div className="flex min-h-0 min-w-0 flex-1 flex-col">
    {company && <div className="flex shrink-0 items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800 sm:p-4">
      <UserAvatar name={name} photoUrl={logo.data?.url ?? null} size={48} variant="company" />
      <div className="min-w-0">
        <h1 className="break-words text-lg font-medium leading-tight text-slate-900 dark:text-slate-100" title={name}>{name}</h1>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          {company.document && <span>CNPJ {formatCnpj(company.document)}</span>}
          {status && <Pill tone={status.tone === 'income' ? 'success' : status.tone === 'expense' ? 'danger' : 'warning'}>{status.label}</Pill>}
        </div>
      </div>
    </div>}
    <div className="mt-2 shrink-0">
      <Tabs idPrefix="company-profile" label="Configurações da empresa" tabs={tabs} active={active} onChange={onChange} />
    </div>
    <TabPanel key={active} idPrefix="company-profile" tabId={active} className={active === 'perfil'
      ? 'scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain' : 'flex min-h-0 flex-1 flex-col'}>
      {active === 'perfil' && canReadCompany && (company ? <CompanyProfileSection company={company} canManageCompany={canManageCompany}
        canManageTeam={canManageTeam} />
        : profile.isError ? <LoadError message={profile.error.message} retrying={profile.isFetching}
          onRetry={() => void profile.refetch()} />
          : <LoadingBlock label="Carregando os dados da empresa…" />)}
      {active === 'usuarios' && <DependentsSection key={accountId} accountId={accountId} canManageTeam={canManageTeam} />}
    </TabPanel>
  </div>;
}
