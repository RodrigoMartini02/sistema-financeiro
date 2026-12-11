export const ANALYTICS_ALLOWED_DOCUMENT = '08996441988';

export function canViewAnalytics(type?: string | null, document?: string | null): boolean {
  return type === 'admin' && (document ?? '').replace(/\D/g, '') === ANALYTICS_ALLOWED_DOCUMENT;
}

export function analyticsPagePath(path: string): string {
  const pathname = path.split(/[?#]/, 1)[0] ?? '';
  return pathname.startsWith('/') ? pathname : '/' + pathname;
}
