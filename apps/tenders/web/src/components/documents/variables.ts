import type { Customer } from '../../../../api/src/services/customerInput';
import { formatCep, formatCnpj, formatCpf } from '@ui/utils/brazilDocuments';
import type { CompanyProfile, NoticeDetail, VaultPerson } from '../../types';
import { formatIsoDate, getBrasiliaTodayIso } from '../../utils/dates';
import type { ProposalDraft } from '../../services/proposalDraftService';
import { amountWords, money } from './money';
import type { StudioWriting, StudioSettings } from './studio';
import { fieldName, resolveDocumentFields, type Resolved } from '../../../../api/src/services/documentFields';
export {
  labels,
  groups,
  tables,
  fieldName,
  configurable,
  catalog,
  isPartner,
  canSign,
  showRepresentative,
  inspect,
  fill,
  type Resolved,
} from '../../../../api/src/services/documentFields';

/** Marcador de variável do editor (`{chave}`), com o nome da variável. */
export const token = (key: string, label = fieldName(key)) => ({ type: 'documentToken', attrs: { token: key, label } });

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
const samples: Record<string, string> = {
  'customer.recipient': 'À Prefeitura Municipal de Exemplo',
  'customer.name': 'Prefeitura Municipal de Exemplo',
  'notice.agency': 'Prefeitura Municipal de Exemplo',
  'notice.mode': 'Pregão Eletrônico',
  'notice.number': '9999/2026',
  'notice.object': 'Contratação de serviços de tecnologia da informação para a administração municipal.',
  'notice.process': '001/2026',
  'signer.name': 'Maria de Exemplo',
  'signer.role': 'Representante legal',
  'extra.statement': 'Texto de exemplo para conferir a diagramação da declaração.',
};
export function previewContext(source: Resolved, missing: string[], simulate: boolean): Resolved {
  const values = { ...source.values };
  for (const key of missing) {
    const label =
      key === 'notice.object'
        ? 'Objeto da licitação'
        : (source.fields.find((field) => field.key === key)?.label ?? key);
    values[key] = (simulate && samples[key]) || '[' + label.toLocaleUpperCase('pt-BR') + ']';
  }
  return { ...source, values };
}
