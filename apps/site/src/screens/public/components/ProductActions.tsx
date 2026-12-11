import { ArrowRight } from 'lucide-react';
import { type SiteSolution } from '../../../brand';
import { FREE_TRIAL_DAYS } from '../../../utils/sitePricing';
import { usePublicSite } from './publicSiteContext';

export function ProductActions({ solution }: { solution: SiteSolution }) {
  const { enter, startFree } = usePublicSite();
  return (
    <div className="public-actions">
      <button type="button" className="public-cta" onClick={() => startFree(solution)}>
        Testar por {FREE_TRIAL_DAYS} dias <ArrowRight size={18} aria-hidden="true" />
      </button>
      <button type="button" className="public-text-link" onClick={() => enter(solution)}>
        {solution === 'finance' ? 'Entrar no Finanças' : 'Entrar em Licitações'}
      </button>
    </div>
  );
}
