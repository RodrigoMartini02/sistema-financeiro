import { useState, type ReactNode } from 'react';
import { Contact, Files, Landmark, MapPin, Pencil, UserRound, type LucideIcon } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { formatCep } from '@ui/utils/brazilDocuments';
import { useDomainLists } from '../../hooks/useDomainLists';
import { useOwnerProfile } from '../../hooks/useOwnerProfile';
import type { CompanyProfile } from '../../types';
import { formatIsoDate } from '../../utils/dates';
import { legalNatureLabel } from '../../utils/companyProfile';
import { fullName } from '../../utils/teamMembers';
import { DocumentationFilesTab } from '../DocumentationFilesTab';
import { LoadError } from '../LoadStates';
import { CompanyDetailsEditor, CompanyFact, CompanyLookupDialog } from './CompanyDetailsDialogs';
import { CompanyPartners } from './CompanyPartners';
import { OwnerProfileDialog } from './OwnerProfileDialog';

const factsGrid = 'grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4';
const panelClass = 'divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-800/50';

function ProfileBlock({ icon: Icon, label, action, children }: {
  icon: LucideIcon;
  label: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return <section aria-label={label} className="grid min-w-0 gap-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-sm font-medium">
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
  const ownerQuery = useOwnerProfile(canManageTeam);
  const owner = ownerQuery.data?.profile;
  const [dialog, setDialog] = useState<'edit' | 'lookup' | 'documents' | 'owner' | null>(null);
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
            onClick={() => open('lookup')}>Dados da Receita Federal</Button>}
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
        {notice && <p role="status" className="text-xs text-emerald-700 dark:text-emerald-300">{notice}</p>}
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
      <ProfileBlock icon={Contact} label="Contato">
        <dl className={factsGrid}>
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
      {canManageCompany && <CompanyPartners />}
      <ProfileBlock icon={Files} label="Documentos da empresa" action={
        <Button type="button" size="sm" variant="secondary" onClick={() => open('documents')}>Ver documentos</Button>
      } />
    </div>
    {canManageCompany && dialog === 'edit' && <CompanyDetailsEditor company={company} lists={lists.data} onClose={close}
      onSaved={() => saved('Dados da empresa atualizados.')} />}
    {canManageCompany && dialog === 'lookup' && <CompanyLookupDialog company={company} lists={lists.data} onClose={close}
      onSaved={() => saved('Dados da Receita Federal atualizados.')} />}
    {canManageTeam && dialog === 'owner' && <OwnerProfileDialog profile={owner ?? null} onClose={close} focusPassword />}
    {dialog === 'documents' && <Dialog portal open title="Documentos da empresa" size="xl" fullHeight scrollBody={false} onClose={close}>
      <div className="flex min-h-0 flex-1 flex-col p-4 sm:p-5"><DocumentationFilesTab /></div>
    </Dialog>}
  </div>;
}
