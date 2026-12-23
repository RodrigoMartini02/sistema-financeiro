import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, Check, CloudUpload, Copy, X } from 'lucide-react';
import { fresh, message, saveItem, type Item, type StudioSettings, type Summary } from './studio';
import { PaperDesigner } from './Paper';
import { resolveFields } from './variables';
import type { CompanyProfile, VaultPerson } from '../../types';

const WritingEditor = lazy(() => import('./WritingEditor').then((module) => ({ default: module.WritingEditor })));

export type Resources = {
  account: number;
  company: CompanyProfile;
  people: VaultPerson[];
  settings: StudioSettings;
  logo: boolean;
  items: Summary[];
  saveSettings: (settings: StudioSettings) => Promise<void>;
  showVariables: boolean;
};
export function Overlay({ children, close, label }: { children: ReactNode; close: () => void; label: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="ds ds-dialog"
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      {children}
    </dialog>
  );
}

export default function Session({
  initial,
  resources,
  close,
  refresh,
  newSession,
  onFinished,
}: {
  initial: Item;
  resources: Resources;
  close: () => void;
  refresh: () => void;
  onFinished: (summary: Summary, blob: Blob) => void;
  newSession: (item: Item) => void;
}) {
  const [item, setItem] = useState(initial);
  const [warning, notify] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState(initial.revision ? 'Salvo' : 'Novo');
  const latest = useRef(item);
  const lastSaved = useRef(initial.revision ? item : null);
  const revision = useRef(initial.revision);
  const pending = useRef<Promise<Summary> | null>(null);
  const exiting = useRef(false);
  const { company, account, people, settings } = resources;
  function change(patch: Partial<Item>) {
    latest.current = { ...latest.current, ...patch };
    setItem(latest.current);
    notify('');
    setStatus('Alterado');
    setError('');
  }
  async function persist(pdf?: string): Promise<Summary> {
    if (pending.current) await pending.current;
    const snapshot = latest.current;
    if (!snapshot.title.trim()) throw Error('Dê um nome ao documento para salvar.');
    if ((snapshot.payload.kind === 'document' || snapshot.payload.kind === 'template') && !snapshot.payload.documentType)
      throw Error('Escolha o tipo de documento no painel Dados para salvar.');
    if (snapshot === lastSaved.current && !pdf) return { ...snapshot, revision: revision.current };
    if (pending.current) return persist(pdf);
    setStatus('Salvando…');
    const task = saveItem({ ...snapshot, revision: revision.current }, pdf);
    pending.current = task;
    try {
      const saved = await task;
      revision.current = saved.revision;
      lastSaved.current = snapshot;
      setStatus(snapshot === latest.current ? 'Salvo' : 'Alterado');
      setError('');
      return saved;
    } finally {
      pending.current = null;
    }
  }
  function failure(e: unknown) {
    setError(message(e));
    setStatus('Não salvo');
  }
  useEffect(() => {
    if (latest.current === initial || latest.current === lastSaved.current || busy || error) return;
    const timeout = setTimeout(() => void persist().catch(failure), 2000);
    return () => clearTimeout(timeout);
  }, [item, busy, initial, error]);
  useEffect(() => {
    function guard(e: BeforeUnloadEvent) {
      if (latest.current !== lastSaved.current && latest.current !== initial) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [initial]);
  async function leave(force = false) {
    if (exiting.current || busy) return;
    exiting.current = true;
    setBusy(true);
    try {
      if (force || pending.current || latest.current !== initial) await persist();
      if (revision.current) refresh();
      close();
    } catch (e) {
      failure(e);
      setBusy(false);
      exiting.current = false;
    }
  }
  const name = item.kind === 'template' ? 'Modelo' : item.kind === 'letterhead' ? 'Timbrado' : 'Documento';
  return (
    <Overlay close={() => void leave()} label={'Editar ' + name.toLowerCase()}>
      <header className="ds-bar">
        <button aria-label="Voltar à biblioteca" title="Voltar à biblioteca" onClick={() => void leave()}>
          <ArrowLeft size={19} />
        </button>
        <span className="ds-eyebrow">{name}</span>
        <input
          aria-label="Título"
          value={item.title}
          onChange={(e) => change({ title: e.target.value })}
          maxLength={150}
        />
        <span role="status" className="ds-save">
          {status === 'Salvo' ? <Check size={14} /> : <CloudUpload size={15} />}
          {status}
        </span>
        <button disabled={busy} onClick={() => void persist().catch(failure)}>
          Salvar
        </button>
        {item.kind === 'letterhead' && (
          <button className="primary" onClick={() => void leave(true)}>
            Concluir
          </button>
        )}
        <div id="studio-preview-action" />
      </header>
      {(error || warning) && (
        <div className="ds-alert" role="alert">
          {error || warning}
          {error ? (
            <>
              <button onClick={() => newSession(fresh(item.title + ' (cópia)', item.payload))}>
                <Copy size={14} />
                Salvar como cópia
              </button>
              <button
                onClick={() => {
                  if (window.confirm('Sair e descartar alterações não salvas?')) {
                    refresh();
                    close();
                  }
                }}
              >
                Descartar
              </button>
            </>
          ) : (
            <button aria-label="Fechar aviso" title="Fechar aviso" onClick={() => notify('')}>
              <X size={16} />
            </button>
          )}
        </div>
      )}
      <div className="ds-session" inert={busy}>
        {item.payload.kind === 'letterhead' ? (
          <PaperDesigner
            account={account}
            paper={item.payload.paper}
            context={resolveFields(settings, company, people)}
            update={(paper) => change({ payload: { kind: 'letterhead', paper } })}
            notify={notify}
          />
        ) : (
          item.payload.kind !== 'settings' && (
            <Suspense fallback={<p className="ds-hint">Carregando editor…</p>}>
              <WritingEditor
                writing={item.payload}
                status={status}
                resources={resources}
                title={item.title}
                change={(payload) => change({ payload })}
                notify={notify}
                finish={async (pdf, blob) => {
                  setBusy(true);
                  try {
                    const record = await persist(pdf);
                    refresh();
                    onFinished(record, blob);
                  } finally {
                    setBusy(false);
                  }
                }}
              />
            </Suspense>
          )
        )}
      </div>
    </Overlay>
  );
}
