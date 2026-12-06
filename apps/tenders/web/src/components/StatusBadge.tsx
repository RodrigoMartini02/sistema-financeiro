import { Pill, type PillTone } from './Pill';

const STATUS = {
  active: { label: 'Vigente', tone: 'success' },
  expiring: { label: 'Vencendo', tone: 'warning' },
  expired: { label: 'Vencido', tone: 'danger' },
  extended: { label: 'Prorrogado', tone: 'brand' },
  unknown: { label: 'Sem data de fim', tone: 'neutral' },
} as const satisfies Record<string, { label: string; tone: PillTone }>;

export function StatusBadge({ status, title }: { status: keyof typeof STATUS; title?: string }) {
  return <Pill tone={STATUS[status].tone} title={title}>{STATUS[status].label}</Pill>;
}
