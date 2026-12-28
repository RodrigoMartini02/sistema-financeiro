import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import { AppProvider } from '@ui/context/AppContext';
import { ConfirmProvider } from '@ui/context/ConfirmContext';
import { FirstAccessGuideProvider } from '@ui/context/FirstAccessGuideContext';
import { AboutPage } from './screens/public/AboutPage';
import { ContactPage } from './screens/public/ContactPage';
import { FinancePage } from './screens/public/FinancePage';
import { HomePage } from './screens/public/HomePage';
import { LegalPage } from './screens/public/LegalPage';
import { ServicesPage } from './screens/public/ServicesPage';
import { TendersPage } from './screens/public/TendersPage';
import { PublicLayout, type LoginRequest } from './screens/public/components/PublicLayout';
import { PublicSeo } from './screens/public/components/PublicSeo';
import { CookieBanner } from './components/CookieBanner';
import { CONSENT_RESOLVED_EVENT, getConsent } from './utils/cookieConsent';
import { InstallPwaBanner } from './components/InstallPwaBanner';
import { UpdatePwaBanner } from '@ui/pwa/UpdatePwaBanner';
import { trackPageView } from '@finance/services/analyticsService';
import type { GoogleLoginReturn } from './services/authService';
import { openProductSession } from './services/session';

const StorefrontPage = lazy(() => import('@finance/screens/public/storefront/StorefrontPage')
  .then(({ StorefrontPage: page }) => ({ default: page })));
const StorefrontCartPage = lazy(() => import('@finance/screens/public/storefront/StorefrontCartPage')
  .then(({ StorefrontCartPage: page }) => ({ default: page })));
const StorefrontCheckoutPage = lazy(() => import('@finance/screens/public/storefront/StorefrontCheckoutPage')
  .then(({ StorefrontCheckoutPage: page }) => ({ default: page })));
const StorefrontOrderPage = lazy(() => import('@finance/screens/public/storefront/StorefrontOrderPage')
  .then(({ StorefrontOrderPage: page }) => ({ default: page })));

/** Vitrine de uma loja (link novo ou antigo) e as páginas dela: são da empresa, não do FINGERENCE. */
function isStorefrontPath(pathname: string): boolean {
  return /^\/(loja|catalogo)\/[^/]+(\/.*)?$/.test(pathname);
}

/**
 * Partes do site do FINGERENCE que não entram na vitrine: SEO, contagem de
 * acessos, aviso de cookies e o convite para instalar o app.
 */
function MarketingSiteOnly({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return isStorefrontPath(pathname) ? null : <>{children}</>;
}

function PublicPageTracker() {
  const { pathname } = useLocation();

  useEffect(() => {
    const trackWithConsent = () => {
      if (getConsent() === 'all') trackPageView(pathname);
    };
    trackWithConsent();
    window.addEventListener(CONSENT_RESOLVED_EVENT, trackWithConsent);
    return () => window.removeEventListener(CONSENT_RESOLVED_EVENT, trackWithConsent);
  }, [pathname]);

  return null;
}

function PublicSite({ initialLogin }: { initialLogin?: LoginRequest }) {
  return (
    <BrowserRouter>
      <MarketingSiteOnly>
        <PublicPageTracker />
        <PublicSeo />
      </MarketingSiteOnly>
      <Suspense fallback={<p className="p-6 text-center" role="status">Carregando página…</p>}>
      <Routes>
        {/* Site da empresa (plano .plans/site-novo.md), dentro da moldura comum. */}
        <Route element={<PublicLayout initialLogin={initialLogin} />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/index.html" element={<HomePage />} />
          <Route path="/servicos" element={<ServicesPage />} />
          <Route path="/financas" element={<FinancePage />} />
          <Route path="/licitacoes" element={<TendersPage />} />
          <Route path="/sobre" element={<AboutPage />} />
          <Route path="/contato" element={<ContactPage />} />
          <Route path="/termos" element={<LegalPage type="termos" />} />
          <Route path="/privacidade" element={<LegalPage type="privacidade" />} />
          <Route path="*" element={<HomePage />} />
        </Route>
        <Route path="/loja/:storefront" element={<StorefrontPage />} />
        <Route path="/loja/:storefront/sacola" element={<StorefrontCartPage />} />
        <Route path="/loja/:storefront/checkout" element={<StorefrontCheckoutPage />} />
        <Route path="/loja/:storefront/pedido/:pedidoId" element={<StorefrontOrderPage />} />
        {/* Link antigo da vitrine, com o código: continua abrindo a mesma loja. */}
        <Route path="/catalogo/:storefront" element={<StorefrontPage />} />
      </Routes>
      </Suspense>
      <MarketingSiteOnly>
        <CookieBanner />
        <InstallPwaBanner />
      </MarketingSiteOnly>
    </BrowserRouter>
  );
}

function PublicSiteProviders({ initialLogin }: { initialLogin?: LoginRequest }) {
  return (
    <AppProvider>
      <ConfirmProvider>
        <FirstAccessGuideProvider>
          <PublicSite initialLogin={initialLogin} />
          <UpdatePwaBanner />
        </FirstAccessGuideProvider>
      </ConfirmProvider>
    </AppProvider>
  );
}

function TendersGoogleReturn({ completion }: Pick<GoogleLoginReturn, 'completion'>) {
  const [error, setError] = useState('');
  const [needsSignup, setNeedsSignup] = useState(false);

  useEffect(() => {
    let active = true;
    void completion.then((result) => {
      if (!active) return;
      if ('error' in result) {
        setError(result.error);
        return;
      }
      if ('signup' in result) {
        setNeedsSignup(true);
        return;
      }
      openProductSession('tenders', result.session.token, result.session.usuario, true);
    }).catch(() => {
      if (active) setError('Não foi possível abrir sua sessão. Tente entrar novamente.');
    });
    return () => { active = false; };
  }, [completion]);

  if (needsSignup) {
    // E-mail do Google sem conta: a janela abre no cadastro da empresa, com os dados deste mesmo retorno.
    return <PublicSiteProviders initialLogin={{ solution: 'tenders', mode: 'register', googleCompletion: completion }} />;
  }
  if (error) {
    return <PublicSiteProviders initialLogin={{ solution: 'tenders', mode: 'login', initialError: error }} />;
  }
  return (
    <main className="grid min-h-dvh place-items-center bg-[#f8fbfb] p-4 text-slate-950">
      <p role="status" className="text-center text-sm font-medium">Concluindo entrada em Licitações…</p>
    </main>
  );
}

/** Site da empresa e vitrines públicas, incl. a entrada de cada produto. */
export function SiteApp({ googleLogin }: { googleLogin: GoogleLoginReturn | null }) {
  if (googleLogin?.solution === 'tenders') {
    return <TendersGoogleReturn completion={googleLogin.completion} />;
  }
  const initialLogin = googleLogin
    ? { solution: 'finance', mode: 'login', googleCompletion: googleLogin.completion } satisfies LoginRequest
    : undefined;
  return <PublicSiteProviders initialLogin={initialLogin} />;
}
