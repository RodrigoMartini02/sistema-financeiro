import { ArrowLeft, FileSearch } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { EmptyState } from '@ui/components/EmptyState';
import { Button } from '@ui/components/button';
import { ContractDetailView } from '../components/ContractDetailView';
import { contractKeyFromParam } from '../utils/contractKey';

/** Contrato em página própria (/contratos/:chave), aberta também pelos links das notificações. */
export function ContractScreen() {
  const { chave } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const contractKey = contractKeyFromParam(chave);
  // Chegou por link direto (primeira página aberta no app): voltar leva para Contratos a vencer.
  const canGoBack = location.key !== 'default';

  return (
    <section>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => (canGoBack ? navigate(-1) : navigate('/contratos'))}
        className="mb-3"
        icon={<ArrowLeft size={16} aria-hidden="true" />}
      >
        Voltar
      </Button>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-6">
        {contractKey === null ? (
          <EmptyState
            icon={FileSearch}
            title="Contrato não encontrado."
            action={
              <Link to="/contratos" className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">
                Ir para Contratos a vencer
              </Link>
            }
          />
        ) : (
          <ContractDetailView contractKey={contractKey} />
        )}
      </div>
    </section>
  );
}
