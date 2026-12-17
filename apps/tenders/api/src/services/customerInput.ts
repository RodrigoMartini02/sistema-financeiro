import { z } from 'zod';
import { isValidCnpj } from '../cnpj';
import { RequestInputError } from '../utils/requestInput';
const text = z.string().trim().max(200);
export const customerId = z.string().uuid();
export const cnpj = z
  .string()
  .trim()
  .regex(/^[\d.\/-]+$/)
  .transform((x) => x.replace(/\D/g, ''))
  .refine(isValidCnpj);
const contact = z
  .object({ id: customerId, name: text.min(1), role: text, department: text, email: text, phone: text })
  .strict();
export const count = z.number().int().min(0).max(2147483647);
export const revenueCents = z.number().int().min(0).max(999999999999999);
export const profile = z
  .object({
    displayName: text.min(1).optional(),
    municipalityCode: z
      .string()
      .regex(/^\d{7}$/)
      .optional(),
    contractorAddress: z
      .object({
        street: text,
        number: text,
        complement: text,
        district: text,
        city: text,
        state: text.max(2),
        zipCode: text,
      })
      .strict()
      .optional(),
    mainContactId: customerId.optional(),
    population: count.optional(),
    revenueCents: revenueCents.nullish(),
    fleetSize: count.nullish(),
    employees: count.nullish(),
    populationYear: z.number().int().min(1000).max(9999).optional(),
    populationSource: text.optional(),
    tradeName: text,
    entityType: text.min(1),
    street: text,
    number: text,
    complement: text,
    district: text,
    city: text,
    state: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^([A-Z]{2})?$/),
    zipCode: text,
    email: text,
    phone: text,
    website: text,
    departments: z.array(text.min(1)).max(100),
    contacts: z.array(contact).max(100),
  })
  .strict()
  .refine(
    (p) =>
      (!p.mainContactId || p.contacts.some((item) => item.id === p.mainContactId)) &&
      new Set(p.contacts.map((c) => c.id)).size === p.contacts.length &&
      new Set(p.departments).size === p.departments.length &&
      p.contacts.every((c) => !c.department || p.departments.includes(c.department)),
  );
export const customerInput = z
  .object({
    cnpj: cnpj.nullable(),
    legalName: text,
    profile,
    parentId: customerId.nullable(),
    archived: z.boolean(),
    revision: z.number().int().nonnegative(),
  })
  .strict()
  .refine((input) => (input.cnpj ? !!input.legalName : !!input.profile.displayName))
  .refine((input) => input.revision > 0 || !!input.profile.municipalityCode);
export type CustomerInput = z.infer<typeof customerInput>;
export type Customer = CustomerInput & { id: string };
export function parseCustomer<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (
    !result.success &&
    result.error.issues.some((issue) =>
      ['population', 'revenueCents', 'fleetSize', 'employees'].includes(String(issue.path.at(-1))),
    )
  )
    throw new RequestInputError('Confira população, receita anual, frota e colaboradores.');
  if (!result.success) throw new RequestInputError('Confira o município, o nome, o CNPJ e os contatos.');
  return result.data;
}
