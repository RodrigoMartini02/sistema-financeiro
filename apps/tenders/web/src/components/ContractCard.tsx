import type { To } from 'react-router-dom';
import type { ContractListItem } from '../types';
import { formatIsoDate } from '../utils/dates';
import { formatMoneyValue } from '../utils/money';
import { ContractBadges, ExpiryBadge } from './ContractBadges';
import { ContractFavoriteButton } from './FavoriteButton';
import { HighlightedText } from './HighlightedText';
import { ListCard, ListCardLine } from './ListCard';
import { noticePlace } from './NoticeCard';
import { sentenceText } from '../utils/sentenceText';

interface ContractCardProps {
  contract: ContractListItem;
  todayIso: string;
  /** Destino do card: o painel lateral (Contratos a vencer) ou a página do contrato. */
  detailLink: To;
  detailLinkState?: unknown;
}

/** Card do resultado de "Contratos a vencer": tipo, objeto, órgão e local, fornecedor, valor e vencimento. */
export function ContractCard({ contract, todayIso, detailLink, detailLinkState }: ContractCardProps) {
  return (
    <ListCard
      action={{ to: detailLink, state: detailLinkState, label: sentenceText(contract.contractObject) }}
      badges={<ContractBadges contract={contract} />}
      topAction={<ContractFavoriteButton contract={contract} />}
      title={
        <span className="line-clamp-2" title={contract.contractObject}>
          {contract.highlightedExcerpt ? <HighlightedText text={sentenceText(contract.highlightedExcerpt)} /> : sentenceText(contract.contractObject)}
        </span>
      }
      context={
        <>
          <ListCardLine>
            {noticePlace(contract) || 'Órgão não informado'}
          </ListCardLine>
          <ListCardLine>
            Fornecedor: {contract.supplierName ?? 'Não informado'}
          </ListCardLine>
        </>
      }
      metrics={[
        { label: 'Valor global', value: formatMoneyValue(contract.globalValue) },
        {
          label: 'Vencimento',
          value: (
            <>
              {contract.expiresOn && <span>{formatIsoDate(contract.expiresOn)}</span>}
              <ExpiryBadge expiresOn={contract.expiresOn} todayIso={todayIso} />
            </>
          ),
        },
      ]}
    />
  );
}
