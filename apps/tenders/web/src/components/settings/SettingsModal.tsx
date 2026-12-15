import { useState } from 'react';
import { Activity, Bell, Building2, Crown, Users, type LucideIcon } from 'lucide-react';
import { Drawer } from '@ui/components/drawer';
import { CFG, CONFIG_SCOPE_CLASS, cfgNavGroupLabelStyle } from '@ui/components/configTokens';
import {
  groupSettingsItems,
  type SettingsItem,
  type SettingsItemId,
} from '../../utils/settings';
import { BillingPanel } from '../BillingPanel';
import { CollectionPanel } from '../CollectionPanel';
import { CompanyWorkspace } from './CompanyWorkspace';
import { AdminAccountsScreen } from '../../screens/AdminAccountsScreen';
import { NotificationPreferences } from './NotificationPreferences';

// Configurações do módulo como modal (itens 1A e 1C), no método do modal de Configurações de Finanças: Drawer centrado,
// menu lateral por grupo à esquerda e a seção à direita. Casco próprio de Licitações: não usa o de Finanças nem os
// serviços dele.

const ICONS: Record<SettingsItemId, LucideIcon> = {
  perfil: Building2,
  usuarios: Users,
  assinatura: Crown,
  notificacoes: Bell,
  contas: Building2,
  coleta: Activity,
};

interface SettingsModalProps {
  open: boolean;
  /** As seções que a pessoa pode ver (nunca vazio com o modal aberto). */
  items: readonly SettingsItem[];
  activeItem: SettingsItemId | null;
  /** Conta em uso: a assinatura e os usuários são dela. */
  accountId: number;
  canManageCompany: boolean;
  canManageTeam: boolean;
  onSelect: (item: SettingsItemId) => void;
  onClose: () => void;
}

export function SettingsModal({ open, items, activeItem, accountId, canManageCompany, canManageTeam, onSelect, onClose }: SettingsModalProps) {
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);
  const current = items.find((item) => item.id === activeItem) ?? items[0];
  const groups = groupSettingsItems(items);
  const companyTab = current?.id === 'perfil' || current?.id === 'usuarios' ? current.id : null;
  const companyEntry = items.find(({ group }) => group === 'Empresa');
  const hasDependents = items.some(({ id }) => id === 'usuarios');

  return (
    <Drawer open={open && current !== undefined} title="Configurações" subtitle={current?.label} onClose={onClose}
      variant="centered" size={companyTab === 'usuarios' ? 'lg' : 'md'} scrollBody={false}>
      <div className={[CONFIG_SCOPE_CLASS, 'flex h-full min-h-0 flex-col gap-4 sm:flex-row sm:gap-6'].join(' ')}>
        <nav
          aria-label="Seções das configurações"
          className="scrollbar-thin flex shrink-0 gap-1 overflow-x-auto pb-2 sm:w-[228px] sm:flex-col sm:gap-0 sm:overflow-y-auto sm:overflow-x-visible sm:border-r sm:pb-0 sm:pr-4"
          style={{ borderColor: CFG.borderSoft }}
        >
          {groups.map(({ group, items: groupItems }) => (
            <div key={group} className="flex shrink-0 gap-1 sm:block sm:w-full">
              <span style={cfgNavGroupLabelStyle} className="hidden sm:block">{group}</span>
              {groupItems.filter((item) => group !== 'Empresa' || item === companyEntry).map((item) => {
                const Icon = ICONS[item.id];
                const isActive = item.id === current?.id || (group === 'Empresa' && companyTab !== null);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelect(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-[10px] text-left sm:w-full"
                    style={{
                      height: 30,
                      padding: '0 8px',
                      fontSize: 12.5,
                      lineHeight: 1.15,
                      fontWeight: isActive ? 600 : 500,
                      background: isActive ? CFG.primarySoft : 'transparent',
                      color: isActive ? CFG.primaryDark : CFG.chipText,
                      transition: 'background .13s ease, color .13s ease',
                    }}
                    onMouseEnter={(event) => {
                      if (!isActive) event.currentTarget.style.background = CFG.chipBg;
                    }}
                    onMouseLeave={(event) => {
                      if (!isActive) event.currentTarget.style.background = 'transparent';
                    }}
                  >
                    <Icon size={13} style={{ flex: 'none' }} aria-hidden="true" />
                    <span className="truncate">{group === 'Empresa' && hasDependents ? 'Empresa e dependentes' : item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div ref={setScrollElement} className={`min-h-0 min-w-0 flex-1 ${companyTab !== null || current?.id === 'contas'
          ? 'flex flex-col overflow-hidden' : 'scrollbar-thin overflow-y-auto'}`}>
          {companyTab !== null && <CompanyWorkspace key={accountId} active={companyTab} items={items} accountId={accountId}
            canManageCompany={canManageCompany} canManageTeam={canManageTeam} onChange={onSelect} />}
          {current?.id === 'assinatura' && <BillingPanel accountId={accountId} />}
          {current?.id === 'coleta' && <CollectionPanel scrollElement={scrollElement} />}
          {current?.id === 'contas' && <AdminAccountsScreen />}
          {current?.id === 'notificacoes' && <NotificationPreferences />}
        </div>
      </div>
    </Drawer>
  );
}
