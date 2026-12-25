// Endereço pelo CEP no ViaCEP (público e gratuito), direto do navegador: vão só os 8 dígitos, sem cookies nem
// referência de origem. Só adianta o preenchimento: quem preenche confere, e o servidor valida ao salvar.

export interface PostalAddress {
  city: string;
  state: string;
  street: string;
  district: string;
}

/** CEP que o ViaCEP não conhece: o aviso pede o preenchimento à mão sem falar em falha da consulta. */
export class PostalCodeNotFound extends Error {}

export async function findPostalAddress(digits: string): Promise<PostalAddress> {
  if (!/^\d{8}$/.test(digits)) throw Error('Informe um CEP com oito dígitos.');
  const response = await fetch('https://viacep.com.br/ws/' + digits + '/json/', {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw Error('Consulta indisponível.');
  const data = await response.json();
  if (data.erro || typeof data.localidade !== 'string' || typeof data.uf !== 'string')
    throw new PostalCodeNotFound('CEP não encontrado.');
  return {
    city: data.localidade,
    state: data.uf,
    street: String(data.logradouro || ''),
    district: String(data.bairro || ''),
  };
}

const FILLED_FIELDS = ['street', 'district', 'city', 'state'] as const;
export type PostalFill = Partial<Pick<PostalAddress, (typeof FILLED_FIELDS)[number]>>;

/** Só os campos vazios recebem o endereço encontrado: o que a pessoa já digitou fica. */
export function fillEmptyAddress(
  current: Partial<Record<(typeof FILLED_FIELDS)[number], string | null | undefined>>,
  found: PostalAddress,
): PostalFill {
  const fill: PostalFill = {};
  for (const field of FILLED_FIELDS) {
    if (!current[field]?.trim() && found[field]) fill[field] = found[field];
  }
  return fill;
}
