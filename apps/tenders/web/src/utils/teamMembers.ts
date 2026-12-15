import type { OwnerProfile, OwnerProfileUpdate } from '../types';

/** Mesma regra do servidor (services/memberInput.ts); a API confere de novo. */
export const MIN_PASSWORD_LENGTH = 8;

/** Iniciais do avatar sem foto: a primeira letra do primeiro e do segundo nome, ou as duas primeiras de um nome só. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'U';
  if (words.length === 1) return (words[0] ?? '').slice(0, 2).toUpperCase();
  return `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`.toUpperCase();
}

export function fullName(person: { name: string; lastName: string | null }): string {
  return [person.name, person.lastName].filter((part): part is string => typeof part === 'string' && part.trim() !== '').join(' ');
}

/** Campos do perfil do titular. */
export interface OwnerFormValues {
  name: string;
  lastName: string;
  phone: string;
}

export function ownerFormValuesFrom(profile: OwnerProfile): OwnerFormValues {
  return { name: profile.name, lastName: profile.lastName ?? '', phone: profile.phone ?? '' };
}

export function validateOwnerForm(values: OwnerFormValues): Partial<Record<keyof OwnerFormValues, string>> {
  return values.name.trim() === '' ? { name: 'Informe o nome' } : {};
}

export function buildOwnerProfileUpdate(values: OwnerFormValues): OwnerProfileUpdate {
  return { name: values.name.trim(), lastName: values.lastName.trim(), phone: values.phone.trim() };
}
