// Inteiros na escala do campo. Não multiplicar valores fracionários em ponto flutuante.
export function parseMeasure(input: string, digits: number, max: number): number | null | undefined {
  if (input === '') return null;
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d*)?$/.test(input)) return undefined;
  const [whole, fraction = ''] = input.replace(/\./g, '').split(',');
  if (fraction.length > digits || (!digits && input.includes(','))) return undefined;
  const scaled = Number(whole + fraction.padEnd(digits, '0'));
  return Number.isSafeInteger(scaled) && scaled <= max ? scaled : undefined;
}

export function formatMeasure(value: number | null | undefined, digits: number): string {
  if (value == null) return '';
  const scale = 10 ** digits;
  const whole = Math.trunc(value / scale).toLocaleString('pt-BR');
  return digits ? whole + ',' + String(value % scale).padStart(digits, '0') : whole;
}

export type DraftBand = {
  key: string;
  min: number | null;
  max: number | null;
  factor: number | null;
  automaticMin?: boolean;
};

export function updateBand(bands: DraftBand[], key: string, patch: Partial<DraftBand>, limit: number) {
  return bands.map((band, index) => {
    if (band.key === key)
      return { ...band, ...patch, automaticMin: 'min' in patch ? false : band.automaticMin };
    // A sugestão acompanha a digitação até o usuário editar o início da próxima faixa.
    if (band.automaticMin && bands[index - 1]?.key === key && patch.max !== undefined)
      return { ...band, min: patch.max !== null && patch.max < limit ? patch.max + 1 : null };
    return band;
  });
}
