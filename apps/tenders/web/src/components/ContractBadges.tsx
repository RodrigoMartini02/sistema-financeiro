import type { ContractListItem } from '../types';
import { daysUntilExpiry, expiryLabel } from '../utils/contractFilters';
import { formatIsoDate } from '../utils/dates';
import { Pill } from './Pill';
import { StatusBadge } from './StatusBadge';

// Selos do contrato: tipo (contrato, empenho...), categoria, "Prorrogado"
// (vencimento diferente do fim original) e "Vencido" (nos favoritos e com
// "Incluir encerrados"), e o tempo até o vencimento.

/** Mostra a situação e descreve o vencimento no título. */
export function ExpiryBadge({ expiresOn, todayIso }: { expiresOn: string | null; todayIso: string }) {
  if (expiresOn === null) {
    return <StatusBadge status="unknown" />;
  }
  const days = daysUntilExpiry(expiresOn, todayIso);
  return (
    <StatusBadge status={days < 0 ? 'expired' : days <= 90 ? 'expiring' : 'active'}
      title={`${expiryLabel(expiresOn, todayIso)} · ${formatIsoDate(expiresOn)}`} />
  );
}

type BadgeSource = Pick<ContractListItem, 'categoryName' | 'contractTypeName' | 'isExtended' | 'expiresOn'>;

export function ContractBadges({ contract }: { contract: BadgeSource }) {
  return (
    <>
      {contract.contractTypeName && <Pill>{contract.contractTypeName}</Pill>}
      {contract.categoryName && <Pill>{contract.categoryName}</Pill>}
      {contract.isExtended && (
        <StatusBadge status="extended" title="O vencimento mudou por um aditivo de prazo ou por uma rescisão." />
      )}
    </>
  );
}
