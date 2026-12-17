import { normalizeSearchText } from '@ui/utils/text';
import type { Bid, Customer, CustomerInput, CompanyResult } from '../services/customers';

type Profile = CustomerInput['profile'];
export type Address = NonNullable<Profile['contractorAddress']>;

export function initialCustomer(customer?: Customer, bid?: Bid): CustomerInput {
  if (customer) {
    const { cnpj, legalName, parentId, archived, revision, profile } = customer;
    return {
      cnpj,
      legalName,
      parentId,
      archived,
      revision,
      profile: { ...profile, displayName: profile.displayName || legalName },
    };
  }
  return {
    revision: 0,
    cnpj: bid?.cnpj || null,
    legalName: bid?.agency ?? '',
    parentId: null,
    archived: false,
    profile: {
      displayName: bid?.agency ?? '',
      entityType: 'Outra',
      tradeName: '',
      zipCode: '',
      street: '',
      number: '',
      complement: '',
      district: '',
      city: bid?.city || '',
      state: bid?.state || '',
      phone: '',
      email: '',
      website: '',
      departments: [],
      contacts: [],
    },
  };
}

export function cloneCustomer(source: Customer): CustomerInput {
  const { cnpj, legalName, profile } = source;
  const draft = initialCustomer();
  return {
    ...draft,
    cnpj,
    legalName,
    profile: {
      ...draft.profile,
      ...addressOf(profile),
      municipalityCode: profile.municipalityCode,
      entityType: profile.entityType,
      tradeName: profile.tradeName,
      website: profile.website,
      population: profile.population,
      populationYear: profile.populationYear,
      populationSource: profile.populationSource,
      contractorAddress: profile.contractorAddress && addressOf(profile.contractorAddress),
    },
  };
}

export function sameCity(address: Pick<Address, 'city' | 'state'>, city: string, state: string) {
  return (
    normalizeSearchText(address.city) === normalizeSearchText(city) &&
    address.state.toUpperCase() === state.toUpperCase()
  );
}
export function addressOf(source: Partial<Record<keyof Address, string | null>>): Address {
  return {
    street: source.street || '',
    number: source.number || '',
    district: source.district || '',
    zipCode: source.zipCode || '',
    complement: source.complement || '',
    city: source.city || '',
    state: source.state || '',
  };
}
export function applyContractor(
  current: CustomerInput,
  number: string,
  result: CompanyResult,
): CustomerInput {
  const profile = current.profile;
  const fiscal = addressOf(result);
  const name = result.legalName || current.legalName;
  const sameLocation = !profile.city || sameCity(profile, fiscal.city, fiscal.state);
  const own =
    sameLocation &&
    (!profile.displayName ||
      [name, result.tradeName].some(
        (value) => value && normalizeSearchText(value) === normalizeSearchText(profile.displayName ?? ''),
      ));
  const emptyAddress = ![
    profile.street,
    profile.number,
    profile.zipCode,
    profile.district,
    profile.complement,
  ].some(Boolean);
  return {
    ...current,
    cnpj: number,
    legalName: name,
    profile: {
      ...profile,
      ...(own && emptyAddress ? fiscal : {}),
      city: profile.city || fiscal.city,
      state: profile.state || fiscal.state,
      displayName: profile.displayName || result.tradeName || name,
      tradeName: profile.tradeName || (own && result.tradeName) || '',
      phone: profile.phone || (own && result.phone) || '',
      email: profile.email || (own && result.email && result.email.length <= 200 ? result.email : ''),
      contractorAddress: fiscal,
    },
  };
}

// Ao corrigir o número, retire apenas os campos que vieram da consulta e não foram editados.
export function changeCnpj(
  current: CustomerInput,
  number: string,
  imported?: { before: CustomerInput; after: CustomerInput },
): CustomerInput {
  const profile = { ...current.profile, contractorAddress: undefined };
  let legalName = current.legalName;
  if (imported) {
    const { before, after } = imported;
    if (legalName === after.legalName) legalName = before.legalName;
    for (const key of [
      'tradeName',
      'street',
      'number',
      'district',
      'complement',
      'zipCode',
      'phone',
      'email',
      'website',
    ] as const) {
      if (profile[key] === after.profile[key]) profile[key] = before.profile[key];
    }
    if (profile.displayName === after.profile.displayName) profile.displayName = before.profile.displayName;
    if (
      profile.municipalityCode === after.profile.municipalityCode &&
      sameCity(profile, after.profile.city, after.profile.state)
    ) {
      profile.city = before.profile.city;
      profile.state = before.profile.state;
      profile.municipalityCode = before.profile.municipalityCode;
    }
  }
  return { ...current, cnpj: number || null, legalName, profile };
}

export async function findPostalAddress(digits: string) {
  if (!/^\d{8}$/.test(digits)) throw Error('Informe um CEP com oito dígitos.');
  const response = await fetch('https://viacep.com.br/ws/' + digits + '/json/', {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(7000),
  });
  if (!response.ok) throw Error('Consulta indisponível.');
  const data = await response.json();
  if (data.erro || typeof data.localidade !== 'string' || typeof data.uf !== 'string')
    throw Error('CEP não encontrado.');
  return {
    city: data.localidade,
    state: data.uf,
    street: String(data.logradouro || ''),
    district: String(data.bairro || ''),
  };
}
