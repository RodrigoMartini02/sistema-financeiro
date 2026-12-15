import type { ReactNode } from 'react';
import type { To } from 'react-router-dom';
import type { NoticeListItem } from '../types';
import { formatIsoDateTime } from '../utils/dates';
import { formatMoneyValue } from '../utils/money';
import { CountdownBadge } from './CountdownBadge';
import { HighlightedText } from './HighlightedText';
import { sentenceText } from '../utils/sentenceText';
import { ListCard, ListCardLine } from './ListCard';
import { NoticeBadges } from './NoticeBadges';

/** Órgão · Município/UF, com o que houver. */
export function noticePlace(notice: Pick<NoticeListItem, 'agencyName' | 'cityName' | 'state'>): string {
  const city = [notice.cityName, notice.state].filter(Boolean).join('/');
  return [notice.agencyName, city].filter(Boolean).join(' · ');
}

interface NoticeCardProps {
  notice: Omit<NoticeListItem, 'id'>;
  /** Destino do card: painel lateral de Editais ou página do edital. */
  detailLink: To;
  detailLinkState?: unknown;
  footer?: ReactNode;
}

/** Card do resultado da busca (escopo, seção 9.4). */
export function NoticeCard({ notice, detailLink, detailLinkState, footer }: NoticeCardProps) {
  return (
    <ListCard
      action={{ to: detailLink, state: detailLinkState, label: sentenceText(notice.procurementObject) }}
      badges={<NoticeBadges notice={notice} />}
      title={
        <span className="line-clamp-2" title={notice.procurementObject}>
          {notice.highlightedExcerpt ? <HighlightedText text={sentenceText(notice.highlightedExcerpt)} /> : sentenceText(notice.procurementObject)}
        </span>
      }
      context={
        <ListCardLine>
          {noticePlace(notice) || 'Órgão não informado'}
        </ListCardLine>
      }
      metrics={[
        { label: 'Valor estimado', value: formatMoneyValue(notice.estimatedTotalValue) },
        {
          label: 'Encerramento',
          value: (
            <>
              {notice.proposalClosesAt && <span>{formatIsoDateTime(notice.proposalClosesAt)}</span>}
              <CountdownBadge closesAt={notice.proposalClosesAt} />
            </>
          ),
        },
      ]}
      footer={footer}
    />
  );
}
