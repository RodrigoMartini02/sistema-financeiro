import type { Customer } from '../../../../api/src/services/customerInput';
import { formatCep, formatCnpj, formatCpf } from '@ui/utils/brazilDocuments';
import type { CompanyProfile, NoticeDetail, VaultPerson } from '../../types';
import { formatIsoDate, getBrasiliaTodayIso } from '../../utils/dates';
import type { ProposalDraft } from '../../services/proposalDraftService';
import { amountWords, money } from './money';
import type { StudioWriting, StudioSettings } from './studio';
import { resolveDocumentFields } from '../../../../api/src/services/documentFields';
export {
  labels,
  groups,
  tables,
  fieldName,
  configurable,
  catalog,
  isPartner,
  canSign,
  inspect,
  fill,
  type Resolved,
} from '../../../../api/src/services/documentFields';

export function resolveFields(
  settings: StudioSettings,
  company: CompanyProfile,
  people: VaultPerson[],
  model?: StudioWriting,
  notice?: NoticeDetail,
  proposal?: ProposalDraft,
  customer?: Customer,
) {
  return resolveDocumentFields(
    getBrasiliaTodayIso(),
    settings,
    company,
    people,
    model,
    notice,
    proposal,
    {
      formatCep,
      formatCnpj,
      formatCpf,
      formatIsoDate,
      money,
      amountWords,
    },
    customer,
  );
}
