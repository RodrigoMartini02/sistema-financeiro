import type { ReactNode } from 'react';
import { Link, type To } from 'react-router-dom';
import type { NoticeListItem } from '../types';
import { formatIsoDateTime } from '../utils/dates';
import { formatMoneyValue } from '../utils/money';
import { CnpjLink } from './CnpjLink';
import { CountdownBadge } from './CountdownBadge';
import { HighlightedText } from './HighlightedText';
import { sentenceText } from '../utils/sentenceText';
import { ListCard, ListCardLine } from './ListCard';
import { NoticeBadges } from './NoticeBadges';

// Stretch the main link over the card and keep the other controls above it.
export const NOTICE_CARD_CONTROLS =
  '[&_:is(a,button,select):not([data-notice-link])]:relative [&_:is(a,button,select):not([data-notice-link])]:z-10';
export const NOTICE_CARD_LINK =
  'after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-brand-600';

/** Órgão · Município/UF, com o que houver. */
export function noticePlace(notice: Pick<NoticeListItem, 'agencyName' | 'cityName' | 'state'>): string {
  const city = [notice.cityName, notice.state].filter(Boolean).join('/');
  return [notice.agencyName, city].filter(Boolean).join(' · ');
}

/** "Órgão · Município/UF" com o nome do órgão como link para a página do CNPJ (quando o CNPJ é válido). */
export function NoticePlace({ notice }: { notice: Pick<NoticeListItem, 'agencyName' | 'cityName' | 'state'> & { agencyCnpj: string | null } }) {
  const city = [notice.cityName, notice.state].filter(Boolean).join('/');
  if (!notice.agencyName && !city) return <>Órgão não informado</>;
  return (
    <>
      {notice.agencyName && <CnpjLink cnpj={notice.agencyCnpj}>{notice.agencyName}</CnpjLink>}
      {notice.agencyName && city ? ' · ' : ''}
      {city}
    </>
  );
}

interface NoticeCardProps {
  notice: NoticeListItem;
  /** Onde o objeto leva: o painel lateral (Editais) ou a página do edital. */
  detailLink: To;
  detailLinkState?: unknown;
  footer?: ReactNode;
}

/** Card do resultado da busca (escopo, seção 9.4). */
export function NoticeCard({ notice, detailLink, detailLinkState, footer }: NoticeCardProps) {
  return (
    <ListCard
      className={NOTICE_CARD_CONTROLS}
      badges={
        <>
          <NoticeBadges notice={notice} />
        </>
      }
      title={
        <Link
          to={detailLink}
          state={detailLinkState}
          data-notice-link
          title={notice.procurementObject}
          className={`line-clamp-2 hover:text-brand-700 hover:underline dark:hover:text-brand-300 ${NOTICE_CARD_LINK}`}
        >
          {notice.highlightedExcerpt ? <HighlightedText text={sentenceText(notice.highlightedExcerpt)} /> : sentenceText(notice.procurementObject)}
        </Link>
      }
      context={
        <ListCardLine>
          <NoticePlace notice={notice} />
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
