import type { TenderAccess } from '../hooks/useTenderAccess';
import type { SettingsPage } from '../utils/settings';
import { CompanyWorkspace } from '../components/settings/CompanyWorkspace';
import { ProposalAiSettingsPanel } from '../components/settings/ProposalAiSettingsPanel';
import { BillingPanel } from '../components/BillingPanel';
import { CollectionPanel } from '../components/CollectionPanel';
import { AdminAccountsScreen } from './AdminAccountsScreen';

export default function SettingsScreen({ page, access }: { page: SettingsPage; access: TenderAccess }) {
  const accountId = access.account.id;
  const permissions = access.permissions;
  switch (page) {
    case 'assinatura':
      return <BillingPanel accountId={accountId} />;
    case 'integracoes-ia':
      return <ProposalAiSettingsPanel accountId={accountId} />;
    case 'contas':
      return <AdminAccountsScreen />;
    case 'coleta':
      return <CollectionPanel scrollElement={null} />;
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
