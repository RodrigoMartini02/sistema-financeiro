import { createSession } from '@ui/auth/session';
import { DEFAULT_CATALOG_SPHERE, parseCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';

const session = createSession('tenders');
const sessionEvents = new EventTarget();

export const getToken = session.getToken;
export const getUser = session.getUser;
export function setSession(...args: Parameters<typeof session.setSession>): void {
  session.setSession(...args);
  sessionEvents.dispatchEvent(new Event('change'));
}

export function logout(): void {
  session.clear();
  sessionEvents.dispatchEvent(new Event('change'));
}

export function subscribeToSession(listener: () => void): () => void {
  sessionEvents.addEventListener('change', listener);
  return () => sessionEvents.removeEventListener('change', listener);
}

export const rememberLoginDestination = session.setLoginOrigin;

export function selectedTenderAccount(): string | null {
  return session.getTabPreference('accountId');
}

export function selectTenderAccount(accountId: number): void {
  session.setTabPreference('accountId', String(accountId));
}

export function readMenuPinned(): boolean {
  return session.getTabPreference('menuPinned') === '1';
}

export function writeMenuPinned(pinned: boolean): void {
  session.setTabPreference('menuPinned', pinned ? '1' : '0');
}

export function readSessionCatalogSphere(): CatalogSphere {
  return parseCatalogSphere(session.getTabPreference('catalogSphere')) ?? DEFAULT_CATALOG_SPHERE;
}

export function writeSessionCatalogSphere(sphere: CatalogSphere): void {
  session.setTabPreference('catalogSphere', sphere);
}
