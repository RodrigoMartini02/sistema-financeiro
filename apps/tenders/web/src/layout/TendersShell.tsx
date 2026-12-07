import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { Select } from '@ui/components/form';
import { CONFIG_SCOPE_CLASS } from '@ui/components/configTokens';
import { Z_MOBILE_NAV_OVERLAY } from '@ui/components/zIndex';
import { SettingsModal } from '../components/settings/SettingsModal';
import { useLoggedUserName } from '../hooks/useLoggedUserName';
import { useSettingsModal } from '../hooks/useSettingsModal';
import type { TenderAccess } from '../hooks/useTenderAccess';
import { useUnreadNotificationsCount } from '../hooks/useUnreadNotificationsCount';
import { fetchCollectionAlert } from '../services/settingsService';
import { tendersQueryKeys } from '../services/queryKeys';
import { readMenuPinned, readSessionCatalogSphere, writeMenuPinned, writeSessionCatalogSphere } from '../services/session';
import { CATALOG_SPHERES, catalogSphereFromUrl, parseCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { formatIsoDateTime } from '../utils/dates';
import { NOT_FOUND_TITLE, menuRoutes, routeForPath } from '../utils/navigation';
import { TendersSidebar } from './TendersSidebar';
import { TendersTopBar } from './TendersTopBar';

// Moldura do módulo (escopo, seção 9.3). Responsivo: a partir de 1280 px o
// menu completo; de 768 a 1279 px, recolhido em ícones; abaixo de 768 px,
// gaveta aberta pela barra superior. As Configurações abrem em modal sobre a
// página atual (parâmetro `?config=`), pelo botão do menu lateral.

export function TendersShell({ access }: { access: TenderAccess }) {
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pinned, setPinned] = useState(readMenuPinned);
  const unreadCount = useUnreadNotificationsCount(true);
  const userName = useLoggedUserName();
  const settings = useSettingsModal(access.permissions);
  const collectionAlert = useQuery({
    queryKey: tendersQueryKeys.collectionAlert, queryFn: fetchCollectionAlert,
    enabled: access.isPlatformAdmin, refetchInterval: 60_000, retry: false,
  });
  const adminAlert = access.isPlatformAdmin ? collectionAlert.data : null;
  const openSettings = settings.items.length > 0 ? () => settings.open() : undefined;
  const routes = menuRoutes(access.permissions);
  const route = routeForPath(location.pathname);
  const title = route?.title ?? NOT_FOUND_TITLE;
  const [searchParams, setSearchParams] = useSearchParams();
  const [sessionSphere, setSessionSphere] = useState(readSessionCatalogSphere);
  const explicitSphere = catalogSphereFromUrl(searchParams);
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

  function navigateFromMenu() {
    setDrawerOpen(false);
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    document.title = `${title} · Fin-Gerence`;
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
      <aside className={`group/sidebar fixed inset-y-0 left-0 z-40 hidden border-r border-[rgba(14,196,216,0.18)] shadow-sm md:flex md:flex-col ${pinned ? 'w-60' : 'w-16 hover:w-60 focus-within:w-60'}`}>
        <TendersSidebar routes={routes} labels={pinned ? 'always' : 'responsive'} onOpenSettings={openSettings} onNavigate={navigateFromMenu} />
      </aside>

      {drawerOpen && (
        <div className={`fixed inset-0 md:hidden ${Z_MOBILE_NAV_OVERLAY}`}>
          <div className="absolute inset-0 bg-[#040E12]/60 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          <aside aria-label="Menu" className="absolute inset-y-0 left-0 flex w-64 flex-col shadow-2xl">
            <TendersSidebar routes={routes} labels="always" onNavigate={navigateFromMenu} onOpenSettings={openSettings} />
          </aside>
        </div>
      )}

      <div className={pinned ? 'md:pl-60' : 'md:pl-16'}>
        <TendersTopBar
          title={title}
          unreadCount={unreadCount.data ?? 0}
          userName={userName}
          access={access}
          sphere={sphere}
          openSettings={openSettings}
          onTogglePin={() => {
            writeMenuPinned(!pinned);
            setPinned(!pinned);
          }}
          pinned={pinned}
          sphereControl={
            <Select aria-label="Esfera" value={sphere} onChange={(event) => {
              const next = parseCatalogSphere(event.target.value);
              if (next) selectSphere(next);
            }} className="max-w-28 text-xs sm:max-w-none">
              {CATALOG_SPHERES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </Select>
          }
          onOpenMenu={() => setDrawerOpen(true)}
        />
        {/* Tokens de tela (claro e escuro) do `.config-scope`, os mesmos que o EmptyState usa. */}
        <main className={`${CONFIG_SCOPE_CLASS} px-4 py-6 sm:px-6 lg:px-8`}>
          {(adminAlert?.runId || adminAlert?.dailyDelay) && (
            <div role="status" className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-100">
              <TriangleAlert size={16} aria-hidden="true" />
              {adminAlert.runId && <span>A última varredura falhou.</span>}
              {adminAlert.dailyDelay && <span>A coleta diária de {formatIsoDateTime(adminAlert.dailyDelay.scheduledAt)} está atrasada.</span>}
              <button type="button" onClick={() => settings.open('coleta')} className="font-semibold underline">Ver coleta</button>
            </div>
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
