import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { SITE_SOLUTIONS } from '../../brand';
import { pageOfSolution } from '../../utils/publicPages';
import { PUBLIC_MEDIA } from './components/PublicMedia';

const SERVICES = {
  finance: {
    title: 'Finanças',
    audience: 'Gestão pessoal e empresarial',
    description: 'Receitas, faturas e compromissos dos próximos meses.',
    cover: 'financas-capa.webp',
  },
  tenders: {
    title: 'Licitações',
    audience: 'Vendas ao setor público',
    description: 'Licitações do seu ramo, contratos de concorrentes e documentos para participar.',
    cover: 'licitacoes-capa.webp',
  },
} as const;

export function ServicesPage() {
  return (
    <section className="public-wrap public-directory">
      <h1>Serviços</h1>
      {SITE_SOLUTIONS.map((solution) => {
        const service = SERVICES[solution];
        return (
          <Link key={solution} to={pageOfSolution(solution).path} className="public-directory-row">
            <img src={PUBLIC_MEDIA + service.cover} alt="" width={180} height={118} />
            <div>
              <small>{service.audience}</small>
              <h2>{service.title}</h2>
              <p>{service.description}</p>
            </div>
            <ArrowRight size={22} aria-hidden="true" />
          </Link>
        );
      })}
    </section>
  );
}
