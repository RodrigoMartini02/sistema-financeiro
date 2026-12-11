import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PUBLIC_MEDIA } from './components/PublicMedia';

export function AboutPage() {
  return (
    <>
      <section className="public-about">
        <div className="public-wrap public-about-inner">
          <div>
            <p>A empresa</p>
            <h1>Tecnologia para simplificar o trabalho de todos os dias.</h1>
          </div>
          <img src={PUBLIC_MEDIA + 'marca.webp'} width={192} height={192} alt="Símbolo da FINGERENCE" />
        </div>
      </section>
      <section className="public-wrap public-signature public-origin">
        <h2>De onde viemos</h2>
        <div>
          <p>O Finanças nasceu para reunir receitas, parcelas da fatura e vencimentos em um só lugar. Assim fica mais fácil ver o que ainda cabe no orçamento.</p>
          <p>Nas licitações, um edital pode ser encontrado por uma pessoa e analisado por outra. O Licitações organiza essa decisão e seus prazos para a equipe.</p>
          <Link className="public-cta" to="/servicos/">Conhecer nossos serviços <ArrowRight size={18} /></Link>
        </div>
      </section>
    </>
  );
}
