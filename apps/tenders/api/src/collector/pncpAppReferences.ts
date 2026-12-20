import type { PncpPurchaseKey } from './pncpClient';
import { CANONICAL_PNCP_ORIGIN, isOfficialPncpUrl } from '../pncpEndpoints';

type PncpAppSection = 'editais' | 'contratos';

export function pncpAppLinkOfControl(control: string, section: PncpAppSection): string | null {
  const match = /^(\d{14})-([12])-0*([1-9]\d{0,9})\/(20\d{2})$/.exec(control);
  if (!match || match[2] !== (section === 'editais' ? '1' : '2')) return null;
  return `${CANONICAL_PNCP_ORIGIN}/app/${section}/${match[1]}/${match[4]}/${match[3]}`;
}

export function pncpAppReference(link: string | null, section: PncpAppSection): PncpPurchaseKey | null {
  const url = link ? URL.parse(link) : null;
  if (!url || !isOfficialPncpUrl(url) || url.search || url.hash) return null;
  const match = /^\/app\/(editais|contratos)\/(\d{14})\/(20\d{2})\/([1-9]\d{0,9})\/?$/.exec(url.pathname);
  if (!match || match[1] !== section) return null;
  return { agencyCnpj: match[2]!, year: Number(match[3]), sequence: Number(match[4]) };
}
