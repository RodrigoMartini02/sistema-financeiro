import { Input } from '@ui/components/form';
import type { VaultPersonDetails } from '../../types';

const detailLabels: Record<keyof VaultPersonDetails, string> = {
  rg: 'RG', rgIssuer: 'Órgão emissor', rgState: 'UF de emissão', nationality: 'Nacionalidade', maritalStatus: 'Estado civil',
  occupation: 'Profissão', zipCode: 'CEP', street: 'Logradouro', number: 'Número', complement: 'Complemento', district: 'Bairro', city: 'Cidade', state: 'UF',
};

export function PartnerFields({ value, onChange, disabled, detectedOnly }: {
  value: VaultPersonDetails;
  onChange: (value: VaultPersonDetails) => void;
  disabled: boolean;
  detectedOnly?: boolean;
}) {
  const keys = Object.keys(detailLabels) as Array<keyof VaultPersonDetails>;
  return <div className="mt-2 grid gap-2 sm:grid-cols-2">
    {keys.filter(key => !detectedOnly || value[key] !== undefined).map(key => <label className="grid gap-1" key={key}>
      {detailLabels[key]}
      <Input value={value[key] ?? ''} disabled={disabled} onChange={event => onChange({ [key]: event.target.value })} />
    </label>)}
  </div>;
}
