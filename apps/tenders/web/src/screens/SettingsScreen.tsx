import { PricingRules } from './PricingRules';
import type { TenderAccess } from '../hooks/useTenderAccess';
import type { SettingsPage } from '../utils/settings';
import { CompanyWorkspace } from '../components/settings/CompanyWorkspace';
import { ProposalAiSettingsPanel } from '../components/settings/ProposalAiSettingsPanel';
import { BillingPanel } from '../components/BillingPanel';
import { CollectionPanel } from '../components/CollectionPanel';
import { AdminAccountsScreen } from './AdminAccountsScreen';
import { DocumentTypesSettings } from '../components/settings/DocumentTypesSettings';

export default function SettingsScreen({ page, access }: { page: SettingsPage; access: TenderAccess }) {
  const accountId = access.account.id;
  const permissions = access.permissions;
  switch (page) {
    case 'regras-de-precificacao':
      return permissions.manageCompany ? <PricingRules key={accountId} account={accountId} /> : null;
    case 'assinatura':
      return <BillingPanel accountId={accountId} />;
    case 'integracoes-ia':
      return <ProposalAiSettingsPanel accountId={accountId} />;
    case 'contas':
      return <AdminAccountsScreen />;
    case 'coleta':
      return <CollectionPanel />;
    case 'tipos-documento':
      return <DocumentTypesSettings key={accountId} />;
    default:
      return (
        <CompanyWorkspace
          active={page}
          accountId={accountId}
          canManageCompany={permissions.manageCompany}
          canManageTeam={permissions.manageTeam}
          canSeePeople={permissions.manageVaultPeople}
        />
      );
  }
}
