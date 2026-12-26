import { Suspense, useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { Select } from '@ui/components/form';
import { CONFIG_SCOPE_CLASS } from '@ui/components/configTokens';
import { Z_MOBILE_NAV_OVERLAY } from '@ui/components/zIndex';
import { LoadingBlock } from '../components/LoadStates';
import { PendingDocumentsBanner, PendingDocumentsPanel } from '../components/PendingDocuments';
import { ScreenBoundary } from '../components/ScreenBoundary';
import { useLoggedUserName } from '../hooks/useLoggedUserName';
import { legacyTarget, visibleSettingsItems } from '../utils/settings';
import type { TenderAccess } from '../hooks/useTenderAccess';
import {
  readMenuPinned,
  readSessionCatalogSphere,
  writeMenuPinned,
  writeSessionCatalogSphere,
} from '../services/session';
import { CATALOG_SPHERES, catalogSphereFromUrl, parseCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';
import { PENDING_DOCUMENTS_PATH, requiresCompleteDocuments } from '../utils/documentGate';
import { NOT_FOUND_TITLE, menuRoutes, routeForPath } from '../utils/navigation';
import { LIST_PAGE_PARAM } from '../utils/listPaging';
import { TendersSidebar } from './TendersSidebar';
import { TendersTopBar } from './TendersTopBar';

// O botão da barra superior alterna a navegação em ícones no desktop e a gaveta no celular.

export function TendersShell({ access, onDocumentsComplete }: { access?: TenderAccess; onDocumentsComplete: () => void }) {
  const location = useLocation();
  // Documento obrigatório pendente: a faixa avisa em todas as telas; a preparação e o Comercial mostram a lista no lugar.
  const documentsPending = access?.documentsPending ?? 0;
  const documentsGated = documentsPending > 0 && requiresCompleteDocuments(location.pathname);
  const onPendingPage = routeForPath(location.pathname)?.path === PENDING_DOCUMENTS_PATH;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [pinned, setPinned] = useState(readMenuPinned);
  const userName = useLoggedUserName();
  const settings = access ? visibleSettingsItems(access.permissions) : [];
  const redirect = access
    ? legacyTarget(location.pathname.replace(/\/$/, '') || '/', location.search, access.permissions)
    : null;
  const routes = access ? menuRoutes(access.permissions) : [];
  const route = routeForPath(location.pathname);
  const title = settings.find((item) => item.path === location.pathname)?.label ?? route?.title ?? NOT_FOUND_TITLE;
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('aba');
  const searchList = route?.key === 'buscar' || route?.key === 'contratos';
  const scrollList =
    searchList ||
    route?.key === 'acompanhamento' ||
    route?.key === 'buscas' ||
    route?.path === '/concorrentes' ||
    (route?.key === 'concorrentes' && tab === 'contratos');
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

  if (redirect) return <Navigate replace to={{ ...redirect, hash: location.hash }} />;
  return (
    <div
      className={`tenders-controls bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-slate-100 md:flex ${scrollList ? 'h-dvh overflow-hidden' : 'min-h-screen'}`}
    >
      <aside
        id="tenders-desktop-menu"
        className={`sticky top-0 z-40 hidden h-dvh shrink-0 self-start border-r border-[rgba(14,196,216,0.18)] shadow-sm md:flex md:flex-col ${pinned ? 'w-60' : 'w-16'}`}
      >
        <TendersSidebar
          routes={routes}
          expanded={pinned}
          settings={settings}
          expand={() => {
            writeMenuPinned(true);
            setPinned(true);
          }}
          onNavigate={navigateFromMenu}
        />
      </aside>

      {access && drawerOpen && (
        <div className={`fixed inset-x-0 bottom-0 top-16 md:hidden ${Z_MOBILE_NAV_OVERLAY}`}>
          <div className="absolute inset-0 bg-[#040E12]/60 backdrop-blur-sm" aria-hidden="true" />
          <aside
            id="tenders-mobile-menu"
            aria-label="Menu"
            className="absolute inset-y-0 left-0 flex w-64 max-w-full flex-col shadow-2xl"
          >
            <TendersSidebar
              routes={routes}
              expanded
              onNavigate={navigateFromMenu}
              settings={settings}
              expand={() => {
                writeMenuPinned(true);
                setPinned(true);
              }}
            />
          </aside>
        </div>
      )}

      <div className={`min-w-0 flex-1${scrollList ? ' flex h-full min-h-0 flex-col [&>header]:shrink-0' : ''}`}>
        {access ? (
          <TendersTopBar
            title={title}
            userName={userName}
            access={access}
            onToggleDesktopMenu={() => {
              writeMenuPinned(!pinned);
              setPinned(!pinned);
            }}
            desktopMenuOpen={pinned}
            sphereControl={
              <Select
                aria-label="Esfera"
                value={sphere}
                onChange={(event) => {
                  const next = parseCatalogSphere(event.target.value);
                  if (next) selectSphere(next);
                }}
                className="tenders-sphere max-w-28 text-xs sm:max-w-none"
              >
                {CATALOG_SPHERES.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            }
            mobileMenuOpen={drawerOpen}
            onToggleMobileMenu={() => setDrawerOpen((open) => !open)}
          />
        ) : (
          <header className="sticky top-0 z-30 flex h-16 items-center border-b border-white/10 bg-[#0D2E3C] px-4 text-sm font-semibold text-white lg:px-8">
            {title}
          </header>
        )}
        {/* Tokens de tela (claro e escuro) do `.config-scope`, os mesmos que o EmptyState usa. */}
        <main
          className={`${CONFIG_SCOPE_CLASS} px-4 py-6 sm:px-6 ${searchList ? 'lg:px-3' : 'lg:px-8'}${scrollList ? ' flex min-h-0 flex-1 flex-col overflow-hidden' : ''}`}
        >
          {documentsPending > 0 && !documentsGated && !onPendingPage && <PendingDocumentsBanner pending={documentsPending} />}
          <ScreenBoundary key={access?.account.id + ':' + location.pathname}>
            <Suspense fallback={<LoadingBlock label={`Carregando ${title}…`} />}>
              {access && documentsGated
                ? <PendingDocumentsPanel access={access} onComplete={onDocumentsComplete} gated />
                : <Outlet context={sphere} />}
            </Suspense>
          </ScreenBoundary>
        </main>
      </div>
    </div>
  );
}
