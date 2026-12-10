import type { To } from 'react-router-dom';
import type { ContractListItem } from '../types';
import { ContractCard } from './ContractCard';

interface ContractCardListProps {
  items: ContractListItem[];
  todayIso: string;
  detailLinkFor: (key: string) => To;
  detailLinkState?: unknown;
}

export function ContractCardList({ items, todayIso, detailLinkFor, detailLinkState }: ContractCardListProps) {
  return (
    <ul className="grid gap-3" aria-label="Contratos">
      {items.map((contract) => (
        <li key={contract.pncpControlNumber}>
          <ContractCard contract={contract} todayIso={todayIso} detailLink={detailLinkFor(contract.pncpControlNumber)}
            detailLinkState={detailLinkState} />
        </li>
      ))}
    </ul>
  );
}
