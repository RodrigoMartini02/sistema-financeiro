import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Upload } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Input, Select } from '@ui/components/form';
import { formatCpf, onlyDigits } from '@ui/utils/brazilDocuments';
import { CONSTITUTION_DOCUMENT_TYPES, type PartnerSuggestion } from '../../../../api/src/domains';
import { useVaultDocuments } from '../../hooks/useVault';
import { tendersQueryKeys } from '../../services/queryKeys';
import { fetchPartnerSuggestions, fetchVaultDocumentFile, savePartners } from '../../services/vaultService';
import type { VaultPersonList } from '../../types';
import { matchContract, partnerReview, preparePartners, type PartnerRow } from '../../utils/partnerImport';
import { analyzeCompanyFile } from '../../utils/companyIntake';
import { PartnerFields } from './PartnerFields';
import { LoadError, LoadingBlock } from '../LoadStates';

type Props = { cnpj: string; legalName: string | null; people: VaultPersonList; onSaved: (message: string) => void };
const muted = 'text-xs text-slate-600 dark:text-slate-300';
const warning = 'text-sm text-red-700 dark:text-red-300';

export function useCompanyRegistry(cnpj: string | null) {
  return useQuery({
    queryKey: [...tendersQueryKeys.company, 'registry', cnpj],
    queryFn: ({ signal }) => fetchPartnerSuggestions(cnpj!, signal),
    enabled: Boolean(cnpj), retry: false, staleTime: 600_000,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
}

export function PartnerSuggestions(props: Props) {
  const query = useCompanyRegistry(props.cnpj);
  if (query.isPending) return <LoadingBlock label="Consultando o quadro societário…" />;
  if (query.isError) return <LoadError message={query.error.message} retrying={query.isFetching} onRetry={() => void query.refetch()} />;
  const suggestions = query.data.partners;
  if (!suggestions.length) return <p className={muted}>A Receita não informou sócios pessoas físicas compatíveis.</p>;
  const prepared = preparePartners(suggestions, props.people.items);
  const differentRoles = prepared.filter(row => !row.selected && !props.people.items.find(p => p.cpf === row.cpf)?.roles.includes(row.role));
  return <>
    {differentRoles.map(row => <p key={row.name + row.cpfMiddle} className="text-xs text-amber-800 dark:text-amber-300">
      {row.name} · A Receita indica {row.role === 'SOCIO_ADMINISTRADOR' ? 'sócio-administrador' : 'sócio'}.
      Confira a qualificação na ficha cadastrada.
    </p>)}
    {prepared.some(row => row.selected) && <PartnerReview key={JSON.stringify(suggestions)} {...props} suggestions={suggestions} />}
  </>;
}

function PartnerReview({ cnpj, legalName, people, suggestions, onSaved }: Props & { suggestions: PartnerSuggestion[] }) {
  const [saving, setSaving] = useState(false);
  const client = useQueryClient();
  const docs = useVaultDocuments();
  const contracts = (docs.data?.items ?? []).filter(doc => doc.personId === null && CONSTITUTION_DOCUMENT_TYPES.includes(doc.type));
  contracts.sort((a, b) => (b.issuedOn || b.createdAt || '').localeCompare(a.issuedOn || a.createdAt || ''));
  const [documentId, setDocumentId] = useState('');
  const [rows, setRows] = useState(() => preparePartners(suggestions, people.items));
  const [reading, setReading] = useState(false);
  const [summary, setSummary] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const reader = useRef<AbortController | null>(null);
  useEffect(() => () => reader.current?.abort(), []);
  const reviews = rows.map(row => partnerReview(row, rows, people.items));
  const included = rows.filter((row, i) => row.selected && !reviews[i].existing && !reviews[i].error);
  const creating = reviews.filter((review, i) => rows[i].selected && review.link === false).length;
  const exceeded = people.items.length + creating > people.limit;
  const busy = reading || saving;
  const canSubmit = included.length > 0 && !exceeded && !busy;
  const selectedDocument = contracts.find(doc => String(doc.id) === documentId)
    ?? contracts.find(doc => doc.current);
  const automaticId = !documentId && selectedDocument?.current ? selectedDocument.id : null;
  useEffect(() => {
    if (!automaticId) return;
    // Adia até a montagem efetiva, inclusive no StrictMode.
    const timer = window.setTimeout(() => { void readContract(); }, 0);
    return () => window.clearTimeout(timer);
  }, [automaticId]);

  function edit(index: number, changes: Partial<PartnerRow>) {
    setError('');
    setRows(current => current.map((row, i) => index === i ? { ...row, ...changes } : row));
  }

  async function readContract(file?: File) {
    if (busy || (!file && !selectedDocument)) return;
    const controller = new AbortController();
    reader.current = controller;
    setReading(true);
    // Uma leitura que falhar não deve permitir salvar dados automáticos do arquivo anterior.
    setRows(current => current.map(row => row.source === 'contract' ? { ...row, cpf: '', source: 'manual', details: undefined } : row));
    setError('');
    setMessage('');
    setSummary([]);
    try {
      if (!file) {
        if (!selectedDocument) return;
        const { blob, filename } = await fetchVaultDocumentFile(selectedDocument.id, controller.signal);
        file = new File([blob], filename, { type: blob.type });
      }
      const { readContractPages } = await import('../../utils/certificateReader');
      const pages = await readContractPages(file, controller.signal);
      controller.signal.throwIfAborted();
      const next = matchContract(rows, pages, cnpj);
      const info = analyzeCompanyFile(file.name, pages, { document: cnpj, legalName }, people.items);
      setSummary([...info.summary, ...info.warnings.filter(note => note.includes('razão social') || note.includes('CNPJ'))]);
      setRows(next);
      setMessage(`${file.name} · CPFs encontrados no contrato: ${next.filter(row => row.source === 'contract').length}. Confira antes de confirmar.`);
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error && /^(Não encontrei|Escolha um contrato)/.test(reason.message)
          ? reason.message : 'Não foi possível ler o contrato. Escolha outro arquivo ou informe os CPFs.');
      }
    } finally {
      if (!controller.signal.aborted) setReading(false);
    }
  }

  async function submit() {
    if (!canSubmit) return;
    setSaving(true);
    setError('');
    try {
      const result = await savePartners(cnpj, included.map(({ name, cpf, role, details }) => ({ name, cpf, role, details })));
      await client.invalidateQueries({ queryKey: tendersQueryKeys.vault });
      onSaved(`Novas fichas: ${result.created}. Vínculos adicionados: ${result.linked}. Já cadastrados: ${result.skipped}.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível salvar as fichas.');
    } finally {
      setSaving(false);
    }
  }

  return <>
    <div className="grid min-w-0 gap-2 rounded-xl border border-teal-600/15 bg-teal-50/60 p-3 dark:bg-teal-950/25">
      <p className="text-sm"><strong>Dados da Receita Federal</strong> · Complete os CPFs pelo contrato social ou digite os números.</p>
      <div className="flex flex-wrap items-center gap-2">
        {selectedDocument && <>
          <Select className="min-w-0 flex-1 sm:min-w-44" aria-label="Contrato da empresa"
            value={selectedDocument.id} onChange={event => setDocumentId(event.target.value)} disabled={busy}>
            {contracts.map(doc => <option key={doc.id} value={doc.id}>{doc.fileName}{doc.current ? '' : ' (histórico)'}</option>)}
          </Select>
          <Button type="button" variant="secondary" icon={<FileText size={15} />} disabled={busy}
            onClick={() => void readContract()}>Ler contrato</Button>
        </>}
        <input ref={fileInput} type="file" hidden accept=".pdf,.png,.jpg,.jpeg" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void readContract(file);
        }} />
        <Button type="button" variant="secondary" icon={<Upload size={15} />} disabled={busy}
          onClick={() => fileInput.current?.click()}>Escolher arquivo</Button>
      </div>
      <p role="status" className={muted + ' break-words'}>{reading ? 'Lendo o contrato…' : message || 'Leitura local, sem anexar o arquivo. PDF, JPG ou PNG de até 10 MB.'}</p>
      {!!summary.length && <details className="text-xs">
        <summary className="cursor-pointer font-semibold text-teal-800 dark:text-teal-200">Conferir contrato social</summary>
        {summary.map((text, i) => <p key={i} className="mt-1 break-words">{text}</p>)}
      </details>}
    </div>
    <ul className="min-w-0 divide-y divide-slate-200 dark:divide-slate-700">
      {rows.map((row, index) => {
        const review = reviews[index];
        if (review.existing) return null;
        const label = row.role === 'SOCIO_ADMINISTRADOR' ? 'Sócio-administrador' : 'Sócio';
        return <li key={index} className="grid min-w-0 items-center gap-2 py-3 lg:grid-cols-[minmax(0,1fr)_14rem]">
          <label className="flex min-w-0 items-center gap-3 text-sm">
            <input type="checkbox" checked={row.selected && !review.existing} disabled={busy || review.existing}
              onChange={event => edit(index, { selected: event.target.checked })} />
            <span className="min-w-0 break-words font-medium">{row.name}
              <span className={'block font-normal ' + muted}>{label}</span>
            </span>
          </label>
          <div className="grid gap-1">
            <Input aria-label={'CPF de ' + row.name} autoComplete="off" inputMode="numeric" maxLength={14}
              disabled={!row.selected || busy} readOnly={row.source === 'vault'}
              placeholder={row.cpfMiddle ? '***.' + row.cpfMiddle.slice(0, 3) + '.' + row.cpfMiddle.slice(3) + '-**' : 'CPF'}
              value={formatCpf(row.cpf)} onChange={event => edit(index, { cpf: onlyDigits(event.target.value), source: 'manual', note: undefined, details: undefined })} />
            {row.selected && <p className={review.error && (row.cpf || row.note) ? warning : muted}>
              {review.error ?? (review.link ? 'Vincular ficha existente' : 'Criar ficha sem acesso ao sistema')}
            </p>}
          </div>
          {row.details && !review.link && <details className="text-xs lg:col-span-2">
            <summary className="cursor-pointer font-medium">Conferir dados pessoais do contrato</summary>
            <PartnerFields value={row.details} detectedOnly disabled={busy} onChange={patch => edit(index, { details: { ...row.details, ...patch } })} />
          </details>}
        </li>;
      })}
    </ul>
    {exceeded && <p role="alert" className={warning}>A seleção ultrapassa o limite de {people.limit} pessoas da conta.</p>}
    {error && <p role="alert" className={warning}>{error}</p>}
    <div className="flex flex-wrap items-center justify-end gap-2">
      {included.length > 0 && <Button type="button" disabled={!canSubmit} onClick={() => void submit()}>
        {saving ? 'Salvando…' : 'Salvar fichas completas (' + included.length + ')'}
      </Button>}
    </div>
  </>;
}
