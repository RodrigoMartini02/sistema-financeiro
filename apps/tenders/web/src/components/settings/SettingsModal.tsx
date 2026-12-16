import { useState } from 'react';
import { Activity, Bell, Building2, Crown, Sparkles, Users, type LucideIcon } from 'lucide-react';
import { Drawer } from '@ui/components/drawer';
import { Select } from '@ui/components/form';
import { Button } from '@ui/components/button';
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
import { ProposalAiSettingsPanel } from './ProposalAiSettingsPanel';

// Configurações do módulo como modal (itens 1A e 1C), no método do modal de Configurações de Finanças: Drawer centrado,
// menu lateral por grupo à esquerda e a seção à direita. Casco próprio de Licitações: não usa o de Finanças nem os
// serviços dele.

const ICONS: Record<SettingsItemId, LucideIcon> = {
  perfil: Building2,
  usuarios: Users,
  assinatura: Crown,
  notificacoes: Bell,
  'integracoes-ia': Sparkles,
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
    <Drawer open={open && current !== undefined} title="Configurações" subtitle={companyTab ? 'Empresa e dependentes' : current?.label} onClose={onClose}
      variant="centered" size={companyTab ? 'lg' : 'md'} scrollBody={false}>
      <div className={[CONFIG_SCOPE_CLASS, 'flex h-full min-h-0 flex-col gap-3 lg:flex-row lg:gap-6'].join(' ')}>
        <div className="shrink-0 lg:hidden">
          <Select aria-label="Seção das configurações" className="w-full" value={companyTab ? companyEntry?.id : current?.id}
            onChange={event => {
              const chosen = items.find(item => item.id === event.target.value);
              if (chosen) onSelect(chosen.id);
            }}>
            {items.filter(item => item.group !== 'Empresa' || item === companyEntry).map(item =>
              <option key={item.id} value={item.id}>{item === companyEntry && hasDependents ? 'Empresa e dependentes' : item.label}</option>)}
          </Select>
        </div>
        <nav
          aria-label="Seções das configurações"
          className="scrollbar-thin hidden w-[208px] shrink-0 flex-col overflow-y-auto border-r pr-4 lg:flex"
          style={{ borderColor: CFG.borderSoft }}
        >
          {groups.map(({ group, items: groupItems }) => (
            <div key={group} className="flex shrink-0 gap-1 sm:block sm:w-full">
              <span style={cfgNavGroupLabelStyle} className="hidden sm:block">{group}</span>
              {groupItems.filter((item) => group !== 'Empresa' || item === companyEntry).map((item) => {
                const Icon = ICONS[item.id];
                const isActive = item.id === current?.id || (group === 'Empresa' && companyTab !== null);
                return (
                  <Button
                    key={item.id}
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => onSelect(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className="tenders-settings-action shrink-0 !justify-start whitespace-nowrap text-left sm:w-full"
                    icon={<Icon size={15} className="shrink-0" aria-hidden="true" />}
                  >
                    <span className="truncate">{group === 'Empresa' && hasDependents ? 'Perfil e equipe' : item.label}</span>
                  </Button>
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
          {current?.id === 'integracoes-ia' && <ProposalAiSettingsPanel key={accountId} accountId={accountId} />}
        </div>
      </div>
    </Drawer>
  );
}
