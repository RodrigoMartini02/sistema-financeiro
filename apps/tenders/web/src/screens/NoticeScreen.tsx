import { ArrowLeft, FileSearch } from 'lucide-react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { EmptyState } from '@ui/components/EmptyState';
import { Button } from '@ui/components/button';
import { NoticeDetailView } from '../components/NoticeDetailView';

/** Edital em página própria (/editais/:id), aberta também pelos links das notificações. */
export function NoticeScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const noticeId = id && /^\d+$/.test(id) && Number(id) > 0 ? Number(id) : null;
  // Chegou por link direto (primeira página aberta no app): voltar leva para Editais.
  const canGoBack = location.key !== 'default';

  return (
    <section>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => (canGoBack ? navigate(-1) : navigate('/buscar'))}
        className="mb-3"
        icon={<ArrowLeft size={16} aria-hidden="true" />}
      >
        Voltar
      </Button>
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-800 sm:p-6">
        {noticeId === null ? (
          <EmptyState
            icon={FileSearch}
            title="Edital não encontrado."
            action={
              <Link to="/buscar" className="text-sm font-semibold text-brand-700 hover:underline dark:text-brand-300">
                Ir para Editais
              </Link>
            }
          />
        ) : (
          <NoticeDetailView key={noticeId} noticeId={noticeId} />
        )}
      </div>
    </section>
  );
}
