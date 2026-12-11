import { Link } from 'react-router-dom';
import { COMPANY_NAME } from '../../../brand';
import { PUBLIC_MEDIA } from './PublicMedia';

export function SiteFooter() {
  return (
    <footer className="public-footer">
      <div className="public-wrap public-footer-inner">
        <Link to="/" className="public-brand" aria-label="FINGERENCE, início">
          <img src={PUBLIC_MEDIA + 'marca.webp'} alt="" width={36} height={36} />{COMPANY_NAME}
        </Link>
        <nav aria-label="Rodapé">
          <Link to="/sobre/">Empresa</Link>
          <Link to="/contato/">Contato</Link>
          <Link to="/termos/">Termos de uso</Link>
          <Link to="/privacidade/">Privacidade</Link>
        </nav>
      </div>
    </footer>
  );
}
