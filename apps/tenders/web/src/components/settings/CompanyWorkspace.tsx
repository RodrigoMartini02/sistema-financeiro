import { useCompanyLogo, useCompanyProfile } from '../../hooks/useCompanyProfile';
import { registrationStatusView } from '../../utils/companyProfile';
import { formatCnpj } from '../../utils/labels';
import { LoadError, LoadingBlock } from '../LoadStates';
import { CompanyProfileSection } from './CompanyProfileSection';
import { DependentsSection } from './DependentsSection';
import { UserAvatar } from './UserAvatar';

export function CompanyWorkspace({
  active,
  accountId,
  canManageCompany,
  canManageTeam,
}: {
  active: string;
  accountId: number;
  canManageCompany: boolean;
  canManageTeam: boolean;
}) {
  const canRead = active !== 'dependentes';
  const profile = useCompanyProfile(canRead);
  const logo = useCompanyLogo(accountId, canRead);
  const company = profile.data?.company;
  const name = company?.tradeName || company?.legalName || 'Empresa';
  const status = company?.registrationStatus && registrationStatusView(company.registrationStatus);
  if (active === 'dependentes') return <DependentsSection accountId={accountId} canManageTeam={canManageTeam} />;
  if (!company)
    return profile.isError ? (
      <LoadError message={profile.error.message} retrying={profile.isFetching} onRetry={() => void profile.refetch()} />
    ) : (
      <LoadingBlock />
    );
  return (
    <div className="company-space flex min-h-0 min-w-0 flex-1 flex-col">
      {company && (
        <div className="company-banner flex shrink-0 items-center gap-3 rounded-xl px-4 py-3 sm:gap-4 sm:px-5 sm:py-4">
          <UserAvatar name={name} photoUrl={logo.data?.url ?? null} size={38} desktopSize={52} variant="company" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1
                className="line-clamp-2 break-words text-base font-semibold leading-tight tracking-tight text-white sm:text-xl"
                title={name}
              >
                {name}
              </h1>
              {status && (
                <span
                  className={
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ' +
                    (status.tone === 'income' ? 'bg-teal-300/15 text-teal-200' : 'bg-amber-200/20 text-amber-200')
                  }
                >
                  <span className="size-1.5 rounded-full bg-current" />
                  {status.label}
                </span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 text-xs text-slate-200">
              {company.document && <span className="tabular-nums">CNPJ {formatCnpj(company.document)}</span>}
              {company.city && (
                <span className="hidden sm:inline">{[company.city, company.state].filter(Boolean).join(' / ')}</span>
              )}
            </div>
          </div>
        </div>
      )}
      <CompanyProfileSection company={company} canManageCompany={canManageCompany} canManageTeam={canManageTeam} />
    </div>
  );
}
