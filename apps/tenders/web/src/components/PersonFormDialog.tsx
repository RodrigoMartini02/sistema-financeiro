import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Paperclip, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@ui/components/button';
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
import { formatIsoDate, isValidIsoDate } from '../utils/dates';
import { readAttachmentDates } from '../utils/readAttachmentDates';
import { rememberLoggedUserName } from '../utils/loggedUser';
import { MIN_PASSWORD_LENGTH } from '../utils/teamMembers';
import {
  DOCUMENT_FILE_ACCEPT, MAX_PERSON_EMAIL_LENGTH, MAX_PERSON_NAME_LENGTH, MAX_PERSON_PHONE_LENGTH,
  buildNewPerson, documentsOfPerson, personFormFrom, readFileAsDataUrl, validateDocumentFile, validatePersonForm,
  type PersonFormErrors, type PersonFormValues,
} from '../utils/vault';
import { PhotoControl } from './settings/PhotoControl';
import { DocumentFormDialog } from './DocumentFormDialog';
import { DocumentDateField } from './DocumentDateField';
import { FilePreviewButton } from './AttachmentPreviewDialog';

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
  id: string; file: File; type: string; documentId?: number; issuedOn?: string; validUntil?: string;
  reading: boolean; dateWarning?: string; error?: string;
};

const personalAttachments = [
  { type: 'DOCUMENTO_IDENTIDADE', label: 'Documento pessoal' },
  { type: 'PROCURACAO', label: 'Procuração' },
] as const;

const sectionClass = 'grid min-w-0 gap-3 border-t border-slate-200 pt-3 dark:border-slate-700';
const legendClass = 'pr-2 text-sm font-medium text-slate-800 dark:text-slate-100';

function PersonalFileButton({ label, name, disabled, onFile }: {
  label: string; name: string; disabled?: boolean; onFile: (file: File) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <input ref={input} hidden type="file" accept={DOCUMENT_FILE_ACCEPT} aria-label={name}
      onChange={({ currentTarget }) => {
        const file = currentTarget.files?.[0];
        currentTarget.value = '';
        if (file) onFile(file);
      }} />
    <Button type="button" size="sm" variant="secondary" aria-label={name} disabled={disabled}
      icon={<Paperclip size={16} aria-hidden="true" />} onClick={() => input.current?.click()}>{label}</Button>
  </>;
}

export function PersonFormDialog({ target, accountId, canManageTeam, roles, documentTypes, onClose, onWarning }: PersonFormDialogProps) {
  const client = useQueryClient();
  const confirm = useConfirm();
  const documents = useVaultDocuments();
  const removePerson = useDeleteVaultPerson();
  const access = useTeamAccess();
  const photo = useTeamMemberPhoto();
  const running = useRef(false);
  const scans = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const active = scans.current;
    return () => { active.forEach((scan) => scan.abort()); active.clear(); };
  }, []);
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
  const [selectedDocument, setSelectedDocument] = useState<VaultDocument | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAttachment[]>([]);
  const [emptyPowerValidity, setEmptyPowerValidity] = useState('');
  const [savedValidities, setSavedValidities] = useState<Record<number, string>>({});
  const [uploaded, setUploaded] = useState<string[]>([]);
  const storageAvailable = documents.data?.storageAvailable === true;
  const { actions, error: documentError, preview } = useVaultDocumentActions({ types: documentTypes, storageAvailable });
  const initialPasswordRequired = canManageTeam && userId === undefined && personId === undefined;
  const loginRequired = initialPasswordRequired || (canManageTeam && userId !== undefined);
  const busy = saving || access.isPending || removePerson.isPending || photo.isPending;
  const scanningAttachment = pending.some(({ reading }) => reading);
  const setField = <K extends keyof PersonFormValues>(field: K, value: PersonFormValues[K]) =>
    setValues((current) => ({ ...current, [field]: value }));

  function updatePending(id: string, changes: Partial<PendingAttachment>) {
    setPending((current) => current.map((item) => item.id === id ? { ...item, ...changes } : item));
  }

  function cancelScan(id: string) {
    scans.current.get(id)?.abort();
    scans.current.delete(id);
    updatePending(id, { reading: false });
  }

  function queueAttachment(file: File, type: string, documentId?: number) {
    const issue = validateDocumentFile(file);
    setAttachmentError(issue);
    if (issue) return;
    const id = crypto.randomUUID();
    const previous = documentId === undefined ? undefined : pending.find((item) => item.documentId === documentId);
    if (previous) cancelScan(previous.id);
    const controller = new AbortController();
    scans.current.set(id, controller);
    const validUntil = type === 'PROCURACAO' && documentId === undefined ? emptyPowerValidity || undefined : undefined;
    if (validUntil) setEmptyPowerValidity('');
    setPending((current) => [
      ...current.filter((item) => item.id !== previous?.id),
      { id, file, type, documentId, validUntil, reading: true },
    ]);
    void readAttachmentDates(file, type, null, controller.signal).then((dates) => {
      if (controller.signal.aborted) return;
      setPending((current) => current.map((item) => item.id === id ? {
        ...item, reading: false, dateWarning: dates.warning,
        issuedOn: item.issuedOn ?? dates.issuedOn?.date,
        validUntil: item.validUntil ?? dates.validUntil?.date,
      } : item));
    }).catch(() => {
      if (!controller.signal.aborted) updatePending(id, { reading: false, dateWarning: 'Confira as datas no arquivo.' });
    }).finally(() => scans.current.delete(id));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current || busy || scanningAttachment) return;
    const form = event.currentTarget;
    const password = String(new FormData(form).get('password') ?? '');
    const found: typeof errors = validatePersonForm(values);
    if ((loginRequired || password) && !values.email.trim()) found.email = 'Informe o e-mail de login.';
    if (initialPasswordRequired && !password) found.password = 'Informe a senha inicial.';
    else if (password && password.length < MIN_PASSWORD_LENGTH) found.password = `Use pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`;
    setErrors(found);
    if (Object.keys(found).length) return;
    const replacing = new Set(pending.map(({ documentId }) => documentId));
    const dateUpdates = savedDocuments.filter(({ id, supersededAt }) => !supersededAt && !replacing.has(id) && savedValidities[id] !== undefined);
    if (pending.some(({ issuedOn, validUntil }) => !validDates(issuedOn, validUntil))
      || dateUpdates.some(({ id, issuedOn }) => !validDates(issuedOn, savedValidities[id]))) {
      setAttachmentError('Confira as datas dos anexos. A emissão deve ser igual ou anterior à validade.');
      return;
    }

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
      for (const document of dateUpdates) {
        try {
          await updateVaultDocument(document.id, { validUntil: savedValidities[document.id] || null });
          setSavedValidities(({ [document.id]: _saved, ...current }) => current);
        } catch {
          attachmentFailed = true;
        }
      }
      for (const attachment of pending) {
        try {
          const file = { name: attachment.file.name, data: await readFileAsDataUrl(attachment.file) };
          if (attachment.documentId !== undefined) await updateVaultDocument(attachment.documentId, {
            file, issuedOn: attachment.issuedOn || null, validUntil: attachment.validUntil || null,
          });
          else await createVaultDocument({
            type: attachment.type, issuedOn: attachment.issuedOn || undefined, validUntil: attachment.validUntil || undefined,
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
      if (attachmentFailed) setAttachmentError('A ficha foi salva. Clique em Salvar para tentar novamente as alterações de documentos pendentes.');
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
          {documents.isError && <Button type="button" variant="secondary" size="sm" onClick={() => void documents.refetch()}>
            Tentar carregar os documentos novamente
          </Button>}
          {documents.data && !storageAvailable && <p className="text-sm text-slate-500">Anexos indisponíveis no momento.</p>}
          {personalAttachments.map(({ type, label }) => {
            const inGroup = (documentType: string) => type === 'PROCURACAO' ? documentType === type : documentType !== 'PROCURACAO';
            const files = savedDocuments.filter((document) => inGroup(document.type));
            const queued = pending.filter((item) => inGroup(item.type));
            return <section key={type} aria-label={label} className="grid gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
              <div className="flex flex-wrap items-end gap-3">
                <p className="mr-auto self-center text-sm">{label}</p>
                {type === 'PROCURACAO' && !queued.length && !files.some((item) => !item.supersededAt) && (
                  <Field label="Válido até"><DocumentDateField label="Validade da nova procuração"
                    value={emptyPowerValidity} onChange={setEmptyPowerValidity} /></Field>
                )}
                <PersonalFileButton label="Anexar" name={`Anexar ${label}`}
                  disabled={!storageAvailable || !documentTypes.some((entry) => entry.id === type)}
                  onFile={(file) => queueAttachment(file, type)} />
              </div>
              {files.map((document) => {
                const replacing = queued.some(({ documentId }) => documentId === document.id);
                return <div key={document.id} className="grid gap-2 border-t border-slate-100 pt-2 dark:border-slate-700">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 break-words text-sm">
                      <p>{document.fileName}</p>
                      {document.supersededAt && <p className="text-xs text-slate-500">Via anterior</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <FilePreviewButton filename={document.fileName} disabled={!storageAvailable} onClick={() => actions.onOpen(document)} />
                      {!document.supersededAt && !replacing && <>
                        <PersonalFileButton label="Substituir" name={`Substituir ${document.fileName}`} disabled={!storageAvailable}
                          onFile={(file) => queueAttachment(file, document.type, document.id)} />
                        <Button type="button" variant="secondary" size="icon" aria-label={`Editar datas de ${document.fileName}`} title="Editar datas"
                          icon={<Pencil size={15} aria-hidden="true" />} onClick={() => setSelectedDocument(document)} />
                      </>}
                      <Button type="button" variant="ghost" size="icon" disabled={replacing} aria-label={`Remover ${document.fileName}`} title="Remover"
                        className="tenders-destructive"
                        icon={<Trash2 size={15} aria-hidden="true" />} onClick={() => actions.onRemove(document)} />
                    </div>
                  </div>
                  {type === 'PROCURACAO' && !document.supersededAt && !replacing
                    ? <div className="w-full sm:max-w-52"><Field label="Válido até">
                      <DocumentDateField label={`Validade de ${document.fileName}`} value={savedValidities[document.id] ?? document.validUntil ?? ''}
                        onChange={(date) => setSavedValidities((current) => ({ ...current, [document.id]: date }))} />
                    </Field></div>
                    : document.validUntil && <p className="text-xs text-slate-500">Válido até {formatIsoDate(document.validUntil)}</p>}
                </div>;
              })}
              {queued.map(({ id, file, documentId, issuedOn, validUntil, reading, dateWarning, error }) => (
                <div key={id} className="grid min-w-0 gap-2 border-t border-slate-100 pt-2 text-sm dark:border-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 break-words">
                      <p>{file.name}</p>
                      <p className={error ? 'text-red-600 dark:text-red-400' : 'text-slate-500'}>
                        {error ?? (documentId === undefined ? 'Aguarda envio' : 'Substituição pendente')}
                      </p>
                    </div>
                    <Button type="button" variant="ghost" size="sm" onClick={() => {
                      cancelScan(id);
                      setPending((current) => current.filter((item) => item.id !== id));
                    }} icon={<Trash2 size={15} aria-hidden="true" />}>Remover</Button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Field label="Emitido em"><DocumentDateField label={`Emissão de ${file.name}`} value={issuedOn ?? ''}
                      onChange={(date) => updatePending(id, { issuedOn: date })} /></Field>
                    <Field label="Válido até"><DocumentDateField label={`Validade de ${file.name}`} value={validUntil ?? ''}
                      onChange={(date) => updatePending(id, { validUntil: date })} /></Field>
                  </div>
                  {reading && <div className="flex items-center gap-2">
                    <p role="status" className="text-xs text-slate-500">Lendo as datas…</p>
                    <Button type="button" variant="ghost" size="sm" onClick={() => cancelScan(id)}>Cancelar leitura</Button>
                  </div>}
                  {dateWarning && <p className="text-xs text-slate-600 dark:text-slate-400">{dateWarning}</p>}
                </div>
              ))}
            </section>;
          })}
          {uploaded.length > 0 && <p role="status" className="break-words text-sm text-slate-600 dark:text-slate-300">
            Arquivos enviados nesta edição · {uploaded.join(', ')}
          </p>}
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
          <Button type="submit" disabled={busy || scanningAttachment}>{saving ? 'Salvando…' : 'Salvar'}</Button>
        </div>
      </div>
    </form>
  </Dialog>
  <DocumentFormDialog target={selectedDocument ? { mode: 'edit', document: selectedDocument } : null}
    types={documentTypes} people={target.person ? [target.person] : []} storageAvailable={storageAvailable} onClose={() => setSelectedDocument(null)} />
  {preview}
  </>;
}

function validDates(issuedOn?: string | null, validUntil?: string | null): boolean {
  return (!issuedOn || isValidIsoDate(issuedOn)) && (!validUntil || isValidIsoDate(validUntil))
    && (!issuedOn || !validUntil || issuedOn <= validUntil);
}
