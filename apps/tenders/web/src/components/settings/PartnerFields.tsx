import { Input } from '@ui/components/form';
import { formatCep } from '@ui/utils/brazilDocuments';
import { usePostalAutofill } from '../../hooks/usePostalAutofill';
import type { VaultPersonDetails } from '../../types';
import { fillEmptyAddress } from '../../utils/postalAddress';

const detailLabels: Record<keyof VaultPersonDetails, string> = {
  rg: 'RG', rgIssuer: 'Órgão emissor', rgState: 'UF de emissão', nationality: 'Nacionalidade', maritalStatus: 'Estado civil',
  occupation: 'Profissão', zipCode: 'CEP', street: 'Logradouro', number: 'Número', complement: 'Complemento', district: 'Bairro', city: 'Cidade', state: 'UF',
};

export function PartnerFields({ value, onChange, disabled, detectedOnly, postalLookup }: {
  value: VaultPersonDetails;
  onChange: (value: VaultPersonDetails) => void;
  disabled: boolean;
  detectedOnly?: boolean;
  /** CEP com máscara que, com 8 dígitos, preenche o endereço vazio (editor do sócio). */
  postalLookup?: boolean;
}) {
  const postal = usePostalAutofill((found) => onChange(fillEmptyAddress(value, found)));
  const keys = Object.keys(detailLabels) as Array<keyof VaultPersonDetails>;
  return <div className="mt-2 grid gap-2 sm:grid-cols-2">
    {keys.filter(key => !detectedOnly || value[key] !== undefined).map(key => <label className="grid gap-1" key={key}>
      {detailLabels[key]}
      {postalLookup && key === 'zipCode'
        ? <Input value={formatCep(value.zipCode ?? '')} inputMode="numeric" maxLength={9} disabled={disabled} onChange={event => {
            const cep = formatCep(event.target.value);
            onChange({ zipCode: cep });
            postal.lookup(cep);
          }} />
        : <Input value={value[key] ?? ''} disabled={disabled} onChange={event => onChange({ [key]: event.target.value })} />}
    </label>)}
    {postal.message && <p role="status" className="text-xs text-slate-500 dark:text-slate-400 sm:col-span-2">{postal.message}</p>}
  </div>;
}
