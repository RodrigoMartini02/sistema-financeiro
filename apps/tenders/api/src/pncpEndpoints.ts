// Endereços oficiais do PNCP num lugar só.
//
// Em 19/12/2026 o certificado de pncp.gov.br passou a cobrir só www.pncp.gov.br,
// e toda chamada ao domínio sem "www" passou a falhar. Por isso o endereço usado
// para buscar dados e montar links vem daqui, configurável por ambiente.
//
// Os links gravados no banco e no catálogo continuam como vieram (são
// identificadores): a troca para o endereço configurado acontece só ao buscar
// um arquivo ou ao entregar um link ao usuário.

/** Hosts oficiais aceitos: nada fora deles recebe requisição em nome do PNCP. */
const OFFICIAL_PNCP_HOSTS: ReadonlySet<string> = new Set(['pncp.gov.br', 'www.pncp.gov.br']);

export const DEFAULT_PNCP_ORIGIN = 'https://www.pncp.gov.br';
/** Origem dos links gravados no banco e no catálogo: identificadores, nunca trocados depois de gravados. */
export const CANONICAL_PNCP_ORIGIN = 'https://pncp.gov.br';
const CONSULTA_PATH = '/api/consulta';
const MAIN_API_PATH = '/api/pncp';

export interface PncpEndpoints {
  /** Origem para links públicos e para buscar arquivos (ex.: https://www.pncp.gov.br). */
  origin: string;
  /** API de consulta (publicações, contratos, atualizações). */
  consultaBaseUrl: string;
  /** API principal (itens, arquivos e termos de compras e contratos). */
  mainApiBaseUrl: string;
}

/** Endereço https de um host oficial do PNCP, sem credenciais, porta, busca ou fragmento. */
export function isOfficialPncpUrl(url: URL): boolean {
  return url.protocol === 'https:' && OFFICIAL_PNCP_HOSTS.has(url.hostname)
    && !url.username && !url.password && !url.port;
}

function readOfficialBaseUrl(value: string | undefined, variable: string): URL | undefined {
  const text = value?.trim();
  if (!text) {
    return undefined;
  }
  const url = URL.parse(text);
  if (!url || !isOfficialPncpUrl(url) || url.search || url.hash) {
    throw new Error(`${variable} precisa ser um endereço https oficial do PNCP (pncp.gov.br ou www.pncp.gov.br).`);
  }
  return url;
}

function withoutTrailingSlash(url: URL): string {
  return url.href.replace(/\/+$/, '');
}

/**
 * Lê PNCP_BASE_URL (API de consulta) e PNCP_API_BASE_URL (API principal).
 * Sem nenhuma das duas, usa www.pncp.gov.br. A origem dos links segue a
 * PNCP_BASE_URL quando ela é informada.
 */
export function readPncpEndpoints(env: NodeJS.ProcessEnv = process.env): PncpEndpoints {
  const consulta = readOfficialBaseUrl(env['PNCP_BASE_URL'], 'PNCP_BASE_URL');
  const mainApi = readOfficialBaseUrl(env['PNCP_API_BASE_URL'], 'PNCP_API_BASE_URL');
  const origin = consulta?.origin ?? mainApi?.origin ?? DEFAULT_PNCP_ORIGIN;
  return {
    origin,
    consultaBaseUrl: consulta ? withoutTrailingSlash(consulta) : origin + CONSULTA_PATH,
    mainApiBaseUrl: mainApi ? withoutTrailingSlash(mainApi) : origin + MAIN_API_PATH,
  };
}

export function pncpOrigin(env: NodeJS.ProcessEnv = process.env): string {
  return readPncpEndpoints(env).origin;
}

export function pncpConsultaBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return readPncpEndpoints(env).consultaBaseUrl;
}

export function pncpMainApiBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return readPncpEndpoints(env).mainApiBaseUrl;
}

/**
 * Troca a origem de um endereço oficial do PNCP pela origem configurada.
 * Endereços de outras fontes voltam como estão.
 */
export function servedPncpUrl(raw: string, env: NodeJS.ProcessEnv = process.env): string {
  const url = URL.parse(raw);
  if (!url || !isOfficialPncpUrl(url)) {
    return raw;
  }
  const served = new URL(url.pathname + url.search + url.hash, pncpOrigin(env));
  return served.href;
}

/** Link público do PNCP pronto para o usuário; null continua null. */
export function publicPncpLink(link: string | null, env: NodeJS.ProcessEnv = process.env): string | null {
  return link === null ? null : servedPncpUrl(link, env);
}

/** Página pública do PNCP (ex.: /app/editais/...), na origem configurada. */
export function pncpPageUrl(path: string, env: NodeJS.ProcessEnv = process.env): string {
  return new URL(path, pncpOrigin(env)).href;
}
