import { Bookmark, Building2, CalendarClock, ClipboardList, FolderLock, Heart, LayoutDashboard, Radar, Search, Settings, ShieldCheck, Users, type LucideIcon } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { Fragment } from 'react';
import type { TendersRoute, TendersRouteKey } from '../utils/navigation';

// Menu lateral do módulo, no estilo do app de finanças (AppShell). No modo
// `responsive`, os rótulos só aparecem a partir de 1280 px (menu recolhido em
// ícones de 768 a 1279 px); na gaveta do celular, sempre. "Configurações" não é
// uma página: é um botão no pé do menu que abre o modal (só para quem tem alguma seção).

const ICONS: Record<TendersRouteKey, LucideIcon> = {
  dashboard: LayoutDashboard,
  buscar: Search,
  contratos: CalendarClock,
  contrato: CalendarClock,
  concorrentes: Radar,
  cnpj: Building2,
  edital: Search,
  buscas: Bookmark,
  favoritos: Heart,
  acompanhamento: ClipboardList,
  documentacao: FolderLock,
  pessoas: Users,
  sancoes: ShieldCheck,
  configuracoes: Settings,
  contas: Building2,
};

interface TendersSidebarProps {
  routes: TendersRoute[];
  labels: 'responsive' | 'always';
  onNavigate?: () => void;
  /** Abre as Configurações em modal; sem ela (pessoa sem nenhuma seção), o botão não aparece. */
  onOpenSettings?: () => void;
}

export function TendersSidebar({ routes, labels, onNavigate, onOpenSettings }: TendersSidebarProps) {
  const labelClass = labels === 'always' ? '' : 'hidden group-hover/sidebar:inline group-focus-within/sidebar:inline';
  return (
    <div className="flex h-full flex-col bg-[#0D2E3C]">
      <div className="border-b border-[rgba(14,196,216,0.15)] bg-[#0A2530] px-3 py-5 xl:px-5">
        <div className="flex min-h-10 items-center gap-3 overflow-hidden">
          <img src={`${import.meta.env.BASE_URL}icons/fingerence-logo.webp`} alt="" className="h-10 w-10 shrink-0 object-contain" />
          <div className={labelClass}>
            <p
              className="leading-none tracking-[0.22em] text-[#E8F4F5]"
              style={{ fontFamily: "'Cinzel', serif", fontSize: '11px', fontWeight: 600, fontStyle: 'italic' }}
            >
              Fin-Gerence
            </p>
            <p className="mt-1 text-[10px] font-medium text-[rgba(14,196,216,0.55)]">Licitações</p>
          </div>
        </div>
      </div>

      <nav aria-label="Menu de Licitações" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-3 xl:px-3">
        <p className={`${labelClass} px-3 pb-2 text-xs font-semibold text-slate-300`}>Rastreador</p>
        {routes.map((route) => {
          const Icon = ICONS[route.key];
          return (
            <Fragment key={route.key}>
              {route.key === 'documentacao' && <p className={`${labelClass} mb-2 mt-5 px-3 text-xs font-semibold text-slate-300`}>Licitação</p>}
              <NavLink
                to={route.path}
                end={route.path === '/'}
                onClick={onNavigate}
                title={route.title}
                aria-label={labels === 'always' ? undefined : route.title}
                className={({ isActive }) =>
                  [
                    'relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0EC4D8]',
                    'shrink-0 whitespace-nowrap',
                    isActive
                      ? 'bg-[rgba(14,196,216,0.10)] font-semibold text-[#0EC4D8]'
                      : 'text-[#E8F4F5] hover:bg-[rgba(14,196,216,0.06)]',
                  ].join(' ')
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && <span className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-r-full bg-[#0EC4D8]" />}
                    <Icon size={17} className="shrink-0" aria-hidden="true" />
                    <span className={labelClass}>{route.title}</span>
                  </>
                )}
              </NavLink>
            </Fragment>
          );
        })}
      </nav>

      {onOpenSettings && (
        <div className="border-t border-[rgba(14,196,216,0.15)] px-2 py-3 xl:px-3">
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              onOpenSettings();
            }}
            title="Configurações"
            aria-label={labels === 'always' ? undefined : 'Configurações'}
            aria-haspopup="dialog"
            className={[
              'flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-[#E8F4F5] transition hover:bg-[rgba(14,196,216,0.06)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0EC4D8]',
              'whitespace-nowrap',
            ].join(' ')}
          >
            <Settings size={17} className="shrink-0" aria-hidden="true" />
            <span className={labelClass}>Configurações</span>
          </button>
        </div>
      )}
    </div>
  );
}
