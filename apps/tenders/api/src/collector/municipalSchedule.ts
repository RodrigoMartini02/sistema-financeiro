import { brasiliaDate } from './dates';
import { municipalWindowKey, municipalWindowsForYear, parseMunicipalSource, parseMunicipalWindow, type MunicipalWindow } from './municipalSources';
import { interleaveQueryWindows } from './queryWindows';

export interface MunicipalRefreshWindow {
  window: MunicipalWindow;
  cadenceMinutes: number;
}

export function interleaveMunicipalSources<T extends { window: MunicipalWindow }>(items: readonly T[]): T[] {
  const groups = new Map<MunicipalWindow['source'], T[]>();
  for (const item of items) {
    const group = groups.get(item.window.source) ?? [];
    group.push(item);
    groups.set(item.window.source, group);
  }
  return interleaveQueryWindows([...groups.values()]);
}

/** Uma janela de origem por chave, com intervalo em minutos e ano móvel opcional. */
export function parseMunicipalRefresh(raw: string, now: Date): MunicipalRefreshWindow[] {
  const year = brasiliaDate(now).slice(0, 4);
  const groups = new Set<string>();
  const expanded = new Map<string, MunicipalRefreshWindow>();
  const explicit = new Map<string, MunicipalRefreshWindow>();
  const entries = raw.split(',').map((value) => value.trim()).filter(Boolean);
  if (entries.length > 1_000) throw new Error('Configure até 1.000 recortes recorrentes por estágio.');
  for (const entry of entries) {
    const [scope, minutes, extra] = entry.split('@');
    const cadenceMinutes = Number(minutes);
    if (!scope || !/^\d+$/.test(minutes ?? '') || cadenceMinutes < 60 || cadenceMinutes > 44_640 || extra !== undefined) {
      throw new Error('Use fonte:IBGE:ano[:órgão]@minutos, com intervalo de 60 a 44.640 minutos.');
    }
    const resolved = scope.replace(/:current(?=:|$)/, `:${year}`);
    const wildcard = /^([^:]+):\*:((?:19|20)\d{2})$/.exec(resolved);
    if (wildcard) {
      const source = parseMunicipalSource(wildcard[1]);
      const windows = source ? municipalWindowsForYear(source, Number(wildcard[2])) : [];
      if (windows.length === 0) throw new Error('O seletor * exige uma fonte com recortes por município.');
      if (groups.has(resolved)) throw new Error('Há recortes recorrentes duplicados.');
      groups.add(resolved);
      for (const window of windows) expanded.set(municipalWindowKey(window), { window, cadenceMinutes });
      continue;
    }
    const window = parseMunicipalWindow(resolved);
    const key = municipalWindowKey(window);
    if (explicit.has(key)) throw new Error('Há recortes recorrentes duplicados.');
    explicit.set(key, { window, cadenceMinutes });
  }
  for (const [key, item] of explicit) expanded.set(key, item);
  return [...expanded.values()];
}
