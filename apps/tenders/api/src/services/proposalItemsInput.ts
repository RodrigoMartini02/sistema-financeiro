import { z } from 'zod';
import { MAX_PROPOSAL_ITEMS } from './proposalPricing';

const decimal = (integerDigits: number, scale: number) =>
  z
    .string()
    .regex(new RegExp('^\\d{1,' + integerDigits + '}(?:\\.\\d{1,' + scale + '})?$'))
    .nullable();

export const proposalItemsInput = z
  .array(
    z.object({
      number: z.string().trim().max(20),
      description: z.string().trim().max(1200),
      unit: z.string().trim().max(32),
      quantity: decimal(12, 6),
      unitPrice: decimal(12, 6),
      discount: decimal(3, 6),
      total: decimal(12, 2),
      basis: z.enum(['price', 'total']),
    }),
  )
  .max(MAX_PROPOSAL_ITEMS);
