import { brasiliaDate } from './dates';
import { municipalWindowKey, parseMunicipalWindow, type MunicipalWindow } from './municipalSources';

export interface MunicipalRefreshWindow {
  window: MunicipalWindow;
  cadenceMinutes: number;
}

/** Uma janela de origem por chave, com intervalo em minutos e ano móvel opcional. */
export function parseMunicipalRefresh(raw: string, now: Date): MunicipalRefreshWindow[] {
  const year = brasiliaDate(now).slice(0, 4);
  const seen = new Set<string>();
  const entries = raw.split(',').map((value) => value.trim()).filter(Boolean);
  if (entries.length > 1_000) throw new Error('Configure até 1.000 recortes recorrentes por estágio.');
  return entries.map((entry) => {
    const [scope, minutes, extra] = entry.split('@');
    const cadenceMinutes = Number(minutes);
    if (!scope || !/^\d+$/.test(minutes ?? '') || cadenceMinutes < 60 || cadenceMinutes > 44_640 || extra !== undefined) {
      throw new Error('Use fonte:IBGE:ano[:órgão]@minutos, com intervalo de 60 a 44.640 minutos.');
    }
    const window = parseMunicipalWindow(scope.replace(/:current(?=:|$)/, `:${year}`));
    const key = municipalWindowKey(window);
    if (seen.has(key)) throw new Error('Há recortes recorrentes duplicados.');
    seen.add(key);
    return { window, cadenceMinutes };
  });
}
