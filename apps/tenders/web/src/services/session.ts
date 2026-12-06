import { createSession } from '@ui/auth/session';
import { DEFAULT_CATALOG_SPHERE, parseCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';

const session = createSession('tenders');

export const getToken = session.getToken;
export const getUser = session.getUser;
export const setSession = session.setSession;
export const logout = session.clear;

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
