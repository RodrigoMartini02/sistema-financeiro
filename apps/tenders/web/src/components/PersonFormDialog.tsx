import { useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, PasswordInput, Select } from '@ui/components/form';
import { useConfirm } from '@ui/context/ConfirmContext';
import { BRAZIL_STATES, formatCep, formatCpf, formatPhone, onlyDigits } from '@ui/utils/brazilDocuments';
import { personRequiredDocumentTypes } from '../../../api/src/domains';
import { useDomainLists } from '../hooks/useDomainLists';
import { useTeamMemberPhoto } from '../hooks/useTeam';
import { useTeamAccess } from '../hooks/useTeamAccess';
import { useDocumentWriteAccess } from '../hooks/useDocumentWriteAccess';
import { usePostalAutofill } from '../hooks/usePostalAutofill';
import { useDeleteVaultPerson, useVaultPeople } from '../hooks/useVault';
import { fetchBilling } from '../services/billingService';
import { tendersQueryKeys } from '../services/queryKeys';
import { getUser, logout } from '../services/session';
import { TendersApiError } from '../services/tendersApiError';
import { createVaultDocument, saveDependent } from '../services/vaultService';
import type { VaultPerson, VaultPersonDetails } from '../types';
import { formatCents, priceNote, usersLabel } from '../utils/billing';
import { rememberLoggedUserName } from '../utils/loggedUser';
import { fillEmptyAddress } from '../utils/postalAddress';
import { MIN_PASSWORD_LENGTH } from '../utils/teamMembers';
import {
  MAX_PERSON_EMAIL_LENGTH, MAX_PERSON_NAME_LENGTH, MAX_PERSON_PHONE_LENGTH,
  buildNewDocument, buildNewPerson, findDocumentTypeInfo, personFormFrom, readFileAsDataUrl, validatePersonForm, withRepresentative,
  type PersonFormErrors, type PersonFormValues,
} from '../utils/vault';
import { DocumentationFilesTab } from './DocumentationFilesTab';
import type { DocumentDraft } from './DocumentFormDialog';
import { PhotoControl } from './settings/PhotoControl';

export interface PersonFormTarget {
  person?: VaultPerson;
  user?: {
    id: number; name: string; cpf: string; email: string; phone: string;
    owner?: boolean; hasAccess?: boolean; photoUrl?: string | null;
  };
}

interface PersonFormDialogProps {
  target: PersonFormTarget;
  accountId: number;
  canManageTeam: boolean;
  onClose: () => void;
  onSaved: (personId: number) => void;
  onWarning: (warning: string | null) => void;
}

const civilFields = [
  ['rg', 'RG', 30], ['rgIssuer', 'Órgão expedidor', 40], ['rgState', 'UF de emissão', 2],
  ['nationality', 'Nacionalidade', 80], ['maritalStatus', 'Estado civil', 60], ['occupation', 'Profissão', 120],
] as const;

const addressFields = [
  ['zipCode', 'CEP', 9], ['street', 'Logradouro', 200], ['number', 'Número', 20],
  ['complement', 'Complemento', 200], ['district', 'Bairro', 100], ['city', 'Município', 100], ['state', 'UF', 2],
] as const;

type DetailField = typeof civilFields[number] | typeof addressFields[number];
const sectionClass = 'grid min-w-0 gap-3 border-t border-slate-200 pt-3 dark:border-slate-700';
const legendClass = 'pr-2 text-sm font-medium text-slate-800 dark:text-slate-100';

export function PersonFormDialog({ target, accountId, canManageTeam, onClose, onSaved, onWarning }: PersonFormDialogProps) {
  const client = useQueryClient();
  const confirm = useConfirm();
  const removePerson = useDeleteVaultPerson();
  // Excluir a ficha apaga os documentos dela: o dependente só exclui a própria (task F).
  const { canWrite: canWriteDocuments } = useDocumentWriteAccess();
  const catalog = useDomainLists().data?.documentTypes;
  const access = useTeamAccess();
  const photo = useTeamMemberPhoto();
  const running = useRef(false);
  const [personId, setPersonId] = useState(target.person?.id);
  const [userId, setUserId] = useState(target.user?.id ?? target.person?.userId ?? undefined);
  const hasAccess = access.data?.member.hasAccess ?? target.user?.hasAccess;
  const isSelf = userId !== undefined && userId === getUser()?.id;
  const canSetPassword = canManageTeam || isSelf;
  // A ficha de outra pessoa o dependente só consulta; altera a própria (a API confere de novo).
  const readOnly = !canManageTeam && !isSelf;
  const loginEmailReadOnly = userId !== undefined && (!canManageTeam || isSelf || target.user?.owner === true);
  const billing = useQuery({ queryKey: tendersQueryKeys.billing(accountId), queryFn: () => fetchBilling(accountId),
    enabled: canManageTeam && (userId === undefined || hasAccess === false) });
  const subscription = billing.data?.subscription;
  const [values, setValues] = useState<PersonFormValues>(() => personFormFrom(target.person, formatCpf, target.user));
  const [details, setDetails] = useState<VaultPersonDetails>(() => Object.fromEntries(
    [...civilFields, ...addressFields].map(([field]) => [field, target.person?.[field] ?? '']),
  ));
  // CEP com 8 dígitos preenche logradouro, bairro, município e UF que estiverem vazios.
  const postal = usePostalAutofill((found) => setDetails((current) => ({ ...current, ...fillEmptyAddress(current, found) })));
  const [errors, setErrors] = useState<PersonFormErrors & { password?: string }>({});
  const [saveError, setSaveError] = useState<Error | null>(null);
  const [saving, setSaving] = useState(false);
  // Ficha nova (task F): os documentos vão como rascunhos e são enviados logo depois de salvar; o documento de identidade (e a
  // Procuração, se Representante) é obrigatório. Só quem poderá alterar a ficha anexa: o titular ou a própria pessoa.
  const [drafts, setDrafts] = useState<DocumentDraft[]>([]);
  const [documentsError, setDocumentsError] = useState('');
  const draftsHere = personId === undefined && (canWriteDocuments(null) || isSelf);
  // O CPF de uma ficha que já existe liga o login a ela: os documentos dela já contam, sem anexar de novo.
  const people = useVaultPeople(draftsHere);
  const existingSheet = draftsHere && people.data?.items.some((person) => person.cpf === onlyDigits(values.cpf));
  const initialPasswordRequired = canManageTeam && userId === undefined && personId === undefined;
  const loginRequired = initialPasswordRequired || (canManageTeam && userId !== undefined);
  const busy = saving || access.isPending || removePerson.isPending || photo.isPending;
  const setField = <K extends keyof PersonFormValues>(field: K, value: PersonFormValues[K]) =>
    setValues((current) => ({ ...current, [field]: value }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current || busy || readOnly) return;
    const form = event.currentTarget;
    const password = String(new FormData(form).get('password') ?? '');
    const found: typeof errors = validatePersonForm(values);
    if ((loginRequired || password) && !values.email.trim()) found.email = 'Informe o e-mail de login.';
    if (initialPasswordRequired && !password) found.password = 'Informe a senha inicial.';
    else if (password && password.length < MIN_PASSWORD_LENGTH) found.password = `Use pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
    setErrors(found);
    if (Object.keys(found).length) return;
    const typeName = (id: string) => findDocumentTypeInfo(catalog, id)?.name ?? id;
    const missing = draftsHere && !existingSheet
      ? personRequiredDocumentTypes(values.roles).filter((type) => !drafts.some((draft) => draft.values.type === type)) : [];
    setDocumentsError(missing.length ? 'Anexe ' + missing.map(typeName).join(' e ') + ' antes de salvar.' : '');
    if (missing.length) return;

    running.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await saveDependent({ personId, userId, person: { ...buildNewPerson(values), ...details }, password });
      const saved = result.person;
      const passwordField = form.elements.namedItem('password');
      if (passwordField instanceof HTMLInputElement) passwordField.value = '';
      if (result.ownerName) rememberLoggedUserName(result.ownerName.name, result.ownerName.lastName);
      onWarning(result.warning);

      // Os rascunhos vão para a ficha recém-salva; o uploadId torna o reenvio seguro.
      const failed: string[] = [];
      for (const draft of drafts) {
        try {
          const data = await readFileAsDataUrl(draft.file);
          await createVaultDocument({ ...buildNewDocument({ ...draft.values, personId: String(saved.id) },
            { name: draft.file.name, data }, catalog), uploadId: draft.id });
        } catch (error) {
          failed.push(typeName(draft.values.type) + (error instanceof Error ? ': ' + error.message : ''));
        }
      }
      // A lista do cofre é lida de novo antes de a grade passar à ficha salva: sem piscar "Sem arquivo" no meio.
      await client.invalidateQueries({ queryKey: tendersQueryKeys.vault });
      setPersonId(saved.id);
      setUserId(saved.userId ?? undefined);
      setDrafts([]);
      if (result.ownerName) void client.invalidateQueries({ queryKey: tendersQueryKeys.ownerProfile });
      if (saved.userId != null) void client.invalidateQueries({ queryKey: tendersQueryKeys.team });
      if (result.accessCreated) {
        void client.invalidateQueries({ queryKey: tendersQueryKeys.billingAll });
        void client.invalidateQueries({ queryKey: tendersQueryKeys.access });
      }
      if (failed.length) {
        setDocumentsError('A ficha foi salva, mas não foi possível enviar ' + failed.join('; ') + '. Anexe de novo abaixo.');
        return;
      }
      onSaved(saved.id);
    } catch (error) {
      setSaveError(error instanceof Error ? error : new Error('Não foi possível salvar o dependente.'));
    } finally {
      running.current = false;
      setSaving(false);
    }
  }

  async function deleteSheet() {
    if (personId === undefined) return;
    const confirmed = await confirm({
      title: 'Excluir ficha pessoal',
      message: `A ficha de ${values.name} e os arquivos pessoais associados serão excluídos.`,
      confirmLabel: 'Excluir ficha',
      variant: 'danger',
    });
    if (confirmed) removePerson.mutate(personId, { onSuccess: onClose });
  }

  function detailInput([field, label, limit]: DetailField) {
    const value = details[field] ?? '';
    const setDetail = (text: string) => setDetails((current) => ({ ...current, [field]: text }));
    return <Field key={field} label={label}>
      {field === 'state' || field === 'rgState'
        ? <Select aria-label={label} value={value} onChange={(event) => setDetail(event.target.value)}>
            <option value="">Selecione</option>
            {BRAZIL_STATES.map((state) => <option key={state} value={state}>{state}</option>)}
          </Select>
        : <Input aria-label={label} maxLength={limit} value={field === 'zipCode' ? formatCep(value) : value}
            inputMode={field === 'zipCode' ? 'numeric' : undefined}
            onChange={(event) => {
              if (field !== 'zipCode') {
                setDetail(event.target.value);
                return;
              }
              const cep = formatCep(event.target.value);
              setDetail(cep);
              if (!readOnly) postal.lookup(cep);
            }} />}
    </Field>;
  }

  return <Dialog portal open title={isSelf ? 'Sua ficha' : readOnly ? 'Ficha da pessoa' : target.person || target.user ? 'Editar dependente' : 'Adicionar dependente'}
    onClose={() => { if (!running.current && !busy) onClose(); }} size="xl" scrollBody={false}>
    <form className="flex min-h-0 flex-col" onSubmit={(event) => void handleSubmit(event)} noValidate>
      <div className="scrollbar-thin min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-[var(--dialog-px)] py-4">
        <fieldset className="grid min-w-0 gap-3" disabled={saving || readOnly}>
          <legend className={legendClass}>Dados pessoais</legend>
          {canManageTeam && userId !== undefined && target.user?.hasAccess !== undefined && <PhotoControl name={values.name}
            photoUrl={photo.data ? photo.data.member.photoUrl : target.user.photoUrl ?? null}
            onUpload={(image) => photo.mutate({ userId, image })}
            onRemove={() => photo.mutate({ userId, image: null })}
            busy={busy} error={photo.error?.message ?? null} />}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Nome completo" required error={errors.name}>
              <Input aria-label="Nome completo" maxLength={MAX_PERSON_NAME_LENGTH} value={values.name}
                onChange={(event) => setField('name', event.target.value)} data-dialog-autofocus />
            </Field>
            <Field label="CPF" required error={errors.cpf}>
              <Input aria-label="CPF" inputMode="numeric" maxLength={14} value={values.cpf}
                readOnly={Boolean(target.user?.cpf)}
                onChange={(event) => setField('cpf', formatCpf(event.target.value))} />
            </Field>
            <Field label="Telefone">
              <Input aria-label="Telefone" inputMode="tel" maxLength={MAX_PERSON_PHONE_LENGTH} value={values.phone}
                onChange={(event) => setField('phone', formatPhone(event.target.value))} />
            </Field>
            {civilFields.map(detailInput)}
          </div>
        </fieldset>

        <fieldset className={sectionClass} disabled={saving || readOnly}>
          <legend className={legendClass}>{!canManageTeam && userId === undefined ? 'Contato' : 'Dados de login'}</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label={!canManageTeam && userId === undefined ? 'E-mail' : 'E-mail de login'}
              required={loginRequired && !loginEmailReadOnly} error={errors.email}>
              <Input aria-label={!canManageTeam && userId === undefined ? 'E-mail' : 'E-mail de login'}
                type="email" maxLength={MAX_PERSON_EMAIL_LENGTH} value={values.email}
                readOnly={loginEmailReadOnly} onChange={(event) => setField('email', event.target.value)} />
            </Field>
            {canSetPassword && <Field label={userId === undefined ? 'Senha inicial' : 'Nova senha'} error={errors.password}
              required={initialPasswordRequired}>
              <PasswordInput aria-label={userId === undefined ? 'Senha inicial' : 'Nova senha'}
                name="password" autoComplete="new-password" />
            </Field>}
          </div>
          {(userId === undefined || hasAccess === false) && billing.data && subscription?.accessType === 'assinatura' &&
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {priceNote(billing.data.price)} Atualmente são {usersLabel(subscription.usersCount)}, {formatCents(subscription.monthlyAmountCents)}/mês.
            </p>}
        </fieldset>

        <fieldset className={sectionClass} disabled={saving || readOnly}>
          <legend className={legendClass}>Representação</legend>
          <label className="flex w-fit cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-sm dark:border-slate-600">
            <input type="checkbox" className="size-4 shrink-0 accent-brand-600" checked={values.roles.includes('REPRESENTANTE')}
              onChange={(event) => setField('roles', withRepresentative(values.roles, event.target.checked))} />
            Representante
          </label>
          <p className="text-xs text-slate-500 dark:text-slate-400">Assina propostas e declarações pela empresa, como o sócio-administrador.</p>
        </fieldset>

        <fieldset className={sectionClass} disabled={saving || readOnly}>
          <legend className={legendClass}>Endereço residencial</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">{addressFields.map(detailInput)}</div>
          {postal.message && <p role="status" className="text-xs text-slate-500 dark:text-slate-400">{postal.message}</p>}
        </fieldset>

        {(personId !== undefined || draftsHere) && <fieldset className={sectionClass} disabled={saving}>
          <legend className={legendClass}>Documentos pessoais</legend>
          {draftsHere && !existingSheet && <p className="text-xs text-slate-500 dark:text-slate-400">
            Obrigatórios: documento de identidade{personRequiredDocumentTypes(values.roles).length > 1 ? ' e procuração (Representante)' : ''}.
            Os arquivos são enviados ao salvar.
          </p>}
          <DocumentationFilesTab section="personal" person={personId !== undefined ? { id: personId, roles: values.roles, disabled: saving } : {
            drafts, roles: values.roles, disabled: saving,
            onSaveDraft: (draft) => { setDocumentsError(''); setDrafts((current) => [...current.filter(({ id }) => id !== draft.id), draft]); },
            onDiscardDraft: (id) => setDrafts((current) => current.filter((draft) => draft.id !== id)),
          }} />
        </fieldset>}

      </div>
      <div className="grid shrink-0 gap-2 border-t border-slate-200 px-[var(--dialog-px)] py-3 dark:border-slate-700">
        {(saveError || access.error || removePerson.error || documentsError) && <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {saveError?.message ?? access.error?.message ?? removePerson.error?.message ?? documentsError}
        </p>}
        <div className="flex flex-wrap justify-end gap-2">
          {personId !== undefined && canWriteDocuments(personId) && <Button type="button" variant="ghost" className="mr-auto" disabled={busy}
            onClick={() => void deleteSheet()}>Excluir ficha</Button>}
          {canManageTeam && userId !== undefined && hasAccess !== undefined && <Button type="button" variant="secondary" disabled={busy}
            onClick={() => access.mutate({ userId, hasAccess: !hasAccess }, { onSuccess: (change) => onWarning(change.warning) })}>
            {hasAccess ? 'Suspender login' : 'Reativar login'}
          </Button>}
          {saveError instanceof TendersApiError && saveError.code === 'PASSWORD_REAUTH_REQUIRED' &&
            <Button type="button" variant="secondary" onClick={() => logout()}>Entrar novamente</Button>}
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>{readOnly ? 'Fechar' : 'Cancelar'}</Button>
          {!readOnly && <Button type="submit" disabled={busy}>{saving ? 'Salvando…' : 'Salvar'}</Button>}
        </div>
      </div>
    </form>
  </Dialog>;
}
