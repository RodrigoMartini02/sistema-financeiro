import { useEffect, useState } from 'react';
import { Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { Select } from '@ui/components/form';
import { CONFIG_SCOPE_CLASS } from '@ui/components/configTokens';
import { Z_MOBILE_NAV_OVERLAY } from '@ui/components/zIndex';
import { SettingsModal } from '../components/settings/SettingsModal';
import { useLoggedUserName } from '../hooks/useLoggedUserName';
import { useSettingsModal } from '../hooks/useSettingsModal';
import type { TenderAccess } from '../hooks/useTenderAccess';
import { useUnreadNotificationsCount } from '../hooks/useUnreadNotificationsCount';
import { readSessionCatalogSphere, writeSessionCatalogSphere } from '../services/session';
import { CATALOG_SPHERES, catalogSphereFromUrl, parseCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { NOT_FOUND_TITLE, menuRoutes, routeForPath, type TendersRouteKey } from '../utils/navigation';
import { TendersSidebar } from './TendersSidebar';
import { TendersTopBar } from './TendersTopBar';

// Moldura do módulo (escopo, seção 9.3). Responsivo: a partir de 1280 px o
// menu completo; de 768 a 1279 px, recolhido em ícones; abaixo de 768 px,
// gaveta aberta pela barra superior. As Configurações abrem em modal sobre a
// página atual (parâmetro `?config=`), pelo botão do menu lateral.

const CATALOG_ROUTES: readonly TendersRouteKey[] = ['dashboard', 'buscar', 'contratos', 'concorrentes'];

export function TendersShell({ access }: { access: TenderAccess }) {
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const unreadCount = useUnreadNotificationsCount(true);
  const userName = useLoggedUserName();
  const settings = useSettingsModal(access.permissions);
  const openSettings = settings.items.length > 0 ? () => settings.open() : undefined;
  const routes = menuRoutes(access.permissions);
  const route = routeForPath(location.pathname);
  const title = route?.title ?? NOT_FOUND_TITLE;
  const showSphere = route !== null && CATALOG_ROUTES.includes(route.key);
  const [searchParams, setSearchParams] = useSearchParams();
  const [sessionSphere, setSessionSphere] = useState(readSessionCatalogSphere);
  const explicitSphere = showSphere ? catalogSphereFromUrl(searchParams) : undefined;
  const sphere = explicitSphere ?? sessionSphere;

  useEffect(() => {
    if (explicitSphere) {
      setSessionSphere(explicitSphere);
      writeSessionCatalogSphere(explicitSphere);
    }
  }, [explicitSphere]);

  function selectSphere(next: CatalogSphere) {
    setSessionSphere(next);
    writeSessionCatalogSphere(next);
    const params = new URLSearchParams(searchParams);
    params.set('sphere', next);
    setSearchParams(params, { replace: true, state: location.state });
  }

  useEffect(() => {
    document.title = `${title} · Licitações`;
  }, [title]);

  useEffect(() => {
    if (!drawerOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [drawerOpen]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-900">
      <aside className="fixed inset-y-0 left-0 hidden w-16 border-r border-[rgba(14,196,216,0.18)] shadow-sm md:flex md:flex-col xl:w-64">
        <TendersSidebar routes={routes} labels="responsive" onOpenSettings={openSettings} />
      </aside>

      {drawerOpen && (
        <div className={`fixed inset-0 md:hidden ${Z_MOBILE_NAV_OVERLAY}`}>
          <div className="absolute inset-0 bg-[#040E12]/60 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          <aside aria-label="Menu" className="absolute inset-y-0 left-0 flex w-64 flex-col shadow-2xl">
            <TendersSidebar routes={routes} labels="always" onNavigate={() => setDrawerOpen(false)} onOpenSettings={openSettings} />
          </aside>
        </div>
      )}

      <div className="md:pl-16 xl:pl-64">
        <TendersTopBar
          title={title}
          unreadCount={unreadCount.data ?? 0}
          userName={userName}
          accountName={access.account.name}
          onOpenMenu={() => setDrawerOpen(true)}
        />
        {/* Tokens de tela (claro e escuro) do `.config-scope`, os mesmos que o EmptyState usa. */}
        <main className={`${CONFIG_SCOPE_CLASS} px-4 py-6 sm:px-6 lg:px-8`}>
          {showSphere && (
            <label className="mb-4 flex w-fit items-center gap-3 text-sm font-medium text-slate-700 dark:text-slate-200">
              Esfera
              <Select
                value={sphere}
                onChange={(event) => {
                  const next = parseCatalogSphere(event.target.value);
                  if (next) selectSphere(next);
                }}
              >
                {CATALOG_SPHERES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </Select>
            </label>
          )}
          <Outlet context={sphere} />
        </main>
      </div>

      <SettingsModal
        open={settings.isOpen}
        items={settings.items}
        activeItem={settings.activeItem}
        accountId={access.account.id}
        onSelect={settings.select}
        onClose={settings.close}
      />
    </div>
  );
}
