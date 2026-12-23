import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CloudUpload, X } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Input, Select } from '@ui/components/form';
import { DOCUMENT_PAGE_NAMES, findDocumentType, isAccountingDocument, isPersonalDocument } from '../../../../api/src/domains';
import { useCompanyProfile } from '../../hooks/useCompanyProfile';
import { useDocumentTypes } from '../../hooks/useDocumentTypes';
import { useVaultDocuments, useVaultPeople } from '../../hooks/useVault';
import { addVaultAccountingYear, createVaultDocument, fetchVaultDocumentFile } from '../../services/vaultService';
import { tendersQueryKeys } from '../../services/queryKeys';
import type { DocumentTypeInfo, VaultPerson } from '../../types';
import { analyzeCompanyFile } from '../../utils/companyIntake';
import { attachableTypes, readFileAsDataUrl, suggestedValidUntil, validateDocumentFile } from '../../utils/vault';
import { LoadError, LoadingBlock } from '../LoadStates';

type Draft = ReturnType<typeof analyzeCompanyFile> & {
  file: File; hash: string; selected: boolean; error?: string;
  /** O vencimento não foi lido: a sugestão é a emissão + 60 dias, a conferir. */
  validitySuggested?: boolean;
};

async function digest(file: Blob) {
  const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(bytes)).join('.');
}

function problem(draft: Draft, people: VaultPerson[], types: readonly DocumentTypeInfo[]) {
  if (draft.differentCompany) return 'CNPJ diferente da empresa. Arquivo bloqueado.';
  const type = findDocumentType(types, draft.type);
  if (!type || type.archived || type.page === 'orcamento') return 'Selecione o tipo de documento.';
  if (isPersonalDocument(type)) {
    const person = people.find(p => String(p.id) === draft.personId);
    if (!person) return 'Selecione a pessoa.';
    if (draft.cpfs.size && !draft.cpfs.has(person.cpf)) return 'CPF diferente da pessoa selecionada.';
  }
  if (!draft.issuedOn) return 'Informe a emissão.';
  if (!draft.validUntil) return 'Informe o vencimento.';
  if (draft.issuedOn > draft.validUntil) return 'A emissão é posterior ao vencimento.';
  if (isAccountingDocument(type) && !/^(19\d\d|20\d\d|2100)$/.test(draft.year)) return 'Confira o exercício.';
}

export function DocumentIntake({ onPending }: { onPending: (pending: boolean) => void }) {
  const company = useCompanyProfile().data?.company;
  const vault = useVaultDocuments();
  const profiles = useVaultPeople(true);
  const catalog = useDocumentTypes();
  const types = catalog ?? [];
  const client = useQueryClient();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);
  const task = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => () => task.current?.abort(), []);
  const pending = !!busy || drafts.length > 0;
  useEffect(() => onPending(pending), [onPending, pending]);
  useEffect(() => {
    if (!pending) return;
    const guard = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [pending]);
  const people = profiles.data?.items ?? [];
  const docs = vault.data?.items ?? [];
  const ready = drafts.filter(row => row.selected && !problem(row, people, types));
  const enabled = vault.data?.storageAvailable && !busy;

  async function add(files: File[]) {
    if (!enabled || !company || !files.length) return;
    const controller = new AbortController();
    task.current = controller;
    const { signal } = controller;
    setNotice('');
    const hashes = new Set(drafts.map(row => row.hash).filter(Boolean));
    const errors: string[] = [];
    for (const [index, file] of files.entries()) {
      if (signal.aborted) return;
      setBusy('Lendo ' + (index + 1) + ' de ' + files.length + ' · ' + file.name);
      try {
        const invalid = validateDocumentFile(file);
        if (invalid) { errors.push(file.name + ' · ' + invalid); continue; }
        const hash = await digest(file);
        if (hashes.has(hash)) { errors.push(file.name + ' já está na seleção.'); continue; }
        let duplicate = false;
        for (const doc of docs.filter(item => item.fileSize === file.size)) {
          const { blob } = await fetchVaultDocumentFile(doc.id, signal);
          if (await digest(blob) === hash) { duplicate = true; break; }
        }
        if (duplicate) { errors.push(file.name + ' já está no cofre.'); continue; }
        const { readContractPages } = await import('../../utils/certificateReader');
        const pages = await readContractPages(file, signal);
        signal.throwIfAborted();
        const result = analyzeCompanyFile(file.name, pages, company, people, types);
        const type = findDocumentType(types, result.type);
        // Sem vencimento lido: sugere a emissão + 60 dias e deixa o arquivo para conferir antes de salvar.
        const validitySuggested = Boolean(result.issuedOn && !result.validUntil);
        const validUntil = validitySuggested ? suggestedValidUntil(result.issuedOn) : result.validUntil;
        hashes.add(hash);
        const row = { ...result, validUntil, validitySuggested, file, hash,
          selected: !result.differentCompany && !result.warnings.length && !validitySuggested && !!type };
        setDrafts(current => [...current, row]);
      } catch {
        if (!signal.aborted) errors.push(file.name + ' · Falha ao conferir o arquivo. Tente o envio individual.');
      }
    }
    if (!signal.aborted) { setBusy(''); setNotice(errors.join(' ')); }
  }

  function edit(row: Draft, changes: Partial<Draft>) {
    setDrafts(list => list.map(item => item === row ? { ...item, error: undefined, ...changes } : item));
  }

  async function save() {
    if (!enabled || !ready.length) return;
    const years = new Set(vault.data?.accountingYears);
    const controller = new AbortController();
    task.current = controller;
    let saved = 0;
    try {
      for (const row of ready) {
        if (controller.signal.aborted) break;
        const type = findDocumentType(types, row.type)!;
        setBusy('Salvando ' + row.file.name);
        try {
          const year = isAccountingDocument(type) ? Number(row.year) : undefined;
          const data = await readFileAsDataUrl(row.file);
          if (controller.signal.aborted) break;
          if (year && !years.has(year)) { await addVaultAccountingYear(year); years.add(year); }
          if (controller.signal.aborted) break;
          await createVaultDocument({
            type: type.id, personId: isPersonalDocument(type) ? Number(row.personId) : undefined, accountingYear: year,
            issuedOn: row.issuedOn, validUntil: row.validUntil,
            description: row.description.trim() || undefined, file: { name: row.file.name, data },
          });
          saved++;
          setDrafts(list => list.filter(item => item !== row));
        } catch (error) {
          edit(row, { error: error instanceof Error ? error.message : 'Falha no envio.' });
        }
      }
    } finally {
      await client.invalidateQueries({ queryKey: tendersQueryKeys.vault });
      setNotice('Arquivos salvos no cofre · ' + saved + ' de ' + ready.length);
      setBusy('');
    }
  }

  if (!company) return null;
  if (vault.isPending || profiles.isPending || !catalog) return <LoadingBlock label="Carregando documentos…" />;
  if (!vault.data || !profiles.data) return <LoadError message="Não foi possível carregar o cofre." retrying={vault.isFetching || profiles.isFetching}
    onRetry={() => { void vault.refetch(); void profiles.refetch(); }} />;
  return <section className="grid min-w-0 gap-3 p-4 text-sm" aria-label="Envio de documentos">
    <input type="file" multiple hidden ref={picker} accept=".pdf,.jpg,.jpeg,.png" onChange={event => {
      void add(Array.from(event.currentTarget.files ?? []));
      event.currentTarget.value = '';
    }} />
    <button type="button" disabled={!enabled} onClick={() => picker.current?.click()}
      className={'flex flex-col items-center gap-1 rounded-xl border border-dashed px-3 py-5 text-center transition ' +
        (dragging ? 'border-teal-600 bg-teal-100 dark:bg-teal-950' :
          'border-teal-600/50 bg-teal-50/50 hover:bg-teal-50 dark:bg-teal-950/30 dark:hover:bg-teal-900/40')}
      onDragOver={e => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={e => { e.preventDefault(); setDragging(false); void add(Array.from(e.dataTransfer.files)); }}>
      <CloudUpload aria-hidden="true" className="mb-1 text-teal-700 dark:text-teal-300" />
      <strong>{vault.data.storageAvailable ? 'Arraste os arquivos ou clique para selecionar' : 'Envio indisponível nesta conta'}</strong>
      <span className="text-xs text-slate-500 dark:text-slate-300">PDF, JPG ou PNG · Até 10 MB por arquivo · Revise antes de salvar</span>
    </button>
    {(busy || notice) && <p role="status" className="break-words text-xs">{busy || notice}</p>}
    {drafts.map(row => {
      const type = findDocumentType(types, row.type);
      const issue = problem(row, people, types);
      return <fieldset disabled={!!busy} key={row.hash} className="grid min-w-0 gap-2 rounded-xl border p-3 text-xs dark:border-slate-700">
        <div className="flex items-center justify-between gap-2">
          <label className="flex min-w-0 items-center gap-2 break-all font-semibold">
            <input type="checkbox" disabled={row.differentCompany} checked={row.selected} onChange={e => edit(row, { selected: e.target.checked })} />
            {row.file.name}
          </label>
          <button type="button" aria-label={'Retirar ' + row.file.name} onClick={() => setDrafts(list => list.filter(d => d !== row))}><X size={16} /></button>
        </div>
        {!row.differentCompany && <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          <label className="min-w-0">Tipo<Select className="w-full" value={row.type} onChange={e => edit(row, { type: e.target.value, selected: false })}>
            <option value="">Selecione</option>
            {attachableTypes(types).map(t => <option key={t.id} value={t.id}>{t.name} · {DOCUMENT_PAGE_NAMES[t.page]}</option>)}
          </Select>
          {!row.type && <span className="mt-1 block text-slate-500 dark:text-slate-400">
            Sem tipo compatível? Crie em Configurações → Tipos de documento.
          </span>}
          </label>
          {isPersonalDocument(type) && <label>Pessoa<Select value={row.personId} onChange={e => edit(row, { personId: e.target.value, selected: false })}>
            <option value="">Selecione a ficha</option>
            {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select></label>}
          {type && isAccountingDocument(type) && <label>Exercício<Input type="number" min={1900} max={2100} value={row.year} onChange={e => edit(row, { year: e.target.value })} /></label>}
          <label>Emissão<Input type="date" value={row.issuedOn} onChange={e => edit(row, { issuedOn: e.target.value })} /></label>
          <label>Vencimento<Input type="date" value={row.validUntil} onChange={e => edit(row, { validUntil: e.target.value, validitySuggested: false })} /></label>
          <label className="sm:col-span-2">Descrição<Input maxLength={120} value={row.description} onChange={e => edit(row, { description: e.target.value })} /></label>
        </div>}
        {!!row.summary.length && <p className="break-words">{row.summary.join(' · ')}</p>}
        {(row.validitySuggested || !!row.warnings.length) && <p className="text-amber-800 dark:text-amber-300">
          {row.validitySuggested && 'Vencimento não encontrado no arquivo: sugerimos a emissão + 60 dias. Confira. '}{row.warnings.join(' ')}
        </p>}
        {(issue || row.error) && <p className="text-red-700 dark:text-red-300">{issue || row.error}</p>}
      </fieldset>;
    })}
    {!!drafts.length && <Button type="button" disabled={!enabled || !ready.length} className="justify-self-end" onClick={() => void save()}>
      Salvar selecionados ({ready.length})
    </Button>}
  </section>;
}
