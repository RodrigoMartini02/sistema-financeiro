import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Check,
  Copy,
  FilePenLine,
  Files,
  History,
  Layers,
  Pencil,
  Plus,
  Search,
  Star,
  Variable,
  X,
} from 'lucide-react';
import { useTenderAccess } from '../hooks/useTenderAccess';
import { useCompanyLogo, useCompanyProfile } from '../hooks/useCompanyProfile';
import { useVaultPeople } from '../hooks/useVault';
import { fetchTenderDownload } from '../services/tendersApi';
import { formatIsoDateTime } from '../utils/dates';
import { LoadingBlock, LoadError } from '../components/LoadStates';
import {
  companyPaper,
  emptySettings,
  fresh,
  listItems,
  message,
  newWriting,
  openItem,
  path,
  saveItem,
  settingsId,
  type Item,
  type StudioSettings,
  type Summary,
} from '../components/documents/studio';
import { modelBody, models } from '../components/documents/models';
import { FieldLibrary } from '../components/documents/FieldLibrary';
import Session, { Overlay, type Resources } from '../components/documents/Session';
import { Preview } from '../components/documents/Preview';
import '../components/documents/documents.css';

const tabs = [
  ['meus', 'Meus documentos', Files],
  ['modelos', 'Modelos', FilePenLine],
  ['timbrados', 'Timbrados', Layers],
  ['variaveis', 'Variáveis', Variable],
] as const;
export default function DocumentsScreen() {
  const access = useTenderAccess(true);
  return access.data ? <Library key={access.data.account.id} account={access.data.account.id} /> : null;
}

function Library({ account }: { account: number }) {
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState('');
  const [editing, edit] = useState<Item>();
  const [history, showHistory] = useState<Summary>();
  const [preview, view] = useState<{ blob: Blob; row: Summary }>();
  const [error, report] = useState('');
  const [busy, loading] = useState(false);
  const tab = tabs.find(([id]) => id === params.get('aba'))?.[0] ?? 'meus';
  const profile = useCompanyProfile();
  const logo = useCompanyLogo(account);
  const people = useVaultPeople(true);
  const list = useQuery({
    queryKey: ['studio', account],
    queryFn: ({ signal }) => listItems(signal),
    refetchOnWindowFocus: false,
  });
  const versions = useQuery({
    queryKey: ['studio-history', account, history?.id],
    enabled: !!history,
    queryFn: ({ signal }) => listItems(signal, history!.id),
  });
  const items = list.data ?? [];
  const config = items.find((i) => i.id === settingsId);
  const options = useQuery({
    queryKey: ['studio-fields', account, config?.revision],
    enabled: !!config,
    queryFn: () => openItem(settingsId),
  });
  const settings = options.data?.payload.kind === 'settings' ? options.data.payload : emptySettings;
  const failure = [profile, people, list, options, logo].find((q) => q.isError);
  if (failure)
    return (
      <LoadError message={message(failure.error)} retrying={failure.isFetching} onRetry={() => void failure.refetch()} />
    );
  if (!profile.data || !people.data || !list.data || logo.isLoading || options.isLoading)
    return <LoadingBlock label="Carregando documentos…" />;
  const company = profile.data.company;
  const resources: Resources = { company, account, items, people: people.data.items, settings, logo: !!logo.data?.url };
  const noticeParam = Number(params.get('edital'));
  const selectedNotice = Number.isSafeInteger(noticeParam) && noticeParam > 0 ? noticeParam : null;
  const proposalParam = params.get('proposta') ?? '';
  const selectedProposal = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(proposalParam) ? proposalParam : null;
  const name = company.tradeName || company.legalName || 'Empresa';
  const documents = items.filter((i) => i.kind === 'document');
  const matches = (s: string) => s.toLowerCase().includes(filter.trim().toLowerCase());
  const visible = items.filter(
    (i) => i.kind === (tab === 'meus' ? 'document' : tab === 'modelos' ? 'template' : 'letterhead') && matches(i.title),
  );
  const refresh = () => {
    void list.refetch();
  };
  function switchTab(next: string) {
    const query = new URLSearchParams(params);
    query.set('aba', next);
    setParams(query);
    setFilter('');
    report('');
  }
  function start(index?: number, template = false) {
    const title = index === undefined ? (template ? 'Novo modelo' : 'Documento sem título') : models[index][0];
    const writing = newWriting(
      template ? 'template' : 'document',
      settings.defaultId,
      index === undefined ? undefined : modelBody(index),
    );
    edit(fresh(title, { ...writing, noticeId: selectedNotice, proposalId: selectedProposal }));
  }
  async function run(action: () => Promise<void>) {
    loading(true);
    report('');
    try {
      await action();
    } catch (e) {
      report(message(e));
    } finally {
      loading(false);
    }
  }
  async function updateSettings(payload: StudioSettings) {
    try {
      await saveItem({ ...fresh('Configurações', payload), id: settingsId, revision: config?.revision ?? 0 });
      await list.refetch();
    } catch (e) {
      report(message(e));
      throw e;
    }
  }
  function open(row: Summary, mode: 'edit' | 'copy' | 'use' | 'history' = 'edit') {
    void run(async () => {
      if (row.final && mode === 'edit') {
        const { blob } = await fetchTenderDownload(path + '/' + row.id + '/pdf');
        view({ blob, row });
        return;
      }
      const item = await openItem(row.id, mode === 'history' ? row.revision : undefined);
      showHistory(undefined);
      if (mode === 'use' && item.payload.kind === 'template') {
        edit(
          fresh(item.title, {
            ...item.payload,
            kind: 'document',
            noticeId: selectedNotice,
            proposalId: selectedProposal,
            representativeId: null,
            partnerId: null,
          }),
        );
      } else if (mode === 'edit' && !item.final) edit(item);
      else edit(fresh(item.title + ' (cópia)', item.payload));
    });
  }
  const newPaper = () => edit(fresh('Timbrado de ' + name, { kind: 'letterhead', paper: companyPaper(resources.logo) }));
  function rowCard(row: Summary) {
    return (
      <article key={row.id} className="ds-entry">
        <button className="ds-entry-main" onClick={() => open(row)}>
          <span className="ds-page-icon">
            <FilePenLine size={20} />
          </span>
          <span>
            <strong>{row.title}</strong>
            <small>
              {formatIsoDateTime(row.updatedAt)} · Versão {row.revision}
            </small>
          </span>
        </button>
        {row.noticeId && (
          <Link className="text-xs font-medium underline" to={'/editais/' + row.noticeId}>
            Ver edital
          </Link>
        )}
        {row.kind === 'document' && (
          <span className={'ds-badge' + (row.final ? ' done' : '')}>{row.final ? 'Finalizado' : 'Rascunho'}</span>
        )}
        {row.kind === 'template' && (
          <button className="accent" onClick={() => open(row, 'use')}>
            Usar modelo
            <ArrowRight size={15} />
          </button>
        )}
        {row.kind === 'letterhead' && (
          <button onClick={() => void run(() => updateSettings({ ...settings, defaultId: row.id }))}>
            {settings.defaultId === row.id ? (
              <>
                <Check size={15} />
                Padrão
              </>
            ) : (
              <>
                <Star size={15} />
                Usar como padrão
              </>
            )}
          </button>
        )}
        <button title="Duplicar" aria-label={'Duplicar ' + row.title} onClick={() => open(row, 'copy')}>
          <Copy size={16} />
        </button>
        <button title="Histórico" aria-label={'Histórico de ' + row.title} onClick={() => showHistory(row)}>
          <History size={16} />
        </button>
        <button onClick={() => open(row)}>
          {row.final ? 'Abrir PDF' : 'Editar'}
          <ArrowRight size={15} />
        </button>
      </article>
    );
  }
  const cards = (count: number) => (
    <div className="ds-models">
      {models.slice(0, count).map(
        ([title, desc], i) =>
          matches(title) && (
            <article className="ds-model" key={title}>
              <button className="ds-use" onClick={() => start(i)}>
                <span className={'ds-mini type-' + i}>
                  <span>{name}</span>
                  <b>{title}</b>
                  <i />
                  <i />
                  <i />
                  {i === 1 ? <em /> : <i />}
                  <i />
                </span>
                <span>
                  <strong>{title}</strong>
                  <small>{desc}</small>
                </span>
                <ArrowRight size={17} />
              </button>
              {tab === 'modelos' && (
                <button className="ds-adapt" onClick={() => start(i, true)}>
                  <Pencil size={13} />
                  Personalizar modelo
                </button>
              )}
            </article>
          ),
      )}
    </div>
  );
  return (
    <div className="ds ds-library">
      <nav className="ds-tabs" aria-label="Biblioteca">
        {tabs.map(([id, label, Icon]) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => switchTab(id)}>
            <Icon size={17} />
            {label}
          </button>
        ))}
      </nav>
      <div className="ds-heading">
        <div>
          <span className="ds-eyebrow">{name}</span>
          <h2>{tabs.find(([id]) => id === tab)?.[1]}</h2>
        </div>
        {tab !== 'variaveis' && (
          <div className="ds-row">
            <label className="ds-search">
              <Search size={16} />
              <input
                aria-label="Buscar na biblioteca"
                placeholder="Buscar pelo nome"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </label>
            <button
              className="primary"
              onClick={() => (tab === 'timbrados' ? newPaper() : start(undefined, tab === 'modelos'))}
            >
              <Plus size={17} />
              {tab === 'timbrados' ? 'Novo timbrado' : tab === 'modelos' ? 'Novo modelo' : 'Novo documento'}
            </button>
          </div>
        )}
      </div>
      {busy && <p role="status">Carregando…</p>}
      {error && (
        <div className="ds-alert" role="alert">
          {error}
          <button onClick={() => report('')}>
            <X size={15} />
          </button>
        </div>
      )}
      {tab === 'variaveis' ? (
        <FieldLibrary settings={settings} save={updateSettings} />
      ) : (
        <div className="ds-stack" inert={busy}>
          {selectedNotice && (
            <div className="ds-row">
              <span className="ds-badge done">Vinculado ao edital #{selectedNotice}</span>
              <button onClick={() => setParams({ aba: tab })}>
                Desvincular
                <X size={14} />
              </button>
            </div>
          )}
          {tab === 'meus' && (
            <>
              <div className="ds-section">
                <h3>Começar com um modelo</h3>
                <button className="accent" onClick={() => switchTab('modelos')}>
                  Ver todos os modelos
                  <ArrowRight size={15} />
                </button>
              </div>
              {cards(3)}
              <div className="ds-section">
                <h3>Documentos salvos · {documents.length}</h3>
              </div>
            </>
          )}
          {tab === 'timbrados' && (
            <article className="ds-feature">
              <div className="ds-example">
                <div>
                  {logo.data?.url && <img src={logo.data.url} alt="" />}
                  <b>{company.legalName || name}</b>
                </div>
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
              <div>
                <h3>Timbrado da empresa</h3>
                <p>
                  Usa o logotipo, o CNPJ e os contatos do cadastro. Personalize a folha A4 e escolha em quais páginas cada
                  elemento aparece.
                </p>
                <div className="ds-row">
                  <button className="primary" onClick={newPaper}>
                    <Pencil size={15} />
                    Personalizar
                  </button>
                  {settings.defaultId === 'company' ? (
                    <span className="ds-badge done">Padrão</span>
                  ) : (
                    <button onClick={() => void run(() => updateSettings({ ...settings, defaultId: 'company' }))}>
                      Usar como padrão
                    </button>
                  )}
                </div>
              </div>
            </article>
          )}
          {visible.length > 0 ? (
            <div className="ds-list">{visible.map(rowCard)}</div>
          ) : (
            (tab === 'meus' || (filter && !models.some(([title]) => matches(title)))) && (
              <div className="ds-empty">
                <Files size={28} />
                <strong>{filter ? 'Nenhum resultado para a busca' : 'Seus documentos ficarão aqui'}</strong>
                {!filter && <p>Escolha um modelo ou abra uma folha em branco. O rascunho é salvo durante a edição.</p>}
              </div>
            )
          )}
          {tab === 'modelos' && (
            <>
              <h3>Modelos iniciais</h3>
              {cards(models.length)}
            </>
          )}
        </div>
      )}
      {history && (
        <Overlay label="Histórico de versões" close={() => showHistory(undefined)}>
          <header className="ds-bar">
            <button onClick={() => showHistory(undefined)}>
              <X size={17} />
              Fechar
            </button>
            <strong>{history.title} · Histórico</strong>
          </header>
          <div className="ds-proof">
            <div className="ds-list">
              {(error || versions.error) && <p role="alert">{error || message(versions.error)}</p>}
              {versions.isLoading && <p>Carregando versões…</p>}
              {versions.data?.map((row) => (
                <div key={row.revision} className="ds-entry">
                  <strong>Versão {row.revision}</strong>
                  <span>{formatIsoDateTime(row.updatedAt)}</span>
                  <button disabled={busy} onClick={() => open(row, 'history')}>
                    Abrir como cópia
                    <Copy size={16} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </Overlay>
      )}
      {editing && (
        <Session
          key={editing.id}
          initial={editing}
          resources={resources}
          newSession={edit}
          onFinished={(row, blob) => {
            edit(undefined);
            setParams({ aba: 'meus' });
            setFilter('');
            view({ row, blob });
          }}
          close={() => edit(undefined)}
          refresh={refresh}
        />
      )}
      {preview && (
        <Preview
          blob={preview.blob}
          title={preview.row.title}
          noticeId={preview.row.noticeId}
          issuedAt={preview.row.updatedAt}
          final
          close={() => view(undefined)}
        />
      )}
    </div>
  );
}
