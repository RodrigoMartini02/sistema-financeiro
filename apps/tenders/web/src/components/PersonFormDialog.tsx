import { useId, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@ui/components/button';
import { IsoDateField } from '@ui/components/DateField';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, PasswordInput, Select } from '@ui/components/form';
import { useConfirm } from '@ui/context/ConfirmContext';
import { BRAZIL_STATES, formatCep, formatCpf, formatPhone } from '@ui/utils/brazilDocuments';
import { isCompanyPartnerRole } from '../../../api/src/domains';
import { useTeamMemberPhoto } from '../hooks/useTeam';
import { useTeamAccess } from '../hooks/useTeamAccess';
import { useDeleteVaultPerson, useVaultDocuments } from '../hooks/useVault';
import { useVaultDocumentActions } from '../hooks/useVaultDocumentActions';
import { fetchBilling } from '../services/billingService';
import { tendersQueryKeys } from '../services/queryKeys';
import { getUser, logout } from '../services/session';
import { TendersApiError } from '../services/tendersApiError';
import { createVaultDocument, saveDependent, updateVaultDocument } from '../services/vaultService';
import type { DocumentTypeInfo, VaultDocument, VaultPerson, VaultPersonDetails } from '../types';
import { formatCents, priceNote, usersLabel } from '../utils/billing';
import { formatIsoDate } from '../utils/dates';
import { rememberLoggedUserName } from '../utils/loggedUser';
import { MIN_PASSWORD_LENGTH } from '../utils/teamMembers';
import {
  DOCUMENT_FILE_ACCEPT, MAX_PERSON_EMAIL_LENGTH, MAX_PERSON_NAME_LENGTH, MAX_PERSON_PHONE_LENGTH,
  buildNewPerson, documentsOfPerson, personFormFrom, readFileAsDataUrl, validateDocumentFile, validatePersonForm,
  type PersonFormErrors, type PersonFormValues,
} from '../utils/vault';
import { PhotoControl } from './settings/PhotoControl';
import { DocumentFormDialog } from './DocumentFormDialog';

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
  roles: ReadonlyArray<{ id: string; name: string }>;
  documentTypes: readonly DocumentTypeInfo[];
  onClose: () => void;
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
type PendingAttachment = {
  id: string; file: File; type: string; documentId?: number; validUntil?: string; error?: string;
};

const sectionClass = 'grid min-w-0 gap-3 border-t border-slate-200 pt-3 dark:border-slate-700';
const legendClass = 'pr-2 text-sm font-medium text-slate-800 dark:text-slate-100';

export function PersonFormDialog({ target, accountId, canManageTeam, roles, documentTypes, onClose, onWarning }: PersonFormDialogProps) {
  const client = useQueryClient();
  const confirm = useConfirm();
  const documents = useVaultDocuments();
  const removePerson = useDeleteVaultPerson();
  const access = useTeamAccess();
  const photo = useTeamMemberPhoto();
  const fileInputId = useId();
  const running = useRef(false);
  const [personId, setPersonId] = useState(target.person?.id);
  const [userId, setUserId] = useState(target.user?.id ?? target.person?.userId ?? undefined);
  const hasAccess = access.data?.member.hasAccess ?? target.user?.hasAccess;
  const isSelf = userId !== undefined && userId === getUser()?.id;
  const canSetPassword = canManageTeam || isSelf;
  const loginEmailReadOnly = userId !== undefined && (!canManageTeam || isSelf || target.user?.owner === true);
  const billing = useQuery({ queryKey: tendersQueryKeys.billing(accountId), queryFn: () => fetchBilling(accountId),
    enabled: canManageTeam && (userId === undefined || hasAccess === false) });
  const subscription = billing.data?.subscription;
  const [values, setValues] = useState<PersonFormValues>(() => personFormFrom(target.person, formatCpf, target.user));
  const [details, setDetails] = useState<VaultPersonDetails>(() => Object.fromEntries(
    [...civilFields, ...addressFields].map(([field]) => [field, target.person?.[field] ?? '']),
  ));
  const [errors, setErrors] = useState<PersonFormErrors & { password?: string }>({});
  const [saveError, setSaveError] = useState<Error | null>(null);
  const [saving, setSaving] = useState(false);
  const [attachmentType, setAttachmentType] = useState('DOCUMENTO_IDENTIDADE');
  const [selectedPowerOfAttorney, setSelectedPowerOfAttorney] = useState<VaultDocument | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  const [uploaded, setUploaded] = useState<string[]>([]);
  const storageAvailable = documents.data?.storageAvailable === true;
  const { actions, error: documentError } = useVaultDocumentActions({ types: documentTypes, storageAvailable });
  const initialPasswordRequired = canManageTeam && userId === undefined && personId === undefined;
  const loginRequired = initialPasswordRequired || (canManageTeam && userId !== undefined);
  const personalTypes = documentTypes.filter((type) => type.id === 'DOCUMENTO_IDENTIDADE' || type.id === 'PROCURACAO');
  const selectedType = personalTypes.find((type) => type.id === attachmentType);
  const busy = saving || access.isPending || removePerson.isPending || photo.isPending;
  const setField = <K extends keyof PersonFormValues>(field: K, value: PersonFormValues[K]) =>
    setValues((current) => ({ ...current, [field]: value }));

  function queueAttachment(file: File, metadata: Pick<PendingAttachment, 'type' | 'documentId'>) {
    const issue = validateDocumentFile(file);
    setAttachmentError(issue);
    if (issue) return false;
    const id = crypto.randomUUID();
    setPending((current) => [
      ...current.filter((item) => metadata.documentId === undefined || item.documentId !== metadata.documentId),
      { id, file, ...metadata },
    ]);
    return true;
  }

  function addAttachment(file: File) {
    if (!selectedType) return setAttachmentError('Selecione o tipo do documento.');
    queueAttachment(file, { type: selectedType.id });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current || busy) return;
    const form = event.currentTarget;
    const password = String(new FormData(form).get('password') ?? '');
    const found: typeof errors = validatePersonForm(values);
    if ((loginRequired || password) && !values.email.trim()) found.email = 'Informe o e-mail de login.';
    if (initialPasswordRequired && !password) found.password = 'Informe a senha inicial.';
    else if (password && password.length < MIN_PASSWORD_LENGTH) found.password = `Use pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
    setErrors(found);
    if (Object.keys(found).length) return;

    running.current = true;
    setSaving(true);
    setSaveError(null);
    setAttachmentError(null);
    try {
      const result = await saveDependent({ personId, userId, person: { ...buildNewPerson(values), ...details }, password });
      const saved = result.person;
      setPersonId(saved.id);
      setUserId(saved.userId ?? undefined);
      const passwordField = form.elements.namedItem('password');
      if (passwordField instanceof HTMLInputElement) passwordField.value = '';
      if (result.ownerName) rememberLoggedUserName(result.ownerName.name, result.ownerName.lastName);
      onWarning(result.warning);

      let attachmentFailed = false;
      for (const attachment of pending) {
        try {
          const file = { name: attachment.file.name, data: await readFileAsDataUrl(attachment.file) };
          if (attachment.documentId !== undefined) await updateVaultDocument(attachment.documentId, { file });
          else await createVaultDocument({
            type: attachment.type, validUntil: attachment.validUntil || undefined,
            personId: saved.id, uploadId: attachment.id, file,
          });
          setPending((current) => current.filter(({ id }) => id !== attachment.id));
          setUploaded((current) => [...current, attachment.file.name]);
        } catch (error) {
          attachmentFailed = true;
          setPending((current) => current.map((item) => item.id !== attachment.id ? item : {
            ...item, error: error instanceof Error ? error.message : 'Não foi possível enviar o arquivo.',
          }));
        }
      }
      void client.invalidateQueries({ queryKey: tendersQueryKeys.vault });
      void client.invalidateQueries({ queryKey: tendersQueryKeys.sanctions });
      if (result.ownerName) void client.invalidateQueries({ queryKey: tendersQueryKeys.ownerProfile });
      if (saved.userId != null) void client.invalidateQueries({ queryKey: tendersQueryKeys.team });
      if (result.accessCreated) {
        void client.invalidateQueries({ queryKey: tendersQueryKeys.billingAll });
        void client.invalidateQueries({ queryKey: tendersQueryKeys.access });
      }
      if (attachmentFailed) setAttachmentError('Os dados foram salvos. Clique em Salvar para reenviar os arquivos pendentes.');
      else onClose();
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
            onChange={(event) => setDetail(field === 'zipCode' ? formatCep(event.target.value) : event.target.value)} />}
    </Field>;
  }

  const savedDocuments = personId === undefined ? [] : documentsOfPerson(documents.data?.items, personId);
  const personalFiles = savedDocuments.filter(({ type }) => type !== 'PROCURACAO');
  const powersOfAttorney = savedDocuments.filter(({ type }) => type === 'PROCURACAO');
  return <>
  <Dialog portal open title={target.person || target.user ? 'Editar dependente' : 'Adicionar dependente'}
    onClose={() => { if (!running.current && !busy) onClose(); }} size="xl" scrollBody={false}>
    <form className="flex min-h-0 flex-col" onSubmit={(event) => void handleSubmit(event)} noValidate>
      <div className="scrollbar-thin min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-[var(--dialog-px)] py-4">
        <fieldset className="grid min-w-0 gap-3" disabled={saving}>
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

        <fieldset className={sectionClass} disabled={saving}>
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

        <fieldset className={sectionClass} disabled={saving}>
          <legend className={legendClass}>Papéis na empresa</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {roles.filter(({ id }) => !isCompanyPartnerRole(id)).map((role) => (
              <label key={role.id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-sm dark:border-slate-600">
                <input type="checkbox" className="size-4 shrink-0 accent-brand-600" checked={values.roles.includes(role.id)}
                  onChange={(event) => setField('roles', event.target.checked
                    ? [...values.roles, role.id] : values.roles.filter((value) => value !== role.id))} />
                {role.name}
              </label>
            ))}
          </div>
          {errors.roles && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{errors.roles}</p>}
        </fieldset>

        <fieldset className={sectionClass} disabled={saving}>
          <legend className={legendClass}>Endereço residencial</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">{addressFields.map(detailInput)}</div>
        </fieldset>

        <fieldset className={sectionClass} disabled={saving}>
          <legend className={legendClass}>Documentos pessoais</legend>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
            <Field label="Tipo de documento">
              <Select aria-label="Tipo de documento" value={attachmentType}
                onChange={(event) => setAttachmentType(event.target.value)}>
                {personalTypes.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
              </Select>
            </Field>
            <label htmlFor={fileInputId} className={storageAvailable && selectedType
              ? 'cursor-pointer rounded-lg border border-slate-300 px-4 py-2 text-sm has-[:focus-visible]:outline dark:border-slate-600'
              : 'cursor-not-allowed rounded-lg border border-slate-300 px-4 py-2 text-sm opacity-50'}>
              Anexar arquivo
              <input id={fileInputId} className="sr-only" type="file" accept={DOCUMENT_FILE_ACCEPT}
                disabled={!storageAvailable || !selectedType} onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) addAttachment(file);
                  event.target.value = '';
                }} />
            </label>
          </div>
          {documents.isError && <Button type="button" variant="secondary" size="sm" onClick={() => void documents.refetch()}>
            Tentar carregar os documentos novamente
          </Button>}
          {documents.data && !storageAvailable && <p className="text-sm text-slate-500">Anexos indisponíveis no momento.</p>}
          {[{ label: 'Documento Pessoal', files: personalFiles }, { label: 'Procuração', files: powersOfAttorney }].map(({ label, files }) =>
            files.length > 0 && <section key={label} className="grid gap-2" aria-label={label}>
            <p className="text-sm">{label}</p>
          {files.map((document) => (
            <div key={document.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-2 dark:border-slate-700">
              <div className="min-w-0 break-all text-sm">
                <p>{document.fileName}</p>
                {document.validUntil && <p className="text-xs text-slate-500 dark:text-slate-400">
                  Validade {formatIsoDate(document.validUntil)}
                </p>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="secondary" size="sm" disabled={!storageAvailable || actions.openingId === document.id}
                  onClick={() => actions.onOpen(document)}>Abrir</Button>
                {storageAvailable && !document.supersededAt && (
                  <label className="cursor-pointer rounded-lg border border-slate-300 px-3 py-1.5 text-xs has-[:focus-visible]:outline dark:border-slate-600">
                    Substituir
                    <input className="sr-only" type="file" accept={DOCUMENT_FILE_ACCEPT}
                      aria-label={`Substituir ${document.fileName}`} onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) queueAttachment(file, { type: document.type, documentId: document.id });
                        event.target.value = '';
                      }} />
                  </label>
                )}
                <Button type="button" variant="ghost" size="sm" disabled={pending.some(({ documentId }) => documentId === document.id)}
                  onClick={() => actions.onRemove(document)}>Remover</Button>
                {document.type === 'PROCURACAO' && !document.supersededAt && <Button type="button" variant="ghost" size="sm"
                  onClick={() => setSelectedPowerOfAttorney(document)}>Editar validade</Button>}
              </div>
            </div>
          ))}</section>)}
          {uploaded.length > 0 && <p role="status" className="break-words text-sm text-slate-600 dark:text-slate-300">
            Arquivos enviados nesta edição · {uploaded.join(', ')}
          </p>}
          {pending.map(({ id, file, type, documentId, validUntil, error }) => <div key={id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-sm">
            <div className="min-w-0 break-words">
              <p>{file.name}</p>
              <p className={error ? 'text-red-600 dark:text-red-400' : 'text-slate-500'}>
                {error ?? (documentId === undefined
                  ? `${documentTypes.find((item) => item.id === type)?.name ?? 'Documento'} · Aguarda envio`
                  : 'Substituição pendente')}
              </p>
            </div>
            {documentId === undefined && <Field label="Validade">
              <IsoDateField label={'Validade de ' + file.name} value={validUntil ?? ''}
                onChange={(validUntil) => setPending((current) => current.map((item) => item.id === id ? { ...item, validUntil } : item))} />
            </Field>}
            <Button type="button" variant="ghost" size="sm"
              onClick={() => setPending((current) => current.filter((item) => item.id !== id))}>Remover</Button>
          </div>)}
          {documentError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{documentError}</p>}
        </fieldset>
      </div>
      <div className="grid shrink-0 gap-2 border-t border-slate-200 px-[var(--dialog-px)] py-3 dark:border-slate-700">
        {(saveError || attachmentError || access.error || removePerson.error) && <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {saveError?.message ?? attachmentError ?? access.error?.message ?? removePerson.error?.message}
        </p>}
        <div className="flex flex-wrap justify-end gap-2">
          {personId !== undefined && <Button type="button" variant="ghost" className="mr-auto" disabled={busy}
            onClick={() => void deleteSheet()}>Excluir ficha</Button>}
          {canManageTeam && userId !== undefined && hasAccess !== undefined && <Button type="button" variant="secondary" disabled={busy}
            onClick={() => access.mutate({ userId, hasAccess: !hasAccess }, { onSuccess: (change) => onWarning(change.warning) })}>
            {hasAccess ? 'Suspender login' : 'Reativar login'}
          </Button>}
          {saveError instanceof TendersApiError && saveError.code === 'PASSWORD_REAUTH_REQUIRED' &&
            <Button type="button" variant="secondary" onClick={() => logout()}>Entrar novamente</Button>}
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={busy}>{saving ? 'Salvando…' : 'Salvar'}</Button>
        </div>
      </div>
    </form>
  </Dialog>
  <DocumentFormDialog target={selectedPowerOfAttorney ? { mode: 'edit', document: selectedPowerOfAttorney } : null}
    types={documentTypes} people={[]} storageAvailable={storageAvailable} onClose={() => setSelectedPowerOfAttorney(null)} />
  </>;
}
