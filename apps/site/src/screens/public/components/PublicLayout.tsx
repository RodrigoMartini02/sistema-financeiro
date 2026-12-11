import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavigationType, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import type { SiteSolution } from '../../../brand';
import type { GoogleLoginReturn } from '../../../services/authService';
import { sessionForSolution } from '../../../services/session';
import { LOGIN_REQUEST_PARAM } from '../../../utils/authNavigation';
import { publicPageFor } from '../../../utils/publicPages';
import { PublicSiteContext, type PublicSiteActions } from './publicSiteContext';
import { SiteFooter } from './SiteFooter';
import { SiteHeader } from './SiteHeader';
import '../public-v5.css';

const LoginModal = lazy(() => import('./LoginModal').then(({ LoginModal: modal }) => ({ default: modal })));

export interface LoginRequest {
  solution: SiteSolution;
  mode: 'login' | 'register';
  initialError?: string;
  googleCompletion?: GoogleLoginReturn['completion'];
}

/**
 * Rolagem ao trocar de página: a página nova abre no topo, e o endereço com
 * âncora (ex.: /#solucoes) desce até a seção. Voltar e avançar ficam com o
 * navegador, que devolve a posição de antes. No primeiro carregamento, só a
 * âncora é tratada: a seção só existe depois que a página monta.
 */
function useScrollOnNavigate() {
  const { pathname, hash } = useLocation();
  const navigationType = useNavigationType();
  const isFirstRender = useRef(true);

  useEffect(() => {
    const firstRender = isFirstRender.current;
    isFirstRender.current = false;

    if (navigationType === NavigationType.Pop && !firstRender) {
      return;
    }
    const target = hash ? document.getElementById(hash.slice(1)) : null;
    if (target) {
      target.scrollIntoView();
      return;
    }
    if (!firstRender) {
      window.scrollTo(0, 0);
    }
  }, [pathname, hash, navigationType]);
}

/**
 * Moldura do site: cabeçalho, rodapé e o login de cada solução (plano
 * .plans/site-novo.md). As vitrines ficam fora dela.
 */
export function PublicLayout({ initialLogin }: { initialLogin?: LoginRequest }) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const pageSolution = publicPageFor(pathname).solution;
  const [login, setLogin] = useState<LoginRequest | null>(initialLogin ?? null);

  const openLogin = useCallback((request: LoginRequest, preserveOrigin = false) => {
    if (request.solution === 'finance' && !preserveOrigin) {
      sessionForSolution('finance').setLoginOrigin('app');
    }
    setLogin(request);
  }, []);

  const closeLogin = useCallback(() => setLogin(null), []);

  useScrollOnNavigate();
  useEffect(() => {
    if (!performance.getEntriesByName('site-public-ready').length) performance.mark('site-public-ready');
  }, []);

  // `?entrar=1` na página de uma solução (acesso a uma rota protegida sem sessão):
  // abre o login correspondente e limpa o endereço. Nas
  // páginas da empresa, é ignorado.
  useEffect(() => {
    const params = new URLSearchParams(search);
    if (pageSolution === null || !params.has(LOGIN_REQUEST_PARAM)) {
      return;
    }
    params.delete(LOGIN_REQUEST_PARAM);
    const remaining = params.toString();
    navigate({ pathname, search: remaining ? `?${remaining}` : '' }, { replace: true });
    // O assistente de Finanças já marcou sua origem antes de vir ao site.
    openLogin({ solution: pageSolution, mode: 'login' }, true);
  }, [navigate, openLogin, pageSolution, pathname, search]);

  const actions = useMemo<PublicSiteActions>(
    () => ({
      enter: (solution) => openLogin({ solution, mode: 'login' }),
      startFree: (solution) => openLogin({ solution, mode: 'register' }),
    }),
    [openLogin],
  );

  return (
    <PublicSiteContext.Provider value={actions}>
      <div className="public-v5 flex min-h-screen flex-col" data-site-version="5.5">
        <SiteHeader />
        <main id="conteudo-principal" tabIndex={-1} className="flex-1">
          <Outlet />
        </main>
        <SiteFooter />
      </div>
      {login && (
        <Suspense fallback={
          <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-950/25" role="status">
            <p className="rounded-lg bg-white px-5 py-3 text-sm text-slate-950 shadow-lg">Abrindo acesso…</p>
          </div>
        }>
          <LoginModal isOpen solution={login.solution} initialMode={login.mode} initialError={login.initialError}
            googleCompletion={login.googleCompletion} onClose={closeLogin} />
        </Suspense>
      )}
    </PublicSiteContext.Provider>
  );
}
