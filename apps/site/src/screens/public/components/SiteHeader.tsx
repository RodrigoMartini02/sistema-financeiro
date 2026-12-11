import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, BarChart3, ChevronDown, Menu, Radar, X } from 'lucide-react';
import { COMPANY_NAME } from '../../../brand';
import { pageOfSolution, publicPageFor } from '../../../utils/publicPages';
import { PUBLIC_MEDIA } from './PublicMedia';

const SOLUTIONS = [
  { label: 'Finanças', description: 'Gestão pessoal e empresarial', to: pageOfSolution('finance').path, icon: BarChart3 },
  { label: 'Licitações', description: 'Rastreamento e documentação', to: pageOfSolution('tenders').path, icon: Radar },
];

export function SiteHeader() {
  const { pathname } = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const products = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const current = publicPageFor(pathname).path;
  const servicesActive = current === '/servicos/' || SOLUTIONS.some(({ to }) => current === to);

  useEffect(() => {
    setMobileOpen(false);
    if (products.current) products.current.open = false;
  }, [pathname]);

  function closeNavigation() {
    setMobileOpen(false);
    if (products.current) products.current.open = false;
  }

  const currentPage = (path: string) => current === path ? 'page' as const : undefined;

  return (
    <header className="public-header">
      <a href="#conteudo-principal" className="public-skip">Pular para o conteúdo</a>
      <div className="public-wrap public-bar">
        <Link to="/" className="public-brand" aria-label="FINGERENCE, início" onClick={closeNavigation}>
          <img src={PUBLIC_MEDIA + 'marca.webp'} alt="" width={36} height={36} />{COMPANY_NAME}
        </Link>
        <button type="button" ref={trigger} className="public-menu-toggle" aria-controls="public-menu"
          aria-expanded={mobileOpen} aria-label={mobileOpen ? 'Fechar menu' : 'Abrir menu'}
          onClick={() => setMobileOpen((currentValue) => !currentValue)}>
          {mobileOpen ? <X size={23} /> : <Menu size={23} />}
        </button>
        <nav id="public-menu" className="public-nav" data-expanded={mobileOpen} aria-label="Navegação principal"
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            if (products.current?.open) {
              products.current.open = false;
              products.current.querySelector('summary')?.focus();
            } else if (mobileOpen) {
              setMobileOpen(false);
              trigger.current?.focus();
            }
          }}>
          <Link to="/" aria-current={currentPage('/')} onClick={closeNavigation}>Início</Link>
          <details className="public-services-menu" ref={products} onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
          }}>
            <summary data-active={servicesActive}>Serviços <ChevronDown size={15} aria-hidden="true" /></summary>
            <div className="public-services-popover">
              {SOLUTIONS.map(({ label, description, to, icon: Icon }) => (
                <Link key={to} to={to} aria-current={currentPage(to)} onClick={closeNavigation}>
                  <span className="public-icon"><Icon size={20} aria-hidden="true" /></span>
                  <span><strong>{label}</strong><small>{description}</small></span>
                </Link>
              ))}
              <Link className="public-all-services" to="/servicos/" aria-current={currentPage('/servicos/')} onClick={closeNavigation}>
                Todos os serviços <ArrowRight size={17} aria-hidden="true" />
              </Link>
            </div>
          </details>
          <Link to="/sobre/" aria-current={currentPage('/sobre/')} onClick={closeNavigation}>Empresa</Link>
          <Link to="/contato/" aria-current={currentPage('/contato/')} onClick={closeNavigation}>Contato</Link>
        </nav>
      </div>
    </header>
  );
}
