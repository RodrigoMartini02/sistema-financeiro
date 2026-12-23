import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { ExternalLink, Paperclip, Plus, ScanText, Square, Trash2 } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, Select } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { useCreateVaultDocument, useUpdateVaultDocument } from '../hooks/useVault';
import { newDocumentTypeInput, useCreateDocumentType } from '../hooks/useDocumentTypes';
import type { DocumentOwner, DocumentPage, DocumentTypeInfo, VaultDocument, VaultPerson } from '../types';
import { DOCUMENT_PAGE_NAMES, DEFAULT_DOCUMENT_REVIEW_DAYS, isAccountingDocument } from '../../../api/src/domains';
import { readingKind } from '../utils/companyIntake';
import type { CertificateDates } from '../utils/certificateDates';
import { readAttachmentDates } from '../utils/readAttachmentDates';
import { fetchVaultDocumentFile } from '../services/vaultService';
import { formatIsoDate } from '../utils/dates';
import { AttachmentPreviewDialog, FilePreviewButton } from './AttachmentPreviewDialog';
import { DocumentDateField } from './DocumentDateField';
import { DocumentIconButton } from './DocumentIconButton';
import {
  DOCUMENT_FILE_ACCEPT,
  EMPTY_DOCUMENT_FORM,
  MAX_DOCUMENT_DESCRIPTION_LENGTH,
  applyDocumentDateReading,
  buildDocumentChanges,
  buildNewDocument,
  documentFormFrom,
  documentReviewOn,
  fileSizeText,
  attachableTypes,
  findDocumentTypeInfo,
  readFileAsDataUrl,
  suggestedReviewOn,
  typesOfOwner,
  validateDocumentFile,
  validateDocumentForm,
  type DocumentFormErrors,
  type DocumentFormValues,
} from '../utils/vault';

export interface DocumentDraft {
  id: string;
  values: DocumentFormValues;
  file: File;
  error?: string;
}

export type DocumentFormTarget =
  | { mode: 'create'; originNoticeId?: number; owner: DocumentOwner; byType?: boolean; personId?: number; type?: string; declaration?: boolean; accountingYear?: number; draft?: DocumentDraft }
  | { mode: 'edit'; document: VaultDocument };

interface DocumentFormDialogProps {
  onSaved?:(document:VaultDocument)=>void;
  target: DocumentFormTarget | null;
  /** O catálogo da conta (com os arquivados, que ainda nomeiam documentos antigos). */
  types: readonly DocumentTypeInfo[] | undefined;
  /** Os tipos que esta tela oferece na escolha; sem filtro, todos os que aceitam arquivo. */
  options?: (type: DocumentTypeInfo) => boolean;
  /** Permite criar um tipo na hora (nome, página e titular); as outras opções ficam em Configurações. */
  allowCreateType?: boolean;
  /** Pessoas da conta disponíveis para associar ao documento. */
  people: readonly VaultPerson[];
  /** Sem R2 configurado, enviar arquivo fica indisponível. */
  storageAvailable: boolean;
  companyCnpj?: string | null;
  accountingYears?: readonly number[];
  readOnly?: boolean;
  removing?: boolean;
  fileActions?: ReactNode;
  children?: ReactNode;
  onSaveDraft?: (draft: DocumentDraft) => void;
  onClose: () => void;
}

export function DocumentFormDialog({ target, ...props }: DocumentFormDialogProps) {
  if (!target) return null;
  const editing = target.mode === 'edit';
  const type = findDocumentTypeInfo(props.types, editing ? target.document.type : target.type ?? '');
  const title = type ? (props.readOnly ? '' : editing || target.draft ? 'Editar ' : 'Anexar ') + type.name
    : editing ? 'Editar documento' : target.declaration ? 'Adicionar declaração' : 'Adicionar documento';
  return (
    <Dialog portal open centered title={title} onClose={props.onClose} size="card">
      <DocumentForm key={editing ? target.document.id : target.draft?.id ?? target.type ?? 'new'} target={target} {...props} />
    </Dialog>
  );
}

function initialValues(target: DocumentFormTarget): DocumentFormValues {
  if (target.mode === 'edit') return documentFormFrom(target.document);
  if (target.draft) return target.draft.values;
  return {
    ...EMPTY_DOCUMENT_FORM, type: target.type ?? '', personId: target.personId === undefined ? '' : String(target.personId),
    accountingYear: target.accountingYear,
  };
}

interface DocumentFormProps extends Omit<DocumentFormDialogProps, 'target'> {
  target: DocumentFormTarget;
}

type DocumentDates = Pick<DocumentFormValues, 'issuedOn' | 'validUntil' | 'reviewOn' | 'confirmNoValidity'>;
type ManualDates = Record<'issuedOn' | 'validUntil', boolean>;

function DocumentForm({
  target, types, options, allowCreateType, people, storageAvailable, companyCnpj, accountingYears, readOnly, removing, fileActions,
  children, onSaveDraft, onClose, onSaved,
}: DocumentFormProps) {
  const create = useCreateVaultDocument();
  const update = useUpdateVaultDocument();
  const mode = target.mode;
  const fileInput = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState<DocumentFormValues>(() => initialValues(target));
  const latestValues = useRef(values);
  const draft = target.mode === 'create' ? target.draft : undefined;
  const [file, setFile] = useState<File | null>(() => draft?.file ?? null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [errors, setErrors] = useState<DocumentFormErrors>({});
  const [reading, setReading] = useState(false);
  const [certificateDates, setCertificateDates] = useState<CertificateDates | null>(null);
  const [scanning, setScanning] = useState(false);
  const scan = useRef<AbortController | null>(null);
  const lastRead = useRef<{ source: File | string; type: string } | null>(null);
  const manualDates = useRef<ManualDates>({ issuedOn: Boolean(draft?.values.issuedOn), validUntil: Boolean(draft?.values.validUntil) });
  const datesBeforeFileChange = useRef<{ values: DocumentDates; manual: ManualDates } | null>(null);

  const documentType = values.type;
  const type = findDocumentTypeInfo(types, documentType);
  const byType = target.mode === 'create' && target.byType;
  const owner: DocumentOwner = target.mode === 'edit' || byType ? type?.owner ?? 'EMPRESA' : target.owner;
  const saving = reading || create.isPending || update.isPending;
  const busy = saving || removing;
  const submitError = (create.error ?? update.error)?.message ?? null;
  const fixedPerson = target.mode === 'create' && target.personId !== undefined;
  const fixedType = target.mode === 'edit' || Boolean(target.type);
  const storedId = target.mode === 'edit' ? target.document.id : undefined;
  const source = file ?? (target.mode === 'edit' ? `${target.document.id}:${target.document.updatedAt}` : null);
  const pickedFile = file !== draft?.file ? file : null;
  const canReadFile = !readOnly && Boolean(type) &&
    (file !== null || (storedId !== undefined && storageAvailable));

  useLayoutEffect(() => { latestValues.current = values; }, [values]);

  const readDates = useCallback(async () => {
    if (!canReadFile || !source) return;
    scan.current?.abort();
    const controller = new AbortController();
    const timeout = AbortSignal.timeout(45_000);
    const signal = AbortSignal.any([controller.signal, timeout]);
    scan.current = controller;
    setScanning(true);
    setCertificateDates(null);
    try {
      let selected = file;
      if (!selected) {
        if (storedId === undefined) return;
        const { blob, filename } = await fetchVaultDocumentFile(storedId, signal);
        selected = new File([blob], filename, { type: blob.type });
      }
      const dates = await readAttachmentDates(selected, readingKind(type), companyCnpj, signal);
      if (controller.signal.aborted) return;
      const result = applyDocumentDateReading(latestValues.current, dates, manualDates.current);
      lastRead.current = { source, type: documentType };
      setCertificateDates(dates);
      setValues(result.values);
      if (result.values.validUntil || documentReviewOn(result.values)) {
        setErrors((current) => current.validUntil || current.reviewOn
          ? { ...current, validUntil: undefined, reviewOn: undefined } : current);
      }
      return result;
    } catch {
      if (controller.signal.aborted) return;
      lastRead.current = { source, type: documentType };
      setCertificateDates({ warning: timeout.aborted
        ? 'A leitura demorou demais. Tente novamente ou confira as datas no documento.'
        : 'Não foi possível ler o arquivo. Confira as datas no documento.' });
      return { values: latestValues.current, needsReview: true };
    } finally {
      if (scan.current === controller) {
        scan.current = null;
        setScanning(false);
      }
    }
  }, [canReadFile, companyCnpj, documentType, file, source, storedId, type]);

  useEffect(() => {
    if (file && file !== draft?.file) void readDates();
    return () => { scan.current?.abort(); };
  }, [draft?.file, file, readDates]);

  function stopReadingDates() {
    scan.current?.abort();
    scan.current = null;
    setScanning(false);
  }

  function cancelReadingDates() {
    stopReadingDates();
    if (source) lastRead.current = { source, type: documentType };
    setCertificateDates({ warning: 'Leitura cancelada. Confira as datas no documento ou tente ler novamente.' });
  }

  const setField = <K extends keyof DocumentFormValues>(field: K, value: DocumentFormValues[K]) => {
    if (field === 'type') {
      stopReadingDates();
      setCertificateDates(null);
      lastRead.current = null;
      manualDates.current = { issuedOn: false, validUntil: false };
      if (datesBeforeFileChange.current) {
        datesBeforeFileChange.current = { values: { issuedOn: '', validUntil: '' }, manual: { ...manualDates.current } };
      }
      setValues((current) => ({ ...current, [field]: value, issuedOn: '', validUntil: '', reviewOn: undefined, confirmNoValidity: undefined }));
      return;
    }
    if (field === 'issuedOn') manualDates.current.issuedOn = true;
    if (field === 'validUntil') manualDates.current.validUntil = true;
    setValues((current) => {
      const next = { ...current, [field]: value };
      if (field === 'validUntil' && next.validUntil) {
        return { ...next, reviewOn: undefined, confirmNoValidity: undefined };
      }
      if (field === 'issuedOn' && current.reviewOn && current.reviewOn === suggestedReviewOn(current.issuedOn)) {
        return { ...next, reviewOn: undefined, confirmNoValidity: true };
      }
      if ((field === 'issuedOn' || field === 'validUntil') && certificateDates?.validityNotInformed && !next.validUntil) {
        return applyDocumentDateReading(next, certificateDates, manualDates.current).values;
      }
      return next;
    });
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!picked) return;
    const error = validateDocumentFile(picked);
    setErrors((current) => ({ ...current, file: error ?? undefined }));
    if (error) return;
    stopReadingDates();
    setCertificateDates(null);
    lastRead.current = null;
    if (!datesBeforeFileChange.current) {
      const { issuedOn, validUntil, reviewOn, confirmNoValidity } = values;
      datesBeforeFileChange.current = { values: { issuedOn, validUntil, reviewOn, confirmNoValidity }, manual: { ...manualDates.current } };
    }
    if (file || mode === 'edit') {
      const previous = datesBeforeFileChange.current.values;
      const manual = manualDates.current;
      setValues((current) => ({
        ...current,
        issuedOn: file && !manual.issuedOn ? previous.issuedOn : current.issuedOn,
        validUntil: file && !manual.validUntil ? previous.validUntil : current.validUntil,
        reviewOn: undefined,
        confirmNoValidity: undefined,
      }));
    }
    setFile(picked);
  };

  function discardPickedFile() {
    stopReadingDates();
    setCertificateDates(null);
    lastRead.current = null;
    setFile(draft?.file ?? null);
    setErrors((current) => ({ ...current, file: undefined }));
    const previous = datesBeforeFileChange.current;
    if (previous) {
      setValues((current) => ({ ...current, ...previous.values }));
      manualDates.current = previous.manual;
    }
    datesBeforeFileChange.current = null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy || scanning || scan.current || readOnly || (!storageAvailable && (mode === 'create' || file))) return;
    let current = values;
    if (canReadFile && (lastRead.current?.source !== source || lastRead.current?.type !== documentType)) {
      const result = await readDates();
      if (!result || result.needsReview) return;
      current = result.values;
    }
    const formValues = current;
    const found = validateDocumentForm(formValues, file, types, onSaveDraft ? 'draft' : mode);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (onSaveDraft && file) {
      onSaveDraft({ id: draft?.id ?? crypto.randomUUID(), values: formValues, file });
      onClose();
      return;
    }

    let upload: { name: string; data: string } | null = null;
    if (file) {
      setReading(true);
      try {
        upload = { name: file.name, data: await readFileAsDataUrl(file) };
      } catch (error) {
        setErrors({ file: error instanceof Error ? error.message : 'Não foi possível ler o arquivo' });
        return;
      } finally {
        setReading(false);
      }
    }
    if (target.mode === 'edit') {
      const changes = buildDocumentChanges(formValues, upload);
      update.mutate({ id: target.document.id, changes }, { onSuccess: document=>{onSaved?.(document);onClose()} });
      return;
    }
    if (upload) create.mutate({...buildNewDocument(formValues, upload, types),originNoticeId:target.mode==="create"?target.originNoticeId:undefined}, { onSuccess: document=>{onSaved?.(document);onClose()} });
  };

  const typeOptions = (byType ? attachableTypes(types) : typesOfOwner(types, owner))
    .filter((entry) => entry.id === values.type || !options || options(entry))
    .sort((left, right) => left.name.localeCompare(right.name, 'pt-BR'));
  const optionsByCategory = new Map<string, DocumentTypeInfo[]>();
  for (const entry of typeOptions) {
    const category = DOCUMENT_PAGE_NAMES[entry.page] + (entry.owner === 'PESSOA' ? ' · pessoa' : '');
    const group = optionsByCategory.get(category) ?? [];
    group.push(entry);
    optionsByCategory.set(category, group);
  }
  const personalWithoutPeople = owner === 'PESSOA' && people.length === 0 && !fixedPerson && !onSaveDraft;
  const fileBlocked = !storageAvailable && (mode === 'create' || file !== null);
  const reviewOn = documentReviewOn(values);
  let readingWarning = certificateDates?.warning;
  if (certificateDates?.validityNotInformed) {
    if (values.validUntil && !manualDates.current.validUntil) {
      readingWarning = 'A leitura não encontrou vencimento no arquivo. Confira a data preenchida.';
    } else if (reviewOn || (values.issuedOn && values.validUntil)) {
      readingWarning = undefined;
    }
  }
  const dateSuggestions = [
    { field: 'issuedOn', label: 'emissão', evidence: certificateDates?.issuedOn },
    { field: 'validUntil', label: 'vencimento', evidence: certificateDates?.validUntil },
  ] as const;

  return <>
    <form className="tenders-controls tenders-document-editor grid gap-3.5" onSubmit={(event) => void handleSubmit(event)} noValidate>
      {!storageAvailable && (
        <InfoBanner variant="warn">O envio de arquivos está indisponível agora. Tente de novo mais tarde.</InfoBanner>
      )}

      <fieldset disabled={readOnly} className="grid min-w-0 gap-3.5">
        {!fixedType && <Field label="Tipo de documento" required error={errors.type}>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Select aria-label="Tipo de documento" className="min-w-0 flex-1" value={values.type}
              onChange={(event) => setField('type', event.target.value)} data-dialog-autofocus>
              <option value="">Escolha o tipo</option>
              {[...optionsByCategory].map(([category, entries]) => (
                <optgroup key={category} label={category}>
                  {entries.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </optgroup>
              ))}
            </Select>
            {allowCreateType && !readOnly && <QuickTypeCreate owner={byType ? undefined : owner}
              onCreated={(created) => setField('type', created.id)} />}
          </div>
        </Field>}

        {owner === 'PESSOA' && fixedPerson && <p className="text-sm font-medium">
          {people.find(person => String(person.id) === values.personId)?.name}
        </p>}
        {owner === 'PESSOA' && mode === 'create' && !fixedPerson && !onSaveDraft && (
          <Field
            label="Pessoa"
            required
            error={errors.personId}
            hint={personalWithoutPeople ? 'Cadastre a ficha em Dependentes para guardar o documento.' : undefined}
          >
            <Select
              aria-label="Pessoa"
              value={values.personId}
              onChange={(event) => setField('personId', event.target.value)}
              disabled={personalWithoutPeople}
            >
              <option value="">Escolha a pessoa</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {type && (
          <>
            {isAccountingDocument(type) && <Field label="Exercício contábil" required={mode === 'create'} error={errors.accountingYear}>
              <Select aria-label="Exercício contábil" value={values.accountingYear ?? ''} onChange={(event) =>
                setField('accountingYear', event.target.value === '' ? null : Number(event.target.value))}>
                <option value="">Selecione o ano</option>
                {accountingYears?.map((year) => <option key={year} value={year}>{year}</option>)}
              </Select>
            </Field>}
            <Field label="Descrição" error={errors.description}
              hint={type.linksContract ? 'Contratante e objeto do atestado.' : 'Opcional. Ex.: matriz, filial, órgão emissor.'}>
              <Input
                aria-label="Descrição"
                value={values.description}
                onChange={(event) => setField('description', event.target.value)}
                maxLength={MAX_DOCUMENT_DESCRIPTION_LENGTH}
              />
            </Field>

            <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
              <Field label="Emitido em" required={values.confirmNoValidity} error={errors.issuedOn}>
                <DocumentDateField label="Emitido em" value={values.issuedOn} onChange={(iso) => setField('issuedOn', iso)} />
              </Field>
              <Field
                label="Válido até"
                required={type.validityRequired && !reviewOn && !values.confirmNoValidity}
                error={reviewOn ? undefined : errors.validUntil}
                hint="Use a data que consta no documento."
              >
                <DocumentDateField
                  label="Válido até"
                  value={values.validUntil}
                  onChange={(iso) => setField('validUntil', iso)}
                />
              </Field>
            </div>

            {reviewOn && <p className="text-sm">Revisar em {formatIsoDate(reviewOn)}</p>}
            {values.confirmNoValidity && !reviewOn && <p className="text-sm text-slate-600 dark:text-slate-300">
              Informe a emissão para calcular a revisão em {DEFAULT_DOCUMENT_REVIEW_DAYS} dias.
            </p>}
            {errors.reviewOn && <p role="alert" className="text-sm text-red-600 dark:text-red-300">{errors.reviewOn}</p>}
            {scanning && <p role="status" className="text-sm">Lendo as datas do documento…</p>}
            {readingWarning && <InfoBanner variant="warn">{readingWarning}</InfoBanner>}
            {dateSuggestions.map(({ field, label, evidence }) => evidence &&
              <div key={field} className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 text-xs text-slate-500">Página {evidence.page} · {evidence.excerpt}</p>
                {evidence.date !== values[field] && <Button type="button" variant="secondary" size="sm"
                  disabled={busy || scanning} onClick={() => setField(field, evidence.date)}>
                  Usar {label} de {formatIsoDate(evidence.date)}
                </Button>}
              </div>)}
            {certificateDates?.noExplicitValidity && <p className="text-xs text-slate-500">
              Página {certificateDates.noExplicitValidity.page} · {certificateDates.noExplicitValidity.excerpt}
            </p>}
            {certificateDates?.conflicts?.map(({ page, excerpt }, index) =>
              <p key={index} className="text-xs text-slate-500">Página {page} · {excerpt}</p>)}

            {type.issuerUrl && (
              <a
                href={type.issuerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-fit items-center gap-1.5 rounded text-xs font-semibold text-brand-700 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600 dark:text-brand-300"
              >
                <ExternalLink size={13} aria-hidden="true" />
                Emitir este documento no site do órgão
              </a>
            )}
          </>
        )}
      </fieldset>

      <Field
        label={mode === 'edit' ? 'Arquivo' : 'Arquivo do documento'}
        required={mode === 'create'}
        error={errors.file}
        hint={!readOnly ? 'PDF, JPG ou PNG, até 10 MB.' : undefined}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 break-words text-xs text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300">
            {file ? `${file.name} (${fileSizeText(file.size)})` : target.mode === 'edit'
              ? `${target.document.fileName} (${fileSizeText(target.document.fileSize)})` : 'Nenhum arquivo escolhido'}
          </span>
          <fieldset disabled={busy} className="ml-auto flex min-w-0 flex-wrap items-center gap-1">
            <input
              ref={fileInput}
              type="file"
              accept={DOCUMENT_FILE_ACCEPT}
              onChange={handleFile}
              aria-label="Arquivo do documento"
              className="sr-only"
              tabIndex={-1}
            />
            {!readOnly && <DocumentIconButton label={file || mode === 'edit' ? 'Trocar arquivo' : 'Escolher arquivo'} tone="edit"
              disabled={!storageAvailable}
              onClick={() => fileInput.current?.click()} icon={Paperclip} />}
            {canReadFile && (
              <DocumentIconButton label={scanning ? 'Cancelar leitura' : 'Ler datas'} tone="edit"
                icon={scanning ? Square : ScanText} onClick={scanning ? cancelReadingDates : () => void readDates()} />
            )}
            {pickedFile ? <>
              <FilePreviewButton filename={pickedFile.name} compact onClick={() => setPreviewOpen(true)} />
              <DocumentIconButton label="Remover arquivo escolhido" tone="delete" icon={Trash2} onClick={discardPickedFile} />
            </> : fileActions}
          </fieldset>
        </div>
      </Field>

      {children}
      {removing && <p role="status" className="text-sm">Excluindo arquivo…</p>}
      {submitError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {submitError}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          {readOnly ? 'Fechar' : 'Cancelar'}
        </Button>
        {!readOnly && <Button type="submit" disabled={busy || scanning || fileBlocked || (mode === 'create' && personalWithoutPeople)}>
          {scanning ? 'Lendo datas…' : saving ? (reading ? 'Lendo o arquivo…' : 'Salvando…') : 'Salvar'}
        </Button>}
      </div>
    </form>
    {pickedFile && previewOpen && <AttachmentPreviewDialog file={pickedFile} title={pickedFile.name} onClose={() => setPreviewOpen(false)} />}
  </>;
}

const quickPages: DocumentPage[] = ['habilitacao', 'proposta', 'declaracoes'];

/** Cria um tipo na hora, só com nome, página e titular; validade e as outras opções se ajustam em Configurações. */
function QuickTypeCreate({ owner, onCreated }: { owner?: DocumentOwner; onCreated: (type: DocumentTypeInfo) => void }) {
  const create = useCreateDocumentType();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [page, setPage] = useState<DocumentPage>('habilitacao');
  const [holder, setHolder] = useState<DocumentOwner>(owner ?? 'EMPRESA');
  const personal = (owner ?? holder) === 'PESSOA';
  if (!open) return <Button type="button" variant="secondary" size="sm" icon={<Plus size={14} aria-hidden="true" />}
    onClick={() => { create.reset(); setOpen(true); }}>Criar tipo</Button>;
  function save() {
    if (!name.trim() || create.isPending) return;
    create.mutate(newDocumentTypeInput(name, personal ? 'habilitacao' : page, owner ?? holder), {
      onSuccess: (created) => { setOpen(false); setName(''); onCreated(created); },
    });
  }
  return <div className="grid w-full gap-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700" role="group" aria-label="Criar tipo de documento">
    <Field label="Nome do tipo" required error={create.error?.message}>
      <Input aria-label="Nome do tipo" value={name} maxLength={120} autoFocus onChange={(event) => setName(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); save(); } }} />
    </Field>
    <div className="grid gap-2 sm:grid-cols-2">
      <Field label="Página">
        <Select aria-label="Página do tipo" value={personal ? 'habilitacao' : page} disabled={personal}
          onChange={(event) => setPage(event.target.value as DocumentPage)}>
          {quickPages.map((item) => <option key={item} value={item}>{DOCUMENT_PAGE_NAMES[item]}</option>)}
        </Select>
      </Field>
      {!owner && <Field label="Titular">
        <Select aria-label="Titular do tipo" value={holder} onChange={(event) => setHolder(event.target.value as DocumentOwner)}>
          <option value="EMPRESA">Empresa</option>
          <option value="PESSOA">Pessoa</option>
        </Select>
      </Field>}
    </div>
    <p className="text-xs text-slate-500 dark:text-slate-400">Validade, substituição e link do emissor se ajustam em Configurações → Tipos de documento.</p>
    <div className="flex justify-end gap-2">
      <Button type="button" variant="ghost" size="sm" disabled={create.isPending} onClick={() => setOpen(false)}>Cancelar</Button>
      <Button type="button" size="sm" disabled={!name.trim() || create.isPending} onClick={save}>
        {create.isPending ? 'Criando…' : 'Criar e usar'}
      </Button>
    </div>
  </div>;
}
