import { createSession, type StoredSessionUser } from '@ui/auth/session';
import type { SiteSolution } from '../brand';
import { destinationAfterAuth, companyProfileDestination } from '../utils/authNavigation';

const sessions = {
  finance: createSession('finance'),
  tenders: createSession('tenders'),
};

/** O site grava somente a sessão da solução pela qual a pessoa entrou. */
export function sessionForSolution(solution: SiteSolution) {
  return sessions[solution];
}

export function saveProductSession(solution: SiteSolution, token: string, user: StoredSessionUser): string {
  const session = sessionForSolution(solution);
  session.setSession(token, user);
  return destinationAfterAuth(solution, session.consumeLoginOrigin());
}

export function openProductSession(solution: SiteSolution, token: string, user: StoredSessionUser, replace = false, newCompany = false): void {
  const target = saveProductSession(solution, token, user);
  const destination = newCompany && solution === 'tenders' ? companyProfileDestination(target) : target;
  performance.mark('site-session-ready');
  if (replace) window.location.replace(destination);
  else window.location.assign(destination);
}
