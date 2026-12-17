import {
  Bookmark,
  Building2,
  FileSpreadsheet,
  TableProperties,
  Boxes,
  FolderOpen,
  CalendarClock,
  ClipboardList,
  FilePenLine,
  ChevronDown,
  Heart,
  LayoutDashboard,
  Radar,
  Search,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { NavLink, useLocation } from 'react-router-dom';
import { Fragment, useEffect, useState } from 'react';
import type { TendersRoute, TendersRouteKey } from '../utils/navigation';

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
  preparacao: ClipboardList,
  clientes: Building2,
  produtos: Boxes,
  materiais: FolderOpen,
  'tabelas-de-precos': TableProperties,
  orcamentos: FileSpreadsheet,
  documentos: FilePenLine,
  configuracoes: Settings,
  contas: Building2,
};

interface TendersSidebarProps {
  routes: TendersRoute[];
  expanded: boolean;
  onNavigate?: () => void;
  settings: { path: string; label: string }[];
  expand?: () => void;
}

export function TendersSidebar({ routes, expanded, onNavigate, expand, settings }: TendersSidebarProps) {
  const { pathname } = useLocation();
  const activeSettings = pathname.startsWith('/configuracoes/');
  const [open, setOpen] = useState(activeSettings);
  useEffect(() => {
    if (activeSettings) setOpen(true);
  }, [activeSettings, pathname]);
  const labelClass = expanded ? '' : 'hidden';
  return (
    <div className="flex h-full flex-col bg-[#0D2E3C]">
      <div className="border-b border-[rgba(14,196,216,0.15)] bg-[#0A2530] px-3 py-5 xl:px-5">
        <div className="flex min-h-10 items-center gap-3 overflow-hidden">
          <img
            src={`${import.meta.env.BASE_URL}icons/fingerence-logo.webp`}
            alt=""
            className="h-10 w-10 shrink-0 object-contain"
          />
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

      <nav
        aria-label="Menu de Licitações"
        className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 py-3 xl:px-3"
      >
        <p className={`${labelClass} px-3 pb-2 text-xs font-semibold text-slate-300`}>Rastreador</p>
        {routes.map((route) => {
          const preparing = route.key === 'acompanhamento' && pathname.endsWith('/preparacao');
          const Icon = ICONS[route.key];
          return (
            <Fragment key={route.key}>
              {route.key === 'acompanhamento' && (
                <p className={`${labelClass} mb-2 mt-5 px-3 text-xs font-semibold text-slate-300`}>Licitação</p>
              )}
              {route.key === 'clientes' && (
                <p className={`${labelClass} mb-2 mt-5 px-3 text-xs font-semibold text-slate-300`}>Comercial</p>
              )}
              <NavLink
                to={route.path}
                end={route.path === '/'}
                onClick={onNavigate}
                title={route.title}
                aria-label={expanded ? undefined : route.title}
                className={({ isActive }) =>
                  [
                    'relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0EC4D8]',
                    'shrink-0 whitespace-nowrap',
                    isActive || preparing
                      ? 'bg-[rgba(14,196,216,0.10)] font-semibold text-[#0EC4D8]'
                      : 'text-[#E8F4F5] hover:bg-[rgba(14,196,216,0.06)]',
                  ].join(' ')
                }
              >
                {({ isActive }) => (
                  <>
                    {(isActive || preparing) && (
                      <span className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-r-full bg-[#0EC4D8]" />
                    )}
                    <Icon size={17} className="shrink-0" aria-hidden="true" />
                    <span className={labelClass}>{route.title}</span>
                  </>
                )}
              </NavLink>
            </Fragment>
          );
        })}
        {settings.length > 0 && (
          <>
            <button
              type="button"
              aria-expanded={expanded && open}
              title="Configurações"
              aria-label="Configurações"
              onClick={() => {
                if (!expanded) {
                  expand?.();
                  setOpen(true);
                } else setOpen(!open);
              }}
              className="mt-1 flex h-10 shrink-0 items-center gap-3 rounded-lg px-3 text-sm font-medium text-slate-100 hover:bg-white/5"
            >
              <Settings size={17} />
              {expanded && (
                <>
                  Configurações
                  <ChevronDown size={15} className={'ml-auto transition-transform ' + (open ? 'rotate-180' : '')} />
                </>
              )}
            </button>
            {expanded && open && (
              <div className="ml-5 border-l border-white/15 pl-2">
                {settings.map(({ path, label }) => (
                  <NavLink
                    key={path}
                    to={path}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      'block rounded-md px-2 py-2 text-[13px] ' +
                      (isActive ? 'bg-cyan-400/10 font-semibold text-cyan-300' : 'text-slate-200 hover:bg-white/5')
                    }
                  >
                    {label}
                  </NavLink>
                ))}
              </div>
            )}
          </>
        )}
      </nav>
    </div>
  );
}
