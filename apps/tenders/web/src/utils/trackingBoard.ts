import { TRACKING_STATUSES, type NoticeListItem, type TrackingStatus } from '../types';

// Quadro de Acompanhamento (escopo, seção 9.4): uma coluna por status, com os
// editais acompanhados pela conta, inclusive os já encerrados.

export type BoardColumns = Record<TrackingStatus, NoticeListItem[]>;

export interface PreparationProgress {
  id: number;
  total: number;
  done: number;
  ready: boolean;
}

export function preparationLabel(status: 'pending' | 'error' | 'success', progress?: PreparationProgress) {
  if (status === 'error') return 'Abrir preparação · Progresso indisponível';
  if (status === 'pending') return 'Abrir preparação · Consultando progresso…';
  if (!progress) return 'Preparar licitação';
  const label = progress.ready ? 'Ver preparação' : 'Continuar preparação';
  return progress.total ? label + ' · ' + progress.done + '/' + progress.total : label;
}

function closesAtMs(notice: NoticeListItem): number | null {
  const time = notice.proposalClosesAt ? new Date(notice.proposalClosesAt).getTime() : Number.NaN;
  return Number.isNaN(time) ? null : time;
}

/**
 * Ordem da coluna: prazo à frente primeiro (o mais próximo no topo), depois
 * sem prazo e, por último, os encerrados (o mais recente primeiro).
 */
export function compareBoardNotices(now: Date): (a: NoticeListItem, b: NoticeListItem) => number {
  const nowMs = now.getTime();
  const group = (closesAt: number | null) => (closesAt === null ? 1 : closesAt > nowMs ? 0 : 2);
  return (a, b) => {
    const aClosesAt = closesAtMs(a);
    const bClosesAt = closesAtMs(b);
    const byGroup = group(aClosesAt) - group(bClosesAt);
    if (byGroup !== 0) return byGroup;
    if (aClosesAt === null || bClosesAt === null) return a.id - b.id;
    return aClosesAt > nowMs ? aClosesAt - bClosesAt : bClosesAt - aClosesAt;
  };
}

/**
 * Colunas do quadro a partir das buscas por status. As mudanças ainda em
 * gravação (`pendingMoves`, edital → status novo) já aparecem na coluna de
 * destino; um edital que veio em duas colunas (busca desatualizada) entra uma
 * vez só.
 */
export function buildBoardColumns(
  fetched: Partial<BoardColumns>,
  pendingMoves: Readonly<Record<number, TrackingStatus>>,
  now: Date,
): BoardColumns {
  const columns: BoardColumns = { INTERESSE: [], ANALISAR: [], PARTICIPAR: [], PARTICIPEI: [], DESCARTADO: [] };
  const placed = new Set<number>();
  for (const status of TRACKING_STATUSES) {
    for (const notice of fetched[status] ?? []) {
      if (placed.has(notice.id)) continue;
      placed.add(notice.id);
      const target = pendingMoves[notice.id] ?? status;
      columns[target].push(
        target === status ? notice : { ...notice, tracking: { status: target, updatedAt: notice.tracking?.updatedAt ?? null } },
      );
    }
  }
  const order = compareBoardNotices(now);
  for (const status of TRACKING_STATUSES) {
    columns[status].sort(order);
  }
  return columns;
}
