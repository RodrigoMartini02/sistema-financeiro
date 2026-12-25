import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@ui/components/button';
import { formatCnpj, isValidCnpj } from '@ui/utils/brazilDocuments';
import { useDomainLists } from '../hooks/useDomainLists';
import {
  customerKeys,
  findCustomers,
  lookupCustomer,
  saveCustomer,
  type Bid,
  type Customer,
  type CustomerInput,
} from '../services/customers';
import {
  addressOf,
  applyContractor,
  initialCustomer,
  sameCity,
  cloneCustomer,
  changeCnpj,
  type Address,
} from '../utils/customerForm';
import { findPostalAddress } from '../utils/postalAddress';
import { MeasureField } from './commercial/MeasureField';
import { MunicipalityPicker } from './MunicipalityPicker';
import { card, control, Feedback, Field, muted, row } from './commercial/Kit';

type Profile = CustomerInput['profile'];
const types = [
  'Prefeitura',
  'Secretaria',
  'Câmara',
  'Fundação',
  'Autarquia',
  'Fundo',
  'Consórcio',
  'Governo estadual',
  'Órgão federal',
  'Empresa',
  'Outra',
];
const firstRow = 'grid min-w-0 gap-x-4 gap-y-2 md:grid-cols-[minmax(225px,3fr)_minmax(0,5fr)_minmax(0,3fr)]';

export function CustomerForm({
  account,
  customer,
  source,
  bid,
  saved,
}: {
  account: number;
  customer?: Customer;
  source?: Customer;
  bid?: Bid;
  saved: (customer: Customer) => void;
}) {
  const [form, setForm] = useState(() => (source ? cloneCustomer(source) : initialCustomer(customer, bid)));
  const { profile } = form;
  const update = (fields: Partial<Profile>) =>
    setForm((old) => ({ ...old, profile: { ...old.profile, ...fields } }));
  const [changing, setChanging] = useState(false);
  const domains = useDomainLists();
  const cities = domains.data?.municipalities ?? [];
  const selected = cities.find((item) =>
    profile.municipalityCode
      ? item.code === profile.municipalityCode
      : profile.city && sameCity(profile, item.name, item.state),
  );
  const code = selected?.code ?? profile.municipalityCode;
  const number = form.cnpj?.replace(/\D/g, '') ?? '';
  const valid = isValidCnpj(number);
  const existing = useQuery({
    queryKey: [...customerKeys(account), 'cnpj', number],
    queryFn: ({ signal }) => findCustomers(number, 0, false, signal),
    enabled: !customer && valid && (!source || source.cnpj !== number),
    select: (items) => items.filter((item) => item.cnpj === number),
  });
  const company = useMutation({
    mutationFn: async (before: CustomerInput) => {
      const digits = before.cnpj!;
      const result = await lookupCustomer(digits);
      return { before, after: applyContractor(before, digits, result) };
    },
    onSuccess: ({ after }) => {
      setChanging(false);
      setForm((old) => (old.cnpj === after.cnpj ? after : old));
    },
  });
  function enterCnpj(value: string) {
    const digits = value.replace(/\D/g, '').slice(0, 14);
    if (digits === number) return;
    const imported =
      company.data ??
      (source?.cnpj && source.cnpj === number
        ? { before: initialCustomer(), after: cloneCustomer(source) }
        : undefined);
    const draft = changeCnpj(form, digits, imported);
    setForm(draft);
    company.reset();
    setMessage('');
    if (isValidCnpj(digits)) company.mutate(draft);
  }
  const save = useMutation({
    mutationFn: (data: CustomerInput) => saveCustomer(data, customer?.id),
    onSuccess: saved,
  });
  const fiscal = profile.contractorAddress;
  const differentAddress =
    fiscal &&
    (['street', 'zipCode', 'number', 'district', 'complement'] as const).some(
      (key) => profile[key] !== fiscal[key],
    );
  const [message, setMessage] = useState('');
  const postal = useMutation({
    mutationFn: findPostalAddress,
    onSuccess: (address, code) => {
      if (profile.zipCode.replace(/\D/g, '') !== code) return;
      if (!sameCity(profile, address.city, address.state)) {
        setMessage(
          'O CEP pertence a ' + address.city + '/' + address.state + '. Confira o município selecionado.',
        );
        return;
      }
      update({ street: profile.street || address.street, district: profile.district || address.district });
    },
    onError: () => setMessage('Não foi possível consultar o CEP. Preencha o endereço manualmente.'),
  });
  function copyAddress(address: Address) {
    if (!sameCity(profile, address.city, address.state)) {
      setMessage('O endereço do contratante fica em outro município. Informe o endereço do cliente.');
      return;
    }
    if (
      (profile.street || profile.number || profile.district || profile.zipCode || profile.complement) &&
      !window.confirm('Substituir o endereço do cliente pelo endereço cadastrado no CNPJ?')
    )
      return;
    update(addressOf(address));
    setMessage('');
  }
  const disabled = save.isPending || company.isPending;
  const [validation, setValidation] = useState('');
  const cityText = [selected?.name || profile.city, selected?.state || profile.state].filter(Boolean).join('/');
  const hasCity = !!code || !!customer;

  function submit(archived: boolean) {
    if (changing || !hasCity) {
      setValidation('Selecione o município na lista.');
      return;
    }
    if (!profile.displayName?.trim()) {
      setValidation('Informe o nome do cliente.');
      return;
    }
    if (form.cnpj && (!valid || !form.legalName.trim())) {
      setValidation('Confira o CNPJ e a razão social do contratante.');
      return;
    }
    setValidation('');
    save.mutate({
      ...form,
      archived,
      cnpj: number || null,
      profile: {
        ...profile,
        municipalityCode: code,
        contacts: customer?.profile.contacts ?? [],
        mainContactId: customer?.profile.mainContactId,
      },
    });
  }
  function textField(
    key:
      | 'displayName'
      | 'tradeName'
      | 'phone'
      | 'email'
      | 'website'
      | 'street'
      | 'number'
      | 'district'
      | 'complement'
      | 'populationSource',
    label: string,
  ) {
    return (
      <Field label={label}>
        <input
          className={control}
          maxLength={200}
          required={key === 'displayName'}
          value={profile[key] ?? ''}
          inputMode={key === 'phone' ? 'tel' : key === 'email' ? 'email' : undefined}
          onChange={(e) => update({ [key]: e.target.value })}
        />
      </Field>
    );
  }

  return (
    <form
      className={
        card + ' lg:space-y-2 lg:py-3 [--control-h:var(--action-h)] [--action-compact:var(--action-h)]'
      }
      onChange={() => setValidation('')}
      onSubmit={(e) => {
        e.preventDefault();
        if (!disabled && !postal.isPending) submit(form.archived);
      }}
    >
      <fieldset disabled={disabled} className="min-w-0 space-y-2">
        <div className={firstRow}>
          <div className="flex min-w-0 items-end gap-2">
            <label className="min-w-0 flex-1 font-medium">
              CNPJ do contratante
              <input
                className={control}
                inputMode="numeric"
                maxLength={18}
                readOnly={!!customer?.cnpj}
                value={number.length === 14 ? formatCnpj(number) : number}
                onChange={(e) => enterCnpj(e.target.value)}
              />
            </label>
            <Button
              type="button"
              size="icon"
              variant="secondary"
              title="Consultar CNPJ"
              aria-label="Consultar CNPJ"
              disabled={!valid || company.isSuccess}
              onClick={() => company.mutate(form)}
            >
              <Search aria-hidden size={18} />
            </Button>
          </div>
          <Field label="Razão social do contratante">
            <input
              className={control}
              maxLength={200}
              required={!!number}
              value={form.legalName}
              onChange={(e) => setForm({ ...form, legalName: e.target.value })}
            />
          </Field>
          {textField('tradeName', 'Nome fantasia')}
        </div>
        <Feedback error={company.error} pending={company.isPending} />
        {number.length === 14 && !valid && <p role="alert">Confira os dígitos do CNPJ.</p>}
        {!customer && source?.cnpj !== number && !!existing.data?.length && (
          <div className={row}>
            <span className={muted}>Já cadastrados com este CNPJ</span>
            {existing.data.map((item) => (
              <Link key={item.id} className="underline" to={'/clientes?id=' + item.id}>
                {item.displayName}
              </Link>
            ))}
          </div>
        )}
        <div className={firstRow}>
          <div className="min-w-0 space-y-1">
            <span className="font-medium">Município</span>
            <MunicipalityPicker
              key={company.data ? 'consultado' : 'manual'}
              label="Município"
              municipalities={cities}
              selected={[]}
              maxItems={1}
              nameOf={(value) => cities.find((item) => item.code === value)?.name}
              disabled={domains.isLoading}
              inline={{ value: cityText, onEditing: setChanging }}
              onChange={([next]) => {
                const target = cities.find((v) => v.code === next);
                if (!target) return;
                update({ municipalityCode: target.code, city: target.name, state: target.state });
                setValidation('');
                setMessage('');
              }}
            />
            <Feedback pending={domains.isLoading} error={domains.error} />
          </div>

          {textField('displayName', 'Nome do cliente')}
          <Field label="Tipo de entidade">
            <select
              className={control}
              value={profile.entityType}
              onChange={(e) => update({ entityType: e.target.value })}
            >
              {Array.from(new Set([...types, profile.entityType])).map((type) => (
                <option key={type}>{type}</option>
              ))}
            </select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-[minmax(7rem,1fr)_minmax(8.5rem,1fr)_minmax(0,2fr)] lg:grid-cols-[minmax(8rem,1fr)_minmax(9rem,1fr)_minmax(0,2fr)_minmax(0,3fr)]">
          <MeasureField
            label="População"
            value={profile.population}
            change={(population) => update({ population: population ?? undefined })}
          />
          <Field label="Ano de referência">
            <input
              className={control}
              type="number"
              min={1000}
              max={9999}
              value={profile.populationYear ?? ''}
              onChange={(e) =>
                update({ populationYear: e.target.value === '' ? undefined : e.target.valueAsNumber })
              }
            />
          </Field>
          <div className="col-span-2 sm:col-span-1">{textField('populationSource', 'Fonte da população')}</div>
          <div className="col-span-full lg:col-span-1">{textField('website', 'Site')}</div>
        </div>
        <div className="grid gap-x-4 gap-y-2 sm:grid-cols-3">
          <MeasureField
            label="Receita anual (R$)"
            digits={2}
            value={profile.revenueCents}
            change={(revenueCents) => update({ revenueCents })}
          />
          <MeasureField
            label="Frota de veículos"
            value={profile.fleetSize}
            change={(fleetSize) => update({ fleetSize })}
          />
          <MeasureField
            label="Número de funcionários"
            value={profile.employees}
            change={(employees) => update({ employees })}
          />
        </div>
        <div className={row + ' border-t border-slate-200 pt-2 dark:border-slate-700'}>
          <h2 className="font-semibold">Endereço e atendimento</h2>
          {fiscal && (fiscal.street || fiscal.zipCode) && differentAddress && (
            <>
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => copyAddress(fiscal)}
                disabled={postal.isPending}
              >
                Usar endereço do CNPJ
              </Button>
              <span className={muted}>
                {[fiscal.street, fiscal.number, fiscal.city, fiscal.state].filter(Boolean).join(', ')}
              </span>
            </>
          )}
        </div>
        <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 sm:gap-x-4 sm:grid-cols-[8rem_minmax(0,1fr)_6rem] lg:grid-cols-[9rem_minmax(0,2fr)_6rem_minmax(0,1fr)]">
          <Field label="CEP">
            <input
              className={control}
              autoComplete="postal-code"
              inputMode="numeric"
              maxLength={9}
              value={profile.zipCode}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
                update({ zipCode: digits });
                setMessage('');
                if (digits.length === 8) postal.mutate(digits);
              }}
            />
          </Field>
          {textField('street', 'Logradouro')}
          {textField('number', 'Número')}
          <div className="sm:col-span-full lg:col-span-1">{textField('complement', 'Complemento')}</div>
        </div>
        {postal.isPending && (
          <p role="status" className={muted}>
            Consultando CEP…
          </p>
        )}
        {message && (
          <p role="status" className={muted}>
            {message}
          </p>
        )}
        <div className="grid grid-cols-2 gap-x-3 gap-y-2 sm:gap-x-4 sm:grid-cols-[minmax(0,3fr)_minmax(9.5rem,2fr)_minmax(0,4fr)]">
          {textField('district', 'Bairro')}
          {textField('phone', 'Telefone')}
          <div className="col-span-full sm:col-span-1">{textField('email', 'E-mail')}</div>
        </div>
      </fieldset>
      {validation && <p role="alert">{validation}</p>}
      <Feedback error={save.error} />
      <div className={row + ' justify-end'}>
        {customer && (
          <Button
            type="button"
            variant="secondary"
            disabled={disabled || postal.isPending}
            onClick={(event) => {
              if (!event.currentTarget.form?.reportValidity()) return;
              if (customer.archived || window.confirm('Arquivar este cliente e preservar seu histórico?'))
                submit(!customer.archived);
            }}
          >
            {customer.archived ? 'Reativar' : 'Arquivar'}
          </Button>
        )}
        <Button disabled={disabled || postal.isPending} type="submit">
          {save.isPending ? 'Salvando…' : 'Salvar'}
        </Button>
      </div>
    </form>
  );
}
