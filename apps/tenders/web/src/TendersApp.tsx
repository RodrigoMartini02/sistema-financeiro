import { CustomersScreen } from './screens/CustomersScreen';
import { lazy, Suspense, useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Navigate, Route, Routes, useParams, useSearchParams } from 'react-router-dom';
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
import { tendersQueryKeys } from './services/queryKeys';
import { subscribeToDocumentsPending } from './services/tendersApi';
import { expiredInfoFrom, resolveGateState } from './utils/gateState';
import { TENDERS_LOGIN_ADDRESS } from './utils/loginAddress';
import { visibleSettingsItems } from './utils/settings';

const CnpjScreen = lazy(() => import('./screens/CnpjScreen').then(({ CnpjScreen }) => ({ default: CnpjScreen })));
const CompetitorsScreen = lazy(() =>
  import('./screens/CompetitorsScreen').then(({ CompetitorsScreen }) => ({ default: CompetitorsScreen })),
);
const CompetitorScreen = lazy(() =>
  import('./screens/CompetitorScreen').then(({ CompetitorScreen }) => ({ default: CompetitorScreen })),
);
const ContractScreen = lazy(() =>
  import('./screens/ContractScreen').then(({ ContractScreen }) => ({ default: ContractScreen })),
);
const DocumentsScreen = lazy(() => import('./screens/DocumentsScreen'));
const QuotesScreen = lazy(() => import('./screens/QuotesScreen'));
const ProductsScreen = lazy(() => import('./screens/ProductsScreen'));
const SettingsScreen = lazy(() => import('./screens/SettingsScreen'));
const ExpiredScreen = lazy(() =>
  import('./screens/GateScreens').then(({ ExpiredScreen }) => ({ default: ExpiredScreen })),
);
const NoAccessScreen = lazy(() =>
  import('./screens/GateScreens').then(({ NoAccessScreen }) => ({ default: NoAccessScreen })),
);
const PendingDocumentsScreen = lazy(() =>
  import('./screens/GateScreens').then(({ PendingDocumentsScreen }) => ({ default: PendingDocumentsScreen })),
);
const NoticeScreen = lazy(() =>
  import('./screens/NoticeScreen').then(({ NoticeScreen }) => ({ default: NoticeScreen })),
);
const SavedSearchesScreen = lazy(() =>
  import('./screens/SavedSearchesScreen').then(({ SavedSearchesScreen }) => ({ default: SavedSearchesScreen })),
);
const TrackingScreen = lazy(() =>
  import('./screens/TrackingScreen').then(({ TrackingScreen }) => ({ default: TrackingScreen })),
);

function LegacyFavorites() {
  const [params] = useSearchParams();
  const sphere = params.get('sphere');
  const contracts = params.get('aba') === 'contratos';
  const next = new URLSearchParams(contracts ? { favoritos: '1' } : {});
  if (sphere) next.set('sphere', sphere);
  return <Navigate to={{ pathname: contracts ? '/contratos' : '/acompanhamento', search: next.toString() }} replace />;
}

/** A antiga tela "Preparar licitação": as exigências ficam em Documentos, com o edital selecionado. */
function LegacyPreparation() {
  const id = Number(useParams().id);
  const [params] = useSearchParams();
  const area = params.get('area');
  const next = new URLSearchParams({ aba: area === 'declaracoes' || area === 'proposta' ? area : 'habilitacao' });
  if (Number.isSafeInteger(id) && id > 0) next.set('edital', String(id));
  const focus = params.get('foco');
  if (focus) next.set('foco', focus);
  return <Navigate to={{ pathname: '/documentos', search: next.toString() }} replace />;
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
    documentsPending: access.data?.documentsPending,
  });
  // Documento obrigatório pendente (task F): a API recusa com um código próprio; o acesso é conferido de novo e,
  // se ainda faltar, o app volta à tela de pendências.
  const recheckAccess = useCallback(() => void queryClient.invalidateQueries({ queryKey: tendersQueryKeys.access }), [queryClient]);
  useEffect(() => subscribeToDocumentsPending(recheckAccess), [recheckAccess]);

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

  if (state === 'documentsPending' && access.data) {
    return (
      <ScreenBoundary>
        <Suspense fallback={<LoadingBlock label="Conferindo acesso…" />}>
          <PendingDocumentsScreen accountId={access.data.account.id} accountName={access.data.account.name}
            titular={access.data.role === 'TITULAR'} onComplete={recheckAccess} />
        </Suspense>
      </ScreenBoundary>
    );
  }
  if (state === 'memberWithoutAccess' || state === 'expired') {
    return (
      <ScreenBoundary>
        <Suspense fallback={<LoadingBlock label="Conferindo acesso…" />}>
          {state === 'memberWithoutAccess' ? (
            <NoAccessScreen />
          ) : (
            <ExpiredScreen
              info={expiredInfoFrom(access.error?.data)}
              message={access.error?.message ?? NETWORK_ERROR_MESSAGE}
            />
          )}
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
            <Route path="clientes" element={<CustomersScreen />} />
            <Route path="produtos" element={<ProductsScreen />} />
            <Route path="materiais" element={<Navigate replace to="/produtos" />} />
            <Route path="tabelas-de-precos" element={
              <Navigate replace to={activeAccess.permissions.manageCompany ? '/configuracoes/regras-de-precificacao' : '/orcamentos'} />
            } />
            <Route path="orcamentos" element={<QuotesScreen />} />
            <Route path="documentos" element={<DocumentsScreen />} />
            <Route path="editais/:id/preparacao" element={<LegacyPreparation />} />
            {visibleSettingsItems(activeAccess.permissions).map((item) => (
              <Route
                key={item.id}
                path={item.path.slice(1)}
                element={
                  item.id === 'timbrados' || item.id === 'modelos-documentos' ? (
                    <DocumentsScreen mode={item.id === 'timbrados' ? 'letterhead' : 'template'} />
                  ) : (
                    <SettingsScreen page={item.id} access={activeAccess} />
                  )
                }
              />
            ))}
            <Route path="*" element={<NotFoundScreen />} />
          </>
        ) : (
          <Route
            path="*"
            element={
              state === 'error' ? (
                <LoadError
                  title="Não foi possível abrir Licitações"
                  message={access.error?.message ?? NETWORK_ERROR_MESSAGE}
                  onRetry={() => void access.refetch()}
                  retrying={access.isFetching}
                />
              ) : (
                <LoadingBlock label={state === 'login' ? 'Abrindo o login…' : 'Conferindo acesso…'} />
              )
            }
          />
        )}
      </Route>
    </Routes>
  );
}
