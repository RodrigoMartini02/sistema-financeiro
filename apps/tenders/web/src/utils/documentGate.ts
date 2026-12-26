import type { TendersRouteKey } from './navigation';
import { routeForPath } from './navigation';
import type { SettingsPage } from './settings';

// Documento obrigatório pendente (task F, revisto em 26/12): a consulta segue livre e só as telas de preparar a
// licitação e do Comercial esperam os documentos. São as mesmas áreas que a API prende (requiresCompleteDocuments em
// api/src/middleware/tenderAccess.ts).

export const PENDING_DOCUMENTS_PATH = '/documentos-pendentes';

const GATED_ROUTES: ReadonlySet<TendersRouteKey> = new Set<TendersRouteKey>(['documentos', 'clientes', 'produtos', 'orcamentos']);
const GATED_SETTINGS: ReadonlySet<SettingsPage> = new Set<SettingsPage>([
  'modelos-documentos', 'timbrados', 'regras-de-precificacao', 'integracoes-ia',
]);

/** A tela do caminho (relativo à base do app) exige os documentos obrigatórios em dia. */
export function requiresCompleteDocuments(pathname: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const route = routeForPath(path);
  if (route && GATED_ROUTES.has(route.key)) return true;
  const settingsPage = /^\/configuracoes\/([^/]+)$/.exec(path)?.[1];
  return settingsPage !== undefined && (GATED_SETTINGS as ReadonlySet<string>).has(settingsPage);
}
