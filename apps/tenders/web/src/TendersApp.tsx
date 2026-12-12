import { lazy, Suspense, useEffect, useRef, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, Route, Routes, useSearchParams } from 'react-router-dom';
import { LoadError, LoadingBlock } from './components/LoadStates';
import { ScreenBoundary } from './components/ScreenBoundary';
import { useTenderAccess } from './hooks/useTenderAccess';
import { TendersShell } from './layout/TendersShell';
import { ContractsScreen } from './screens/ContractsScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { NotFoundScreen } from './screens/NotFoundScreen';
import { SearchScreen } from './screens/SearchScreen';
import { getToken, rememberLoginDestination, subscribeToSession } from './services/session';
import { NETWORK_ERROR_MESSAGE } from './services/tendersApiError';
import { expiredInfoFrom, resolveGateState } from './utils/gateState';
import { TENDERS_LOGIN_ADDRESS } from './utils/loginAddress';
import { settingsRouteTarget } from './utils/settings';

const CnpjScreen = lazy(() => import('./screens/CnpjScreen').then(({ CnpjScreen }) => ({ default: CnpjScreen })));
const CompetitorsScreen = lazy(() => import('./screens/CompetitorsScreen').then(({ CompetitorsScreen }) => ({ default: CompetitorsScreen })));
const CompetitorScreen = lazy(() => import('./screens/CompetitorScreen').then(({ CompetitorScreen }) => ({ default: CompetitorScreen })));
const ContractScreen = lazy(() => import('./screens/ContractScreen').then(({ ContractScreen }) => ({ default: ContractScreen })));
const DocumentationScreen = lazy(() => import('./screens/DocumentationScreen').then(({ DocumentationScreen }) => ({ default: DocumentationScreen })));
const PeopleScreen = lazy(() => import('./components/VaultPeopleTab').then(({ VaultPeopleTab }) => ({ default: VaultPeopleTab })));
const SanctionsScreen = lazy(() => import('./components/SanctionsTab').then(({ SanctionsTab }) => ({ default: SanctionsTab })));
const ExpiredScreen = lazy(() => import('./screens/GateScreens').then(({ ExpiredScreen }) => ({ default: ExpiredScreen })));
const NoAccessScreen = lazy(() => import('./screens/GateScreens').then(({ NoAccessScreen }) => ({ default: NoAccessScreen })));
const NoticeScreen = lazy(() => import('./screens/NoticeScreen').then(({ NoticeScreen }) => ({ default: NoticeScreen })));
const SavedSearchesScreen = lazy(() => import('./screens/SavedSearchesScreen').then(({ SavedSearchesScreen }) => ({ default: SavedSearchesScreen })));
const TrackingScreen = lazy(() => import('./screens/TrackingScreen').then(({ TrackingScreen }) => ({ default: TrackingScreen })));

function LegacyFavorites() {
  const [params] = useSearchParams();
  const sphere = params.get('sphere');
  const contracts = params.get('aba') === 'contratos';
  const next = new URLSearchParams(contracts ? { favoritos: '1' } : {});
  if (sphere) next.set('sphere', sphere);
  return <Navigate to={{ pathname: contracts ? '/contratos' : '/acompanhamento', search: next.toString() }} replace />;
}

/** App de Licitações: entrada no módulo (sessão e acesso) e rotas dentro da moldura. */
export function TendersApp() {
  const hasToken = Boolean(useSyncExternalStore(subscribeToSession, getToken));
  const queryClient = useQueryClient();
  const redirecting = useRef(false);
  const access = useTenderAccess(hasToken);
  const state = resolveGateState({
    hasToken,
    accessStatus: access.status,
    errorStatus: access.error?.status ?? null,
  });

  useEffect(() => {
    if (state === 'ready' && performance.getEntriesByName('tenders-access-ready').length === 0) {
      performance.mark('tenders-access-ready');
    }
  }, [state]);

  useEffect(() => {
    if (state !== 'login' || redirecting.current) return;
    redirecting.current = true;
    queryClient.clear();
    const { pathname, search, hash } = window.location;
    rememberLoginDestination(pathname + search + hash);
    window.location.replace(TENDERS_LOGIN_ADDRESS);
  }, [state, queryClient]);

  if (state === 'memberWithoutAccess' || state === 'expired') {
    return (
      <ScreenBoundary>
        <Suspense fallback={<LoadingBlock label="Conferindo acesso…" />}>
          {state === 'memberWithoutAccess' ? <NoAccessScreen /> :
            <ExpiredScreen info={expiredInfoFrom(access.error?.data)} message={access.error?.message ?? NETWORK_ERROR_MESSAGE} />}
        </Suspense>
      </ScreenBoundary>
    );
  }
  const activeAccess = state === 'ready' ? access.data : undefined;
  return (
    <Routes>
      <Route element={<TendersShell access={activeAccess} />}>
        {activeAccess ? (
          <>
            <Route index element={<DashboardScreen />} />
            <Route path="buscar" element={<SearchScreen />} />
            <Route path="contratos" element={<ContractsScreen />} />
            <Route path="contratos/:chave" element={<ContractScreen />} />
            <Route path="concorrentes" element={<CompetitorsScreen />} />
            <Route path="concorrentes/:cnpj" element={<CompetitorScreen />} />
            <Route path="cnpj/:cnpj" element={<CnpjScreen />} />
            <Route path="editais/:id" element={<NoticeScreen />} />
            <Route path="buscas" element={<SavedSearchesScreen />} />
            <Route path="favoritos" element={<LegacyFavorites />} />
            <Route path="acompanhamento" element={<TrackingScreen />} />
            <Route path="documentacao" element={<DocumentationScreen />} />
            <Route path="pessoas" element={activeAccess.permissions.manageVaultPeople
              ? <PeopleScreen /> : <Navigate to="/documentacao?aba=habilitacao" replace />} />
            <Route path="sancoes" element={<SanctionsScreen />} />
            {/* O Mercado Pago volta por aqui depois da cobrança e abre Configurações. */}
            <Route path="configuracoes" element={<Navigate to={settingsRouteTarget(activeAccess.permissions)} replace />} />
            <Route path="admin/contas" element={<Navigate to="/?config=contas" replace />} />
            <Route path="*" element={<NotFoundScreen />} />
          </>
        ) : <Route path="*" element={
          state === 'error' ?
            <LoadError title="Não foi possível abrir Licitações" message={access.error?.message ?? NETWORK_ERROR_MESSAGE}
              onRetry={() => void access.refetch()} retrying={access.isFetching} /> :
            <LoadingBlock label={state === 'login' ? 'Abrindo o login…' : 'Conferindo acesso…'} />
        } />}
      </Route>
    </Routes>
  );
}
