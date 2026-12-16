import { z } from 'zod/v4';

export const PNCP_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?$/;

/** O PNCP envia códigos numéricos como números ou texto. */
export function pncpIntegerUpTo(max: number) {
  return z
    .union([z.number(), z.string().trim().regex(/^\d+$/)])
    .transform(Number)
    .pipe(z.number().int().min(0).max(max));
}
