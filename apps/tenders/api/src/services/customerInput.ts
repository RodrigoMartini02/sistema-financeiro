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
export const profile = z
  .object({
    population: z.number().int().min(0).max(2147483647).optional(),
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
      new Set(p.contacts.map((c) => c.id)).size === p.contacts.length &&
      new Set(p.departments).size === p.departments.length &&
      p.contacts.every((c) => !c.department || p.departments.includes(c.department)),
  );
export const customerInput = z
  .object({
    cnpj,
    legalName: text.min(1),
    profile,
    parentId: customerId.nullable(),
    archived: z.boolean(),
    revision: z.number().int().nonnegative(),
  })
  .strict();
export type CustomerInput = z.infer<typeof customerInput>;
export type Customer = CustomerInput & { id: string };
export function parseCustomer<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new RequestInputError('Confira os dados, o CNPJ, os setores e os contatos.');
  return result.data;
}
