import { money } from '../documents/money';

export const currency = (value: number | null) => (value === null ? 'Pendente' : money(BigInt(value)));
