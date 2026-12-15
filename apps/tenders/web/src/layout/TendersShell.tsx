import { lazy, Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { Select } from '@ui/components/form';
import { CONFIG_SCOPE_CLASS } from '@ui/components/configTokens';
import { Z_MOBILE_NAV_OVERLAY } from '@ui/components/zIndex';
import { LoadingBlock } from '../components/LoadStates';
import { ScreenBoundary } from '../components/ScreenBoundary';
import { useLoggedUserName } from '../hooks/useLoggedUserName';
import { useSettingsModal } from '../hooks/useSettingsModal';
import type { TenderAccess } from '../hooks/useTenderAccess';
import { readMenuPinned, readSessionCatalogSphere, writeMenuPinned, writeSessionCatalogSphere } from '../services/session';
import { CATALOG_SPHERES, catalogSphereFromUrl, parseCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { NOT_FOUND_TITLE, menuRoutes, routeForPath, type TendersPermissions } from '../utils/navigation';
import { LIST_PAGE_PARAM } from '../utils/listPaging';
import { TendersSidebar } from './TendersSidebar';
import { TendersTopBar } from './TendersTopBar';

const SettingsModal = lazy(() => import('../components/settings/SettingsModal').then(({ SettingsModal }) => ({ default: SettingsModal })));
const pendingPermissions: TendersPermissions = {
  manageTeam: false,
  manageCompany: false,
  manageBilling: false,
  manageVaultPeople: false,
  viewCollectionRuns: false,
  manageEnabledAccounts: false,
};

// Moldura do módulo (escopo, seção 9.3). Responsivo: a partir de 1280 px o
// menu completo; de 768 a 1279 px, recolhido em ícones; abaixo de 768 px,
// gaveta aberta pela barra superior. As Configurações abrem em modal sobre a
// página atual (parâmetro `?config=`), pelo botão do menu lateral.

export function TendersShell({ access }: { access?: TenderAccess }) {
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pinned, setPinned] = useState(readMenuPinned);
  const userName = useLoggedUserName();
  const settings = useSettingsModal(access?.permissions ?? pendingPermissions);
  const openSettings = access && settings.items.length > 0 ? () => settings.open() : undefined;
  const routes = access ? menuRoutes(access.permissions) : [];
  const route = routeForPath(location.pathname);
  const title = route?.title ?? NOT_FOUND_TITLE;
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('aba');
  const scrollList = route?.key === 'buscar' || route?.key === 'contratos' || route?.key === 'acompanhamento' || route?.key === 'buscas'
    || route?.path === '/concorrentes'
    || (route?.key === 'concorrentes' && tab === 'contratos')
    || (route?.key === 'documentacao' && (tab === 'habilitacao' || tab === 'cofre' || tab === 'declaracoes'));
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
    params.delete(LIST_PAGE_PARAM);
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
    if (performance.getEntriesByName('tenders-shell').length === 0) performance.mark('tenders-shell');
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [drawerOpen]);

  return (
    <div className={`tenders-controls bg-slate-50 dark:bg-slate-900 md:flex ${scrollList ? 'h-dvh overflow-hidden' : 'min-h-screen'}`}>
      <aside className={`group/sidebar sticky top-0 z-40 hidden h-dvh shrink-0 self-start border-r border-[rgba(14,196,216,0.18)] shadow-sm md:flex md:flex-col ${pinned ? 'w-60' : 'w-16 hover:w-60 focus-within:w-60'}`}>
        <TendersSidebar routes={routes} labels={pinned ? 'always' : 'responsive'} onOpenSettings={openSettings} onNavigate={navigateFromMenu} />
      </aside>

      {access && drawerOpen && (
        <div className={`fixed inset-0 md:hidden ${Z_MOBILE_NAV_OVERLAY}`}>
          <div className="absolute inset-0 bg-[#040E12]/60 backdrop-blur-sm" onClick={() => setDrawerOpen(false)} aria-hidden="true" />
          <aside aria-label="Menu" className="absolute inset-y-0 left-0 flex w-64 flex-col shadow-2xl">
            <TendersSidebar routes={routes} labels="always" onNavigate={navigateFromMenu} onOpenSettings={openSettings} />
          </aside>
        </div>
      )}

      <div className={`min-w-0 flex-1${scrollList ? ' flex h-full min-h-0 flex-col [&>header]:shrink-0' : ''}`}>
        {access ? <TendersTopBar
          title={title}
          userName={userName}
          access={access}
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
            }} className="tenders-sphere max-w-28 text-xs sm:max-w-none">
              {CATALOG_SPHERES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
            </Select>
          }
          onOpenMenu={() => setDrawerOpen(true)}
        /> : (
          <header className="sticky top-0 z-30 flex h-16 items-center border-b border-white/10 bg-[#0D2E3C] px-4 text-sm font-semibold text-white lg:px-8">
            {title}
          </header>
        )}
        {/* Tokens de tela (claro e escuro) do `.config-scope`, os mesmos que o EmptyState usa. */}
        <main className={`${CONFIG_SCOPE_CLASS} px-4 py-6 sm:px-6 lg:px-8${scrollList ? ' flex min-h-0 flex-1 flex-col overflow-hidden' : ''}`}>
          <ScreenBoundary key={location.pathname}>
            <Suspense fallback={<LoadingBlock label={`Carregando ${title}…`} />}>
              <Outlet context={sphere} />
            </Suspense>
          </ScreenBoundary>
        </main>
      </div>

      {access && settings.isOpen && (
        <ScreenBoundary>
          <Suspense fallback={<p role="status" className="fixed bottom-4 right-4 z-50 rounded-lg bg-slate-950 px-4 py-2 text-sm text-white">Carregando configurações…</p>}>
            <SettingsModal
              open
              items={settings.items}
              activeItem={settings.activeItem}
              accountId={access.account.id}
              canManageCompany={access.permissions.manageCompany}
              canManageTeam={access.permissions.manageTeam}
              onSelect={settings.select}
              onClose={settings.close}
            />
          </Suspense>
        </ScreenBoundary>
      )}
    </div>
  );
}
