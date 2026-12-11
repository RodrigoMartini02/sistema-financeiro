import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PublicFilm } from './components/PublicMedia';

export function HomePage() {
  return (
    <>
      <section className="public-cinema">
        <div className="public-wrap public-cinema-inner">
          <div>
            <h1>Tempo para planejar o próximo passo.</h1>
            <p>A FINGERENCE desenvolve sistemas que organizam informações e automatizam o trabalho repetitivo.</p>
            <Link className="public-cta" to="/servicos/">Conheça nossos serviços <ArrowRight size={18} /></Link>
          </div>
          <PublicFilm name="institucional" label="Planejamento e automação em uma sequência de fichas" />
        </div>
      </section>
      <section className="public-wrap public-signature">
        <h2>A FINGERENCE</h2>
        <div>
          <p>Nosso trabalho começa com uma pergunta simples: o que precisa ser conferido, lembrado ou digitado de novo todos os dias? É a partir dessas rotinas que desenhamos cada sistema.</p>
          <Link className="public-text-link" to="/sobre/">Conhecer a empresa <ArrowRight size={18} /></Link>
        </div>
      </section>
    </>
  );
}
