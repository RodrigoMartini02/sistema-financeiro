const small = [
  '',
  'um',
  'dois',
  'três',
  'quatro',
  'cinco',
  'seis',
  'sete',
  'oito',
  'nove',
  'dez',
  'onze',
  'doze',
  'treze',
  'quatorze',
  'quinze',
  'dezesseis',
  'dezessete',
  'dezoito',
  'dezenove',
];
const tens = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const hundreds = [
  '',
  'cento',
  'duzentos',
  'trezentos',
  'quatrocentos',
  'quinhentos',
  'seiscentos',
  'setecentos',
  'oitocentos',
  'novecentos',
];
const scales = [
  ['', ''],
  ['mil', 'mil'],
  ['milhão', 'milhões'],
  ['bilhão', 'bilhões'],
  ['trilhão', 'trilhões'],
  ['quadrilhão', 'quadrilhões'],
];

function three(n: number): string {
  if (n === 100) return 'cem';
  if (n < 20) return small[n]!;
  const base = n < 100 ? 10 : 100;
  return [(base === 10 ? tens : hundreds)[Math.floor(n / base)], three(n % base)].filter(Boolean).join(' e ');
}
export function amountWords(cents: bigint) {
  if (cents === 0n) return 'zero reais';
  const whole = cents / 100n;
  let remaining = whole;
  let text = '';
  let conjunction = false;
  for (let i = 0; remaining > 0n; i++, remaining /= 1000n) {
    const group = Number(remaining % 1000n);
    if (!group) continue;
    const prefix = i === 1 && group === 1 ? 'mil' : (three(group) + ' ' + scales[i]![group === 1 ? 0 : 1]).trim();
    const last = !text;
    text = prefix + (text ? (conjunction ? ' e ' : ' ') + text : '');
    conjunction = last && (group < 100 || group % 100 === 0);
  }
  const fraction = Number(cents % 100n);
  return [
    whole ? text + (whole === 1n ? ' real' : whole % 1000000n === 0n ? ' de reais' : ' reais') : '',
    fraction ? three(fraction) + (fraction === 1 ? ' centavo' : ' centavos') : '',
  ]
    .filter(Boolean)
    .join(' e ');
}
export function money(cents: bigint) {
  return 'R$ ' + (cents / 100n).toLocaleString('pt-BR') + ',' + String(cents % 100n).padStart(2, '0');
}
