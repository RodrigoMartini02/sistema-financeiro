import { createSession } from '@ui/auth/session';
import { DEFAULT_CATALOG_SPHERE, parseCatalogSphere, type CatalogSphere } from '../utils/catalogSphere';

const session = createSession('tenders');

export const getToken = session.getToken;
export const getUser = session.getUser;
export const setSession = session.setSession;
export const logout = session.clear;

export function readSessionCatalogSphere(): CatalogSphere {
  return parseCatalogSphere(session.getTabPreference('catalogSphere')) ?? DEFAULT_CATALOG_SPHERE;
}

export function writeSessionCatalogSphere(sphere: CatalogSphere): void {
  session.setTabPreference('catalogSphere', sphere);
}
