import { SOLUTION_NAMES } from '../../brand';
import { FINANCE_PLAN_PRICES_CENTS, formatPriceCents } from '../../utils/sitePricing';
import { PublicFilm, PublicGallery } from './components/PublicMedia';
import { ProductActions } from './components/ProductActions';
import { usePublicSite } from './components/publicSiteContext';

const PLANS = [
  { title: 'Starter', cents: FINANCE_PLAN_PRICES_CENTS.starter, description: 'Para organizar uma conta pessoal ou empresarial.',
    features: ['Receitas, despesas, cartões e parcelas', 'Assistente Juca e relatórios em PDF'] },
  { title: 'Premium', cents: FINANCE_PLAN_PRICES_CENTS.premium, description: 'Para separar contas e trabalhar com sua equipe.',
    features: ['Todos os recursos do Starter', 'Colaboradores, clientes e contratos', 'Estoque e pedidos'] },
];

const DECEMBER = { incomeCents: 1_320_000, expenseCents: 838_000 };

export function FinancePage() {
  const { startFree } = usePublicSite();
  return (
    <div className="public-finance">
      <section className="public-wrap public-finance-opening">
        <PublicFilm name="financas" label="Visão geral de lançamentos e relatórios do Finanças" />
        <div>
          <p className="public-byline">{SOLUTION_NAMES.finance}</p>
          <h1>Quanto sobra no fim do mês?</h1>
          <p className="public-lead">Reúna suas receitas, faturas e parcelas para saber o que já está comprometido e o que ainda pode gastar.</p>
          <ProductActions solution="finance" />
        </div>
      </section>
      <section className="public-wrap public-split">
        <div>
          <h2>O mês em números</h2>
          <p>Veja como as entradas e saídas compõem o saldo do mês.</p>
          <PublicGallery solution="finance" />
        </div>
        <div className="public-statement" aria-label="Exemplo de fechamento mensal">
          <dl>
            <div className="public-statement-balance">
              <dt>Saldo de dezembro</dt>
              <dd>{formatPriceCents(DECEMBER.incomeCents - DECEMBER.expenseCents)}</dd>
            </div>
            <div><dt>Entradas</dt><dd>{formatPriceCents(DECEMBER.incomeCents)}</dd></div>
            <div><dt>Saídas</dt><dd>− {formatPriceCents(DECEMBER.expenseCents)}</dd></div>
          </dl>
          <small>Valores demonstrativos</small>
        </div>
      </section>
      <section id="planos" className="public-wrap public-plans">
        <h2>Planos do Finanças</h2>
        <div className="public-plan-grid">
          {PLANS.map((plan) => (
            <article key={plan.title}>
              <h3>{plan.title}</h3>
              <p className="public-price">{formatPriceCents(plan.cents)} <small>/mês</small></p>
              <p>{plan.description}</p>
              <ul>{plan.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
              <button type="button" className="public-cta" onClick={() => startFree('finance')}>Experimentar Finanças</button>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
