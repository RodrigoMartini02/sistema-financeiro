import { useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Camera, RefreshCw } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, Select, inputBase } from '@ui/components/form';
import { IsoDateField } from '@ui/components/DateField';
import { BRAZIL_STATES, formatCep, formatPhone } from '@ui/utils/brazilDocuments';
import { useCompanyLogo, useCompanyLogoMutation, useCompanyMutations } from '../../hooks/useCompanyProfile';
import { usePostalAutofill } from '../../hooks/usePostalAutofill';
import type { CompanyLookupGroup } from '../../services/settingsService';
import type { CompanyProfile, DomainLists } from '../../types';
import { formatIsoDate } from '../../utils/dates';
import { formatCnpj } from '../../utils/labels';
import { optionsWithCurrent } from '../../utils/listOptions';
import { fillEmptyAddress } from '../../utils/postalAddress';
import { readFileAsDataUrl } from '../../utils/vault';
import {
  buildCompanyUpdate, cnaeLabel, companyFormValuesFrom, hasCompanyChanges, legalNatureLabel,
  lookupDateText, registrationStatusView, validateCompanyForm, type CompanyFormErrors, type CompanyFormValues,
} from '../../utils/companyProfile';
import { UserAvatar } from './UserAvatar';

export const profileError = 'text-sm text-red-700 dark:text-red-300';
const fieldGrid = 'grid min-w-0 gap-3 sm:grid-cols-2';
const MAX_COMPANY_LOGO_BYTES = 5 * 1024 * 1024;
const MAX_COMPANY_LOGO_EDGE = 1024;

async function prepareCompanyLogo(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();

    const longestEdge = Math.max(image.naturalWidth, image.naturalHeight);
    if (longestEdge <= MAX_COMPANY_LOGO_EDGE) return file;

    const scale = MAX_COMPANY_LOGO_EDGE / longestEdge;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas unavailable');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);

    const resized = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, file.type, 0.9));
    if (!resized || resized.type !== file.type) throw new Error('Could not encode logo');
    return new File([resized], file.name, { type: resized.type });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function CompanyFact({ label, children }: { label: string; children?: ReactNode }) {
  return <div className="min-w-0">
    <dt className="text-xs text-slate-500 dark:text-slate-400">{label}</dt>
    <dd className="mt-1 break-words text-sm text-slate-800 dark:text-slate-200">{children || 'Não informado'}</dd>
  </div>;
}

function CompanyLogoField({ company }: { company: CompanyProfile }) {
  const logo = useCompanyLogo(company.accountId);
  const change = useCompanyLogoMutation(company.accountId);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const name = company.tradeName || company.legalName || 'Empresa';

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    setError(null);
    change.reset();
    if (!['image/jpeg', 'image/png'].includes(file.type)) {
      setError('Selecione uma imagem JPG ou PNG.');
      return;
    }
    if (file.size > MAX_COMPANY_LOGO_BYTES) {
      setError('A imagem deve ter no máximo 5 MB.');
      return;
    }
    setReading(true);
    try {
      const logoFile = await prepareCompanyLogo(file);
      if (logoFile.size > MAX_COMPANY_LOGO_BYTES) {
        setError('A imagem deve ter no máximo 5 MB.');
        return;
      }
      change.mutate(await readFileAsDataUrl(logoFile));
    } catch {
      setError('Não foi possível preparar essa imagem. Selecione outro arquivo.');
    } finally {
      setReading(false);
    }
  }

  const busy = reading || change.isPending;
  return <div className="grid gap-2">
    <div className="flex flex-wrap items-center gap-3">
      <UserAvatar name={name} photoUrl={logo.data?.url ?? null} variant="company" />
      <label className="inline-flex cursor-pointer items-center gap-2 rounded-md p-2 text-sm text-brand-700 hover:bg-brand-50 focus-within:ring-2 focus-within:ring-brand-600 dark:text-brand-300 dark:hover:bg-slate-700 has-[:disabled]:cursor-default has-[:disabled]:opacity-60">
        <Camera size={16} aria-hidden="true" />
        {busy ? 'Atualizando…' : logo.data?.url ? 'Alterar logo' : 'Adicionar logo'}
        <input className="sr-only" type="file" accept="image/png,image/jpeg" aria-label="Logotipo da empresa"
          disabled={busy || logo.data?.available !== true} onChange={(event) => void handleFile(event)} />
      </label>
      {logo.data?.url && <Button type="button" size="sm" variant="ghost" disabled={busy}
        onClick={() => { setError(null); change.mutate(null); }}>Remover logo</Button>}
      {logo.isError && <Button type="button" size="sm" variant="ghost"
        onClick={() => void logo.refetch()}>Tentar carregar logo</Button>}
    </div>
    {logo.data?.available && <p className="text-xs text-slate-500 dark:text-slate-400">PNG ou JPG, até 5 MB.</p>}
    {(error || change.error) && <p role="alert" className={profileError}>{error ?? change.error?.message}</p>}
  </div>;
}

export function CompanyDetailsEditor({ company, lists, onClose, onSaved }: {
  company: CompanyProfile;
  lists: DomainLists | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { save } = useCompanyMutations();
  const [initial] = useState(() => companyFormValuesFrom(company));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<CompanyFormErrors>({});
  const setField = <K extends keyof CompanyFormValues>(field: K, value: CompanyFormValues[K]) =>
    setValues((current) => ({ ...current, [field]: value }));
  // CEP com 8 dígitos preenche logradouro, bairro, cidade e UF que estiverem vazios.
  const postal = usePostalAutofill((found) => setValues((current) => ({ ...current, ...fillEmptyAddress(current, found) })));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = validateCompanyForm(values);
    setErrors(found);
    if (Object.keys(found).length === 0 && !save.isPending && hasCompanyChanges(values, initial)) {
      save.mutate(buildCompanyUpdate(values, initial), { onSuccess: onSaved });
    }
  }

  return <Dialog portal open title="Editar dados da empresa" onClose={onClose} size="lg">
    <form noValidate onSubmit={submit} className="grid gap-4">
      <CompanyLogoField company={company} />
      <div className={fieldGrid}>
        <Field label="Razão social" required error={errors.legalName}>
          <Input aria-label="Razão social" data-dialog-autofocus maxLength={150}
            value={values.legalName} onChange={(event) => setField('legalName', event.target.value)} />
        </Field>
        <Field label="Nome fantasia">
          <Input aria-label="Nome fantasia" maxLength={150}
            value={values.tradeName} onChange={(event) => setField('tradeName', event.target.value)} />
        </Field>
        <Field label="Porte">
          <Select aria-label="Porte" value={values.size} onChange={(event) => setField('size', event.target.value)}>
            <option value="">Não informado</option>
            {optionsWithCurrent(lists?.companySizes, values.size).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </Select>
        </Field>
        <Field label="Tipo jurídico">
          <Select aria-label="Tipo jurídico" value={values.legalType} onChange={(event) => setField('legalType', event.target.value)}>
            <option value="">Não informado</option>
            {optionsWithCurrent(lists?.legalTypes, values.legalType).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </Select>
        </Field>
        <Field label="Data de abertura">
          <IsoDateField label="Data de abertura" value={values.openingDate} onChange={(iso) => setField('openingDate', iso)}
            inputClassName={`${inputBase} ui-field-with-action pr-10`}
            calendarButtonClassName="absolute right-1 top-1/2 grid h-7 w-8 -translate-y-1/2 place-items-center rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-600" />
        </Field>
      </div>
      <fieldset className={fieldGrid}>
        <legend className="mb-2 text-sm font-medium">Contato da empresa</legend>
        <Field label="E-mail" error={errors.email}>
          <Input aria-label="E-mail" type="email" maxLength={255} value={values.email} onChange={(event) => setField('email', event.target.value)} />
        </Field>
        <Field label="Telefone">
          <Input aria-label="Telefone" inputMode="tel" maxLength={20}
            value={values.phone} onChange={(event) => setField('phone', formatPhone(event.target.value))} />
        </Field>
      </fieldset>
      <fieldset className={fieldGrid}>
        <legend className="mb-2 text-sm font-medium">Endereço da sede</legend>
        <Field label="CEP" error={errors.zipCode}>
          <Input aria-label="CEP" inputMode="numeric" maxLength={9} value={values.zipCode}
            onChange={(event) => {
              const cep = formatCep(event.target.value);
              setField('zipCode', cep);
              postal.lookup(cep);
            }} />
        </Field>
        {([
          ['street', 'Logradouro', 200], ['number', 'Número', 20], ['complement', 'Complemento', 200],
          ['district', 'Bairro', 100], ['city', 'Cidade', 100],
        ] as const).map(([key, label, length]) => (
          <Field key={key} label={label}>
            <Input aria-label={label} maxLength={length} value={values[key]} onChange={(event) => setField(key, event.target.value)} />
          </Field>
        ))}
        <Field label="UF">
          <Select aria-label="UF" value={values.state} onChange={(event) => setField('state', event.target.value)}>
            <option value="">Não informada</option>
            {BRAZIL_STATES.map((state) => <option key={state} value={state}>{state}</option>)}
          </Select>
        </Field>
        {postal.message && <p role="status" className="text-xs text-slate-500 dark:text-slate-400 sm:col-span-2">{postal.message}</p>}
      </fieldset>
      {save.error && <p role="alert" className={profileError}>{save.error.message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button type="submit" disabled={save.isPending || !hasCompanyChanges(values, initial)}>
          {save.isPending ? 'Salvando…' : 'Salvar alterações'}
        </Button>
      </div>
    </form>
  </Dialog>;
}

const lookupGroups = [
  { id: 'identity', label: 'Dados cadastrais', fields: ['legalName', 'tradeName', 'openingDate', 'size', 'legalType'] },
  { id: 'address', label: 'Endereço da sede', fields: ['street', 'number', 'complement', 'district', 'city', 'state', 'zipCode'] },
  { id: 'contact', label: 'Contato', fields: ['phone', 'email'] },
] as const;

function location(company: CompanyProfile): string {
  return [company.street, company.number, company.complement, company.district,
    [company.city, company.state].filter(Boolean).join(' / '), formatCep(company.zipCode ?? '')].filter(Boolean).join(' · ');
}

export function CompanyLookupDialog({ company, lists, onClose, onSaved }: {
  company: CompanyProfile;
  lists: DomainLists | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { preview, lookup } = useCompanyMutations();
  const [selection, setSelection] = useState<CompanyLookupGroup[]>([]);
  const next = preview.data?.company;
  const display = next ?? company;
  const status = display.registrationStatus && registrationStatusView(display.registrationStatus).label;
  const offered = next ? lookupGroups.filter(({ fields }) => fields.some((field) => next[field] !== company[field])) : [];
  const summaries = {
    identity: [display.legalName, display.tradeName, formatIsoDate(display.openingDate),
      lists?.companySizes.find(({ id }) => id === display.size)?.name,
      lists?.legalTypes.find(({ id }) => id === display.legalType)?.name].filter(Boolean).join(' · '),
    address: location(display),
    contact: [display.email, display.phone].filter(Boolean).join(' · '),
  };
  const busy = lookup.isPending || preview.isPending;

  return <Dialog portal open title="Dados da Receita Federal" onClose={onClose} size="card">
    <div className="grid gap-4">
      {company.document && <p className="text-sm text-slate-600 dark:text-slate-300">CNPJ {formatCnpj(company.document)}</p>}
      <dl className={fieldGrid}>
        <CompanyFact label="Razão social">{display.legalName}</CompanyFact>
        <CompanyFact label="Nome fantasia">{display.tradeName}</CompanyFact>
        <CompanyFact label="Situação cadastral">{status}</CompanyFact>
        <CompanyFact label="Natureza jurídica">{legalNatureLabel(display.legalNature)}</CompanyFact>
        <CompanyFact label="Endereço cadastral">{location(display)}</CompanyFact>
        <CompanyFact label="Atividade principal (CNAE)">{display.mainCnae && cnaeLabel(display.mainCnae)}</CompanyFact>
      </dl>
      {display.secondaryCnaes.length > 0 && <details className="text-sm text-slate-600 dark:text-slate-300">
        <summary className="cursor-pointer">Atividades secundárias</summary>
        <ul className="mt-2 space-y-1">{display.secondaryCnaes.map((cnae) => <li key={cnae.code}>{cnaeLabel(cnae)}</li>)}</ul>
      </details>}
      {company.lookedUpAt && <p className="text-xs text-slate-500 dark:text-slate-400">{lookupDateText(company.lookedUpAt)}</p>}
      {next && <div className="grid gap-2 rounded-lg bg-slate-50 p-3 dark:bg-slate-900">
        <p className="text-sm">{offered.length > 0 ? 'Escolha os dados do cadastro que deseja substituir.' : 'Os dados do cadastro já coincidem com a consulta.'}</p>
        {offered.map(({ id, label }) => <label key={id} className="flex cursor-pointer items-start gap-2 rounded-md p-1.5 text-sm">
          <input type="checkbox" aria-label={label} className="mt-0.5 size-4 shrink-0 accent-brand-600" checked={selection.includes(id)}
            onChange={(event) => {
              const { checked } = event.target;
              setSelection((current) => checked ? [...current, id] : current.filter((group) => group !== id));
            }} />
          <span className="min-w-0">
            {label}
            <span className="block break-words text-xs text-slate-600 dark:text-slate-300">{summaries[id]}</span>
          </span>
        </label>)}
        <p className="text-xs text-slate-500 dark:text-slate-400">Ao aplicar, a situação cadastral, a natureza jurídica e os CNAEs também são atualizados.</p>
      </div>}
      {(preview.error || lookup.error) && <p role="alert" className={profileError}>{preview.error?.message ?? lookup.error?.message}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>Fechar</Button>
        {(!preview.data || lookup.error?.status === 409) ? (
          <Button type="button" disabled={busy} icon={<RefreshCw size={15} aria-hidden="true" />} onClick={() => {
            lookup.reset();
            setSelection([]);
            preview.mutate();
          }}>{preview.isPending ? 'Consultando…' : 'Consultar pelo CNPJ'}</Button>
        ) : (
          <Button type="button" disabled={busy} onClick={() => {
            const revision = preview.data?.revision;
            if (revision) lookup.mutate({ revision, groups: selection }, { onSuccess: onSaved });
          }}>{lookup.isPending ? 'Aplicando…' : 'Aplicar consulta'}</Button>
        )}
      </div>
    </div>
  </Dialog>;
}
