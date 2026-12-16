import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ExternalLink, Paperclip, ScanText } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, Select } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { useCreateVaultDocument, useUpdateVaultDocument } from '../hooks/useVault';
import type { DocumentOwner, DocumentTypeInfo, VaultDocument, VaultPerson } from '../types';
import { DEFAULT_DOCUMENT_REVIEW_DAYS, isAccountingDocument, isDeclarationType, supportsDocumentReview } from '../../../api/src/domains';
import type { CertificateDates } from '../utils/certificateDates';
import { readAttachmentDates } from '../utils/readAttachmentDates';
import { fetchVaultDocumentFile } from '../services/vaultService';
import { DocumentDateField } from './DocumentDateField';
import {
  DOCUMENT_FILE_ACCEPT,
  EMPTY_DOCUMENT_FORM,
  MAX_DOCUMENT_DESCRIPTION_LENGTH,
  buildDocumentChanges,
  buildNewDocument,
  documentFormFrom,
  fileSizeText,
  findDocumentTypeInfo,
  readFileAsDataUrl,
  suggestedReviewOn,
  typesOfOwner,
  validateDocumentFile,
  validateDocumentForm,
  type DocumentFormErrors,
  type DocumentFormValues,
} from '../utils/vault';

export type DocumentFormTarget =
  | { mode: 'create'; owner: DocumentOwner; personId?: number; type?: string; declaration?: boolean; file?: File; accountingYear?: number }
  | { mode: 'edit'; document: VaultDocument };

interface DocumentFormDialogProps {
  target: DocumentFormTarget | null;
  types: readonly DocumentTypeInfo[] | undefined;
  /** Pessoas da conta disponíveis para associar ao documento. */
  people: readonly VaultPerson[];
  /** Sem R2 configurado, enviar arquivo fica indisponível. */
  storageAvailable: boolean;
  companyCnpj?: string | null;
  accountingYears?: readonly number[];
  onClose: () => void;
}

export function DocumentFormDialog({ target, types, people, storageAvailable, companyCnpj, accountingYears, onClose }: DocumentFormDialogProps) {
  const editing = target?.mode === 'edit';
  const declaration = target?.mode === 'edit'
    ? isDeclarationType(target.document.type)
    : target?.declaration;
  const attachmentType = target?.mode === 'create' && target.type && findDocumentTypeInfo(types, target.type);
  const title = attachmentType ? 'Anexar ' + attachmentType.name : declaration
    ? (editing ? 'Editar declaração' : 'Adicionar declaração')
    : !target ? '' : editing ? 'Editar documento' : target.owner === 'PESSOA' ? 'Guardar documento da pessoa' : 'Guardar documento da empresa';
  return (
    <Dialog
      portal
      open={target !== null}
      title={title}
      onClose={onClose}
      size="card"
    >
      {target && (
        <DocumentForm
          // O formulário nasce de novo a cada abertura e a cada documento: o estado dos campos não vaza de um para outro.
          key={target.mode === 'edit' ? target.document.id : `new-${target.owner}-${target.personId ?? ''}-${target.type ?? ''}-${Boolean(target.declaration)}`}
          target={target}
          types={types}
          people={people}
          storageAvailable={storageAvailable}
          companyCnpj={companyCnpj}
          accountingYears={accountingYears}
          onClose={onClose}
        />
      )}
    </Dialog>
  );
}

function initialValues(target: DocumentFormTarget): DocumentFormValues {
  if (target.mode === 'edit') return documentFormFrom(target.document);
  return {
    ...EMPTY_DOCUMENT_FORM, type: target.type ?? '', personId: target.personId === undefined ? '' : String(target.personId),
    accountingYear: target.accountingYear,
  };
}

interface DocumentFormProps extends Omit<DocumentFormDialogProps, 'target'> {
  target: DocumentFormTarget;
}

function DocumentForm({ target, types, people, storageAvailable, companyCnpj, accountingYears, onClose }: DocumentFormProps) {
  const create = useCreateVaultDocument();
  const update = useUpdateVaultDocument();
  const mode = target.mode;
  const owner: DocumentOwner = target.mode === 'edit' ? (findDocumentTypeInfo(types, target.document.type)?.owner ?? 'EMPRESA') : target.owner;
  const fileInput = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState<DocumentFormValues>(() => initialValues(target));
  const [file, setFile] = useState<File | null>(() => target.mode === 'create' ? target.file ?? null : null);
  const [errors, setErrors] = useState<DocumentFormErrors>({});
  const [reading, setReading] = useState(false);
  const [certificateDates, setCertificateDates] = useState<CertificateDates | null>(null);
  const [scanning, setScanning] = useState(false);
  const [storedRead, setStoredRead] = useState(0);
  const scan = useRef<AbortController | null>(null);
  const manualDates = useRef({ issuedOn: false, validUntil: false });

  const type = findDocumentTypeInfo(types, values.type);
  const saving = reading || scanning || create.isPending || update.isPending;
  const submitError = (create.error ?? update.error)?.message ?? null;
  const fixedPerson = target.mode === 'create' && target.personId !== undefined;
  const fixedType = target.mode === 'create' && Boolean(target.type);
  const storedId = target.mode === 'edit' ? target.document.id : undefined;

  useEffect(() => {
    if (!values.type || (file && validateDocumentFile(file)) || (!file && (!storedRead || storedId === undefined))) return;
    const controller = new AbortController();
    scan.current = controller;
    setScanning(true);
    const input = file ? Promise.resolve(file) : fetchVaultDocumentFile(storedId!, controller.signal)
      .then(({ blob, filename }) => new File([blob], filename, { type: blob.type }));
    void input.then((selected) => readAttachmentDates(selected, values.type, companyCnpj, controller.signal)).then((dates) => {
      if (controller.signal.aborted) return;
      setCertificateDates(dates);
      if (values.type === 'DECLARACAO') return;
      setValues((current) => {
        const issuedOn = manualDates.current.issuedOn ? current.issuedOn : dates.issuedOn?.date ?? current.issuedOn;
        const detectedValidity = manualDates.current.validUntil ? undefined : dates.validUntil?.date;
        return {
          ...current, issuedOn,
          validUntil: detectedValidity ?? current.validUntil,
          reviewOn: detectedValidity ? undefined : current.reviewOn === '' ? suggestedReviewOn(issuedOn) : current.reviewOn,
        };
      });
    }).catch(() => {
      if (!controller.signal.aborted) setCertificateDates({ warning: 'Não foi possível ler o arquivo. Preencha as datas manualmente.' });
    }).finally(() => {
      if (!controller.signal.aborted) setScanning(false);
    });
    return () => controller.abort();
  }, [file, values.type, companyCnpj, storedRead, storedId]);

  const setField = <K extends keyof DocumentFormValues>(field: K, value: DocumentFormValues[K]) => {
    if (field === 'type') {
      scan.current?.abort();
      setCertificateDates(null);
      setScanning(false);
      manualDates.current = { issuedOn: false, validUntil: false };
      setValues((current) => ({ ...current, [field]: value, issuedOn: '', validUntil: '', reviewOn: undefined }));
      return;
    }
    if (field === 'issuedOn') manualDates.current.issuedOn = true;
    if (field === 'validUntil') manualDates.current.validUntil = true;
    setValues((current) => {
      const next = { ...current, [field]: value };
      return field === 'issuedOn' && current.reviewOn !== undefined
        && (!current.reviewOn || current.reviewOn === suggestedReviewOn(current.issuedOn))
        ? { ...next, reviewOn: suggestedReviewOn(next.issuedOn) }
        : next;
    });
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0] ?? null;
    scan.current?.abort();
    setCertificateDates(null);
    setScanning(false);
    setStoredRead(0);
    if (picked && (file || mode === 'edit')) {
      manualDates.current = { issuedOn: false, validUntil: false };
      setValues((current) => ({ ...current, issuedOn: '', validUntil: '', reviewOn: undefined }));
    }
    setFile(picked);
    setErrors((current) => ({ ...current, file: picked ? (validateDocumentFile(picked) ?? undefined) : undefined }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    const found = validateDocumentForm(values, file, types, mode);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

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
      update.mutate({ id: target.document.id, changes: buildDocumentChanges(values, upload) }, { onSuccess: onClose });
      return;
    }
    if (upload) create.mutate(buildNewDocument(values, upload, types), { onSuccess: onClose });
  };

  const isProcurator = people.some(({ id, roles }) => String(id) === values.personId && roles.includes('PROCURADOR'));
  const typeOptions = typesOfOwner(types, owner).filter((entry) => !entry.legacy && (!entry.procuratorOnly || isProcurator))
    .sort((left, right) => left.name.localeCompare(right.name, 'pt-BR'));
  const optionsByCategory = new Map<string, DocumentTypeInfo[]>();
  for (const entry of typeOptions) {
    const category = entry.category ?? (owner === 'PESSOA' ? 'Documentos pessoais' : 'Outros documentos');
    const group = optionsByCategory.get(category) ?? [];
    group.push(entry);
    optionsByCategory.set(category, group);
  }
  const personalWithoutPeople = owner === 'PESSOA' && people.length === 0;
  const fileBlocked = !storageAvailable && (mode === 'create' || file !== null);

  return (
    <form className="grid gap-3.5" onSubmit={(event) => void handleSubmit(event)} noValidate>
      {!storageAvailable && (
        <InfoBanner variant="warn">O envio de arquivos está indisponível agora. Tente de novo mais tarde.</InfoBanner>
      )}

      {!fixedType && <Field label="Tipo de documento" required error={errors.type}>
        {mode === 'edit' ? (
          <Input aria-label="Tipo de documento" value={type?.name ?? values.type} readOnly disabled />
        ) : (
          <Select aria-label="Tipo de documento" value={values.type} onChange={(event) => setField('type', event.target.value)} data-dialog-autofocus>
            <option value="">Escolha o tipo</option>
            {[...optionsByCategory].map(([category, entries]) => (
              <optgroup key={category} label={category}>
                {entries.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </optgroup>
            ))}
          </Select>
        )}
      </Field>}

      {owner === 'PESSOA' && mode === 'create' && (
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
            disabled={fixedPerson || personalWithoutPeople}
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
          <Field
            label="Descrição"
            required={type.descriptionRequired}
            error={errors.description}
            hint={type.descriptionRequired ? 'Diga do que se trata.' : 'Opcional. Ajuda a distinguir documentos do mesmo tipo.'}
          >
            <Input
              aria-label="Descrição"
              value={values.description}
              onChange={(event) => setField('description', event.target.value)}
              maxLength={MAX_DOCUMENT_DESCRIPTION_LENGTH}
              placeholder={type.descriptionRequired ? 'Ex.: Alvará de funcionamento' : 'Ex.: Filial Centro'}
            />
          </Field>

          {type.id !== 'DECLARACAO' && <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
            <Field label="Emitido em" error={errors.issuedOn}>
              <DocumentDateField label="Emitido em" value={values.issuedOn} onChange={(iso) => setField('issuedOn', iso)} />
            </Field>
            <Field
              label="Válido até"
              required={type.validityRequired && values.reviewOn === undefined}
              error={errors.validUntil}
              hint="Use a data que consta no documento."
            >
              <DocumentDateField
                label="Válido até"
                value={values.validUntil}
                onChange={(iso) => setField('validUntil', iso)}
                disabled={values.reviewOn !== undefined}
              />
            </Field>
          </div>}

          {supportsDocumentReview(type.id) && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={values.reviewOn !== undefined}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  manualDates.current.validUntil = true;
                  setValues((current) => ({
                    ...current,
                    validUntil: enabled ? '' : current.validUntil,
                    reviewOn: enabled ? suggestedReviewOn(current.issuedOn) : undefined,
                  }));
                }} />
              A certidão não informa validade
            </label>
          )}
          {values.reviewOn !== undefined && (
            <Field label="Revisar em" required error={errors.reviewOn} hint={`Revisão interna em ${DEFAULT_DOCUMENT_REVIEW_DAYS} dias após a emissão.`}>
              <DocumentDateField label="Revisar em" value={values.reviewOn} onChange={(iso) => setField('reviewOn', iso)} />
            </Field>
          )}
          {scanning && <div role="status" className="flex items-center gap-2 text-sm">
            Lendo as datas do documento…
            <Button type="button" size="sm" variant="ghost" onClick={() => { scan.current?.abort(); setScanning(false); }}>Cancelar leitura</Button>
          </div>}
          {certificateDates?.warning && <InfoBanner variant="warn">{certificateDates.warning}</InfoBanner>}
          {certificateDates && [certificateDates.issuedOn, certificateDates.validUntil].map((evidence, index) =>
            evidence && <p key={index} className="text-xs text-slate-500">Página {evidence.page} · {evidence.excerpt}</p>,
          )}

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

      <Field
        label={mode === 'edit' ? 'Arquivo' : 'Arquivo do documento'}
        required={mode === 'create'}
        error={errors.file}
        hint={
          mode === 'edit'
            ? `Arquivo atual: ${target.mode === 'edit' ? `${target.document.fileName} (${fileSizeText(target.document.fileSize)})` : ''}. Escolha outro só se quiser trocá-lo.`
            : 'PDF, JPG ou PNG, até 10 MB.'
        }
      >
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInput}
            type="file"
            accept={DOCUMENT_FILE_ACCEPT}
            onChange={handleFile}
            aria-label="Arquivo do documento"
            className="sr-only"
            tabIndex={-1}
          />
          <Button type="button" variant="secondary" size="sm" onClick={() => fileInput.current?.click()} icon={<Paperclip size={14} aria-hidden="true" />}>
            {file ? 'Trocar o arquivo escolhido' : mode === 'edit' ? 'Escolher outro arquivo' : 'Escolher arquivo'}
          </Button>
          {mode === 'edit' && !file && storageAvailable && (
            <Button type="button" size="sm" variant="secondary" disabled={saving}
              icon={<ScanText size={15} aria-hidden="true" />} onClick={() => {
                setCertificateDates(null);
                setStoredRead((attempt) => attempt + 1);
              }}>Ler datas</Button>
          )}
          {file && (
            <span className="min-w-0 break-all text-[12px] text-slate-600 dark:text-slate-300">
              {file.name} ({fileSizeText(file.size)})
            </span>
          )}
        </div>
      </Field>

      {submitError && (
        <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
          {submitError}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving || fileBlocked || (mode === 'create' && personalWithoutPeople)}>
          {scanning ? 'Lendo datas…' : saving ? (reading ? 'Lendo o arquivo…' : 'Salvando…') : 'Salvar'}
        </Button>
      </div>
    </form>
  );
}
