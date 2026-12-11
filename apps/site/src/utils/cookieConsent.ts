const STORAGE_KEY = 'lgpd_consent';
export const CONSENT_RESOLVED_EVENT = 'lgpd-consent-resolved';

export type ConsentLevel = 'all' | 'essential';

let consentForVisit: ConsentLevel | null = null;

export function getConsent(): ConsentLevel | null {
  if (consentForVisit !== null) return consentForVisit;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === 'all' || stored === 'essential' ? stored : null;
  } catch {
    return null;
  }
}

export function saveConsent(level: ConsentLevel): void {
  try {
    localStorage.setItem(STORAGE_KEY, level);
    consentForVisit = null;
  } catch {
    consentForVisit = level;
  }
}
