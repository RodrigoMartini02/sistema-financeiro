// Rotas e menu do app de Licitações (escopo, seção 9.3), relativas à base
// `/licitacoes/app`. Os ícones ficam no menu; aqui só a parte testável.

export const TRACKING_PAGE_TITLE = 'Meus editais';

export type TendersRouteKey =
  | 'dashboard'
  | 'buscar'
  | 'contratos'
  | 'contrato'
  | 'concorrentes'
  | 'cnpj'
  | 'edital'
  | 'buscas'
  | 'favoritos'
  | 'acompanhamento'
  | 'preparacao'
  | 'clientes'
  | 'produtos'
  | 'materiais'
  | 'tabelas-de-precos'
  | 'orcamentos'
  | 'documentos'
  | 'configuracoes'
  | 'contas';

export interface TendersRoute {
  key: TendersRouteKey;
  path: string;
  title: string;
  /** Aparece no menu lateral (o edital e o contrato abrem pela lista, não pelo menu). */
  inMenu: boolean;
  /** Só para o admin da plataforma (habilitação de contas). */
  platformAdminOnly: boolean;
}

export const TENDERS_ROUTES: readonly TendersRoute[] = [
  { key: 'dashboard', path: '/', title: 'Início', inMenu: true, platformAdminOnly: false },
  { key: 'buscar', path: '/buscar', title: 'Editais', inMenu: true, platformAdminOnly: false },
  { key: 'contratos', path: '/contratos', title: 'Contratos', inMenu: true, platformAdminOnly: false },
  { key: 'contrato', path: '/contratos/:chave', title: 'Contrato', inMenu: false, platformAdminOnly: false },
  { key: 'concorrentes', path: '/concorrentes', title: 'Concorrentes', inMenu: true, platformAdminOnly: false },
  { key: 'concorrentes', path: '/concorrentes/:cnpj', title: 'Concorrente', inMenu: false, platformAdminOnly: false },
  { key: 'cnpj', path: '/cnpj/:cnpj', title: 'CNPJ', inMenu: false, platformAdminOnly: false },
  { key: 'edital', path: '/editais/:id', title: 'Edital', inMenu: false, platformAdminOnly: false },
  { key: 'buscas', path: '/buscas', title: 'Minhas buscas', inMenu: false, platformAdminOnly: false },
  { key: 'favoritos', path: '/favoritos', title: 'Favoritos', inMenu: false, platformAdminOnly: false },
  { key: 'acompanhamento', path: '/acompanhamento', title: TRACKING_PAGE_TITLE, inMenu: true, platformAdminOnly: false },
  { key:'preparacao',path:'/editais/:id/preparacao',title:'Preparar licitação',inMenu:false,platformAdminOnly:false },
  { key: 'documentos', path: '/documentos', title: 'Documentos', inMenu: true, platformAdminOnly: false },
  { key: 'clientes', path: '/clientes', title: 'Clientes', inMenu: true, platformAdminOnly: false },
  { key: 'produtos', path: '/produtos', title: 'Produtos e serviços', inMenu: true, platformAdminOnly: false },
  { key: 'materiais', path: '/materiais', title: 'Materiais comerciais', inMenu: true, platformAdminOnly: false },
  { key: 'tabelas-de-precos', path: '/tabelas-de-precos', title: 'Tabelas de preços', inMenu: true, platformAdminOnly: false },
  { key: 'orcamentos', path: '/orcamentos', title: 'Orçamentos', inMenu: true, platformAdminOnly: false },
  { key: 'configuracoes', path: '/configuracoes', title: 'Configurações', inMenu: false, platformAdminOnly: false },
  { key: 'contas', path: '/admin/contas', title: 'Contas habilitadas', inMenu: false, platformAdminOnly: true },
];

export const NOT_FOUND_TITLE = 'Página não encontrada';

/** Permissões que `GET /api/tenders/access` devolve. */
export interface TendersPermissions {
  manageTeam: boolean;
  /** Consulta ao perfil cadastral. APIs anteriores podem omitir esta permissão. */
  viewCompany?: boolean;
  /** Editar o perfil cadastral e atualizar dados da Receita. */
  manageCompany: boolean;
  /** Assinatura (pagar e cancelar): só o titular. */
  manageBilling: boolean;
  manageProposalAi?: boolean;
  /** Gerenciar fichas e documentos das pessoas da própria empresa. */
  manageVaultPeople: boolean;
  viewCollectionRuns: boolean;
  /** Cortesia das contas no módulo: só o admin da plataforma. */
  manageEnabledAccounts: boolean;
}

export function menuRoutes(permissions: TendersPermissions): TendersRoute[] {
  return TENDERS_ROUTES.filter((route) => route.inMenu && (!route.platformAdminOnly || permissions.manageEnabledAccounts));
}

/** Rota do caminho (relativo à base), para o título da barra; desconhecido: null. */
export function routeForPath(pathname: string): TendersRoute | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return (
    TENDERS_ROUTES.find((route) => {
      const pattern = new RegExp(`^${route.path.replace(/:[^/]+/g, '[^/]+')}$`);
      return pattern.test(path || '/');
    }) ?? null
  );
}
