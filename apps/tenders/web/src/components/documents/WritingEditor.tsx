import { recipientBody } from './recipient';
import { CustomerFields } from './CustomerFields';
import { customerKeys, getAssociation, getCustomer } from '../../services/customers';
import { DOCUMENT_PAGE_NAMES, findDocumentType, isPersonalDocument } from '../../../../api/src/domains';
import { useDocumentTypes } from '../../hooks/useDocumentTypes';
import { FieldLibrary } from './FieldLibrary';
import { DocumentOwner } from './NewDocument';
import { Overlay } from './Session';
import { useRef, useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEditor } from '@tiptap/react';
import { ChevronDown, Eye, Plus, Search } from 'lucide-react';
import { fetchNotice } from '../../services/noticesService';
import { fetchProposalDraft, fetchProposalDrafts, fetchProposalNotices } from '../../services/proposalDraftService';
import { cleanHtml, editorBody, extensions } from './extensions';
import { Toolbar } from './Toolbar';
import { Pages, type PagesHandle } from './Pages';
import { ParagraphPanel } from './ParagraphPanel';
import { capture } from './capture';
import { NumberField } from './Paper';
import { token } from './models';
import { groups, inspect, isPartner, previewContext, resolveFields, showRepresentative, tables } from './variables';
import { companyPaper, imageKey, message, noPaper, openItem, readImage, type StudioWriting } from './studio';
import type { Resources } from './Session';
import { createPdf } from './print';
import { Preview } from './Preview';
import { TENDERS_APP_BASE } from '../../utils/modulePaths';

type Props = {
  writing: StudioWriting;
  status: string;
  resources: Resources;
  title: string;
  change: (model: StudioWriting) => void;
  notify: (s: string) => void;
  finish: (data: string, blob: Blob) => Promise<void>;
};
const panels = ['Dados', 'Variáveis', 'Parágrafo', 'Página'] as const;
export function WritingEditor({ writing: w, resources, status, title, change, notify, finish }: Props) {
  const { account, company, people, settings, items, logo } = resources;
  const [panel, setPanel] = useState<(typeof panels)[number]>(resources.showVariables ? 'Variáveis' : 'Dados');
  const [manage, setManage] = useState(false);
  const [search, setSearch] = useState('');
  const [pdf, setPdf] = useState<Blob>();
  const [making, make] = useState(false);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const pages = useRef<PagesHandle>(null);
  const [marks, showMarks] = useState(false);
  const [simulate, examples] = useState(false);
  const client = useQueryClient();
  const custom = items.filter((i) => i.kind === 'letterhead');
  const template = w.kind === 'template';
  const catalog = useDocumentTypes();
  const personal = !template && isPersonalDocument(findDocumentType(catalog, w.documentType));
  // Modelos podem ser de orçamento (usados no Comercial); documentos do editor, só das três abas de Documentos.
  const typeOptions = (catalog ?? []).filter((t) => t.id === w.documentType || (!t.archived && (template || t.page !== 'orcamento')));
  const needsOwner = personal && !w.representativeId && !w.partnerId;
  const editor = useEditor({
    extensions,
    content: template && !w.officialModel ? recipientBody(w.body) : w.body,
    editorProps: {
      attributes: { 'aria-label': 'Texto do documento', role: 'textbox' },
      transformPastedHTML: cleanHtml,
    },
    onUpdate: ({ editor }) => change({ ...w, body: editorBody(editor.getJSON()) }),
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
  });
  useEffect(() => {
    setActions(document.getElementById('studio-preview-action'));
  }, []);
  const patch = (changes: Partial<StudioWriting>) => change({ ...w, ...changes });
  const notices = useQuery({
    queryKey: ['documentNotices', account],
    queryFn: ({ signal }) => fetchProposalNotices(signal),
  });
  const proposals = useQuery({
    queryKey: ['documentProposals', account],
    queryFn: ({ signal }) => fetchProposalDrafts(signal),
  });
  // A seleção de teste não passa por change() nem pelo salvamento automático.
  const [sample, setSample] = useState<Partial<StudioWriting>>({});
  const target = useMemo(
    () =>
      template
        ? {
            ...w,
            ...sample,
            values: {
              ...Object.fromEntries(
                Object.entries(w.values).filter(([key]) => !key.startsWith('notice.') && !key.startsWith('customer.')),
              ),
              ...sample.values,
            },
          }
        : w,
    [template, w, sample],
  );
  const updateTarget = (changes: Partial<StudioWriting>) => {
    if (template) setSample((old) => ({ ...old, ...changes }));
    else patch(changes);
  };
  const association = useQuery({
    queryKey: [...customerKeys(account), 'link', target.noticeId],
    enabled: !!target.noticeId,
    refetchOnWindowFocus: 'always',
    queryFn: ({ signal }) => getAssociation(target.noticeId!, signal),
  });
  const direct = useQuery({
    queryKey: [...customerKeys(account), 'detail', target.customerId],
    enabled: !target.noticeId && !!target.customerId,
    refetchOnWindowFocus: 'always',
    queryFn: ({ signal }) => getCustomer(target.customerId!, signal),
  });
  const customer = target.noticeId ? (association.data?.customer ?? undefined) : direct.data;
  const inconsistent =
    customer?.archived ||
    (target.noticeId && target.customerId && association.data && target.customerId !== customer?.id);
  const notice = useQuery({
    queryKey: ['documentNotice', account, target.noticeId],
    enabled: !!target.noticeId,
    queryFn: () => fetchNotice(target.noticeId!),
  });
  const proposal = useQuery({
    queryKey: ['documentProposal', account, w.proposalId],
    enabled: !!w.proposalId,
    refetchOnMount: 'always',
    queryFn: ({ signal }) => fetchProposalDraft(w.proposalId!, signal),
  });
  const selected = useQuery({
    queryKey: ['documentPaper', account, w.letterheadId],
    enabled: !['none', 'company'].includes(w.letterheadId),
    queryFn: () => openItem(w.letterheadId),
  });
  const paper = useMemo(
    () =>
      w.letterheadId === 'company'
        ? companyPaper(logo)
        : selected.data?.payload.kind === 'letterhead'
          ? selected.data.payload.paper
          : noPaper,
    [w.letterheadId, logo, selected.data],
  );
  const source = useMemo(
    () => resolveFields(settings, company, people, target, notice.data, proposal.data, customer),
    [settings, company, people, target, notice.data, proposal.data, customer],
  );
  const check = inspect(template && !w.officialModel ? recipientBody(w.body) : w.body, paper, source, w.layout);
  const context = useMemo(
    () => previewContext(source, check.missing, template && simulate),
    [source, paper, simulate, template],
  );
  const draft = template && check.missing.length > 0;
  const errors = [
    association.error,
    direct.error,
    selected.error,
    notice.error,
    proposal.error,
    proposals.error,
    notices.error,
  ].filter(Boolean);
  const loading =
    association.isLoading || direct.isLoading || selected.isLoading || notice.isLoading || proposal.isLoading;
  const automatic = useMemo(
    () => resolveFields(settings, company, people, { ...target, values: {} }, notice.data, proposal.data, customer).values,
    [settings, company, people, target, notice.data, proposal.data, customer],
  );
  const fields = source.fields.filter(
    (f) =>
      check.used.includes(f.key) &&
      !tables.includes(f.key) &&
      !(w.proposalId && ['proposal.total', 'proposal.words'].includes(f.key)) &&
      !['signer', 'partner'].includes(f.key.split('.')[0]) &&
      !f.key.startsWith('date.') &&
      !f.key.startsWith('customer.') &&
      !(f.key.startsWith('notice.') && (template || automatic[f.key])) &&
      (!source.values[f.key] || f.key in w.values || f.key.startsWith('custom.') || f.key.startsWith('extra.')),
  );
  const layout = w.layout;
  const normalized = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  async function preview(word = false) {
    if (!w.documentType) {
      setPanel('Dados');
      return notify('Escolha o tipo documental.');
    }
    if (needsOwner) {
      setPanel('Dados');
      return notify('Vincule o documento pessoal ao titular no cofre.');
    }
    if (inconsistent || association.error || direct.error) {
      setPanel('Dados');
      return notify('Confira o cliente e o vínculo do edital antes de emitir.');
    }
    if (!template && (customer || proposal.data))
      patch({
        customerId: customer?.id,
        customerRevision: customer?.revision,
        proposalRevision: proposal.data?.revision,
      });
    if (check.invalid.length || (!template && check.missing.length)) {
      setPanel('Dados');
      const missing = check.missing.map((k) => context.fields.find((f) => f.key === k)?.label ?? k).join(', ');
      notify(check.invalid[0] ?? 'Preencha ou remova os campos obrigatórios — ' + missing);
      return;
    }
    if (!title.trim() || !editor || editor.isEmpty) return notify('Informe um título e escreva o conteúdo.');
    make(true);
    try {
      const images: Record<string, string> = {};
      for (const hash of check.images) {
        images[hash] = await client.fetchQuery({
          queryKey: imageKey(account, hash),
          queryFn: () => readImage(hash),
          staleTime: 300000,
        });
      }
      const view = await pages.current!.prepare();
      const job = {
        writing: w,
        paper,
        context,
        images,
        draft,
        pages: capture(view.host, view.count, view.areas),
        areas: view.areas,
      };
      if (word) {
        const { downloadWord } = await import('./word');
        await downloadWord(job, title);
        return;
      }
      const blob = await createPdf(job);
      if (blob.size > 10485760) throw Error('O PDF ultrapassa 10 MB. Reduza o tamanho das imagens.');
      notify('');
      setPdf(blob);
    } catch (e) {
      notify(message(e));
    } finally {
      make(false);
    }
  }
  function chooseCustomer(id?: string) {
    updateTarget({
      customerId: id,
      customerRevision: undefined,
      department: undefined,
      contactId: undefined,
      noticeId: null,
      proposalId: null,
      proposalRevision: undefined,
      values: template ? {} : clearReferences(),
    });
  }
  function selectNotice(id: number | null) {
    if (template) {
      updateTarget({
        noticeId: id,
        customerId: id ? undefined : customer?.id,
        department: undefined,
        contactId: undefined,
        values: {},
      });
      return;
    }
    const matches = proposals.data?.filter((p) => p.noticeId === id) ?? [];
    const only = matches.length === 1 && id && !matches[0].adaptationId ? matches[0].id : null;
    patch({
      noticeId: id,
      customerId: id ? undefined : customer?.id,
      customerRevision: undefined,
      department: undefined,
      contactId: undefined,
      proposalId: only,
      proposalRevision: undefined,
      representativeId: personal ? w.representativeId : null,
      values: clearReferences(),
    });
  }
  function clearReferences() {
    return Object.fromEntries(
      Object.entries(w.values).filter(
        ([k]) => !k.startsWith('notice.') && !k.startsWith('customer.') && !k.startsWith('proposal.'),
      ),
    );
  }
  if (!editor) return <p>Abrindo editor…</p>;
  return (
    <>
      {actions &&
        createPortal(
          <>
            <button
              disabled={making || loading || !!selected.error || !!notice.error || !!proposal.error}
              onClick={() => void preview(true)}
            >
              Baixar Word
            </button>
            <button
              className="primary"
              disabled={making || loading || !!selected.error || !!notice.error || !!proposal.error}
              onClick={() => void preview()}
            >
              <Eye size={16} />
              {making ? 'Gerando…' : 'Prévia em PDF'}
            </button>
          </>,
          actions,
        )}
      <div className="ds-session" inert={making}>
        <Toolbar
          editor={editor}
          notify={notify}
          layout={layout}
          marks={marks}
          toggleMarks={() => showMarks(!marks)}
          update={(layout) => patch({ layout })}
        />
        <div className="ds-work">
          <Pages {...{ editor, layout, paper, account, context, status, marks }} handle={pages} />
          <aside className="ds-side">
            <div className="ds-switch">
              {panels.map((p) => (
                <button key={p} aria-pressed={p === panel} onClick={() => setPanel(p)}>
                  {p}
                </button>
              ))}
            </div>
            {errors.map((e, i) => (
              <p key={i} role="alert" className="ds-alert">
                {message(e)}
              </p>
            ))}
            {draft && (
              <>
                <p role="status">
                  Rascunho com {check.missing.length}{' '}
                  {check.missing.length === 1 ? 'campo pendente' : 'campos pendentes'}. A simulação não é salva.
                </p>
                <label className="ds-check">
                  <input type="checkbox" checked={simulate} onChange={(e) => examples(e.target.checked)} />
                  Usar dados de exemplo
                </label>
              </>
            )}
            {panel === 'Parágrafo' && (
              <ParagraphPanel
                editor={editor}
                layout={layout}
                showSigner={showRepresentative(layout, source)}
                update={(layout) => patch({ layout })}
              />
            )}
            {panel === 'Dados' && (
              <>
                {w.anonymous && (
                  <p role="alert">Este documento deve ser anônimo. Revise também o texto e o nome do arquivo.</p>
                )}
                {w.officialModel && (
                  <p role="alert">Preserve a estrutura de {w.officialModel} e confira o original antes de emitir.</p>
                )}
                <label>
                  Tipo de documento
                  <select
                    disabled={!!w.requirementId && !!w.documentType}
                    value={w.documentType ?? ''}
                    onChange={(e) => {
                      const next = findDocumentType(catalog, e.target.value);
                      patch({
                        documentType: next?.id,
                        representativeId: personal && !isPersonalDocument(next) ? null : w.representativeId,
                      });
                    }}
                  >
                    <option value="">Selecione o tipo</option>
                    {typeOptions.map((t) => (
                      <option value={t.id} key={t.id}>
                        {t.name} · {DOCUMENT_PAGE_NAMES[t.page]}{t.archived ? ' (arquivado)' : ''}
                      </option>
                    ))}
                  </select>
                  <span>
                    {template ? 'Obrigatório: define em que página o modelo aparece. ' : ''}
                    Novos tipos se criam em <a href={TENDERS_APP_BASE + '/configuracoes/tipos-documento'} target="_blank" rel="noopener noreferrer">
                      Configurações → Tipos de documento</a>.
                  </span>
                </label>
                {needsOwner && (
                  <DocumentOwner people={people} value="" onChange={(id) => patch({ representativeId: Number(id) || null })} />
                )}
                <label>
                  Timbrado
                  <select
                    disabled={w.anonymous}
                    value={w.letterheadId}
                    onChange={(e) => patch({ letterheadId: e.target.value })}
                  >
                    <option value="company">Padrão da empresa</option>
                    {custom.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.title}
                      </option>
                    ))}
                    <option value="none">Sem timbrado</option>
                  </select>
                </label>
                <CustomerFields
                  key={customer?.id}
                  account={account}
                  model={target}
                  customer={customer}
                  onCustomer={chooseCustomer}
                  onNotice={selectNotice}
                  onDetails={(details) =>
                    updateTarget({ ...details, customerId: customer?.id, customerRevision: customer?.revision })
                  }
                />
                {customer && !target.requirementId && (
                  <button type="button" onClick={() => chooseCustomer()}>
                    Trocar cliente ou edital
                  </button>
                )}
                {inconsistent && (
                  <p role="alert">
                    Cliente arquivado ou vínculo alterado. Confira a seleção.
                    <button type="button" onClick={() => target.noticeId ? selectNotice(target.noticeId) : chooseCustomer()}>
                      Atualizar vínculo
                    </button>
                  </p>
                )}
                {!customer && (
                  <>
                    <label>
                      {template ? 'Edital para prévia' : 'Edital'}
                      <select
                        disabled={!!w.requirementId}
                        value={target.noticeId ?? ''}
                        onChange={(e) => selectNotice(Number(e.target.value) || null)}
                      >
                        <option value="">Selecionar edital</option>
                        {target.noticeId && !notices.data?.some((n) => n.id === target.noticeId) && (
                          <option value={target.noticeId}>{notice.data?.purchaseNumber ?? target.noticeId}</option>
                        )}
                        {notices.data?.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.number} · {n.agency}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                {!template && (
                  <>
                    <label>
                      Proposta
                      <select
                        value={w.proposalId ?? ''}
                        onChange={(e) => {
                          const id = e.target.value;
                          const source = proposals.data?.find((p) => p.id === id || p.adaptationId === id);
                          patch({
                            proposalId: id || null,
                            proposalRevision: undefined,
                            noticeId: source?.noticeId ?? w.noticeId,
                            ...(source?.noticeId && source.noticeId !== w.noticeId
                              ? {
                                  customerId: undefined,
                                  customerRevision: undefined,
                                  contactId: undefined,
                                  department: undefined,
                                }
                              : {}),
                            representativeId: personal ? w.representativeId : null,
                            values: clearReferences(),
                          });
                        }}
                      >
                        <option value="">Selecionar proposta</option>
                        {proposals.data
                          ?.filter((p) => !w.noticeId || p.noticeId === w.noticeId)
                          .flatMap((p) => [
                            <option key={p.id} value={p.id}>
                              {p.title}
                            </option>,
                            p.adaptationId && (
                              <option key={p.adaptationId} value={p.adaptationId}>
                                {p.title} · Readequada
                              </option>
                            ),
                          ])}
                      </select>
                    </label>
                  </>
                )}
                {check.used.some((k) => k.startsWith('partner.') && k !== 'partner.list') && (
                  <label>
                    Sócio
                    <select
                      value={target.partnerId ?? ''}
                      onChange={(e) => updateTarget({ partnerId: Number(e.target.value) || null })}
                    >
                      <option value="">Selecionar sócio</option>
                      {people.filter(isPartner).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {template && (
                  <p>
                    Use variáveis para os dados que mudam a cada documento. Os vínculos usados na prévia serão limpos ao
                    criar uma cópia para emissão.
                  </p>
                )}
                <hr />
                <strong>
                  {loading
                    ? 'Buscando dados…'
                    : check.missing.length
                      ? check.missing.length + ' campos a preencher'
                      : 'Campos obrigatórios preenchidos'}
                </strong>
                {check.missing.includes('proposal.items') && (
                  <p>Escolha uma proposta com descrição, quantidade e preço em todos os itens.</p>
                )}
                {fields.map((f) => (
                  <label key={f.key}>
                    {f.label}
                    {f.required ? ' *' : ''}
                    <textarea
                      rows={f.key === 'extra.statement' ? 4 : 2}
                      maxLength={4000}
                      value={
                        source.values[f.key] && !(f.key in w.values) ? source.values[f.key] : (w.values[f.key] ?? '')
                      }
                      onChange={(e) => patch({ values: { ...w.values, [f.key]: e.target.value } })}
                    />
                  </label>
                ))}
                <details>
                  <summary className="tenders-disclosure">Conferir valores preenchidos</summary>
                  {check.used
                    .filter((k) => source.values[k])
                    .map((k) => (
                      <p key={k}>
                        <b>{context.fields.find((f) => f.key === k)?.label}</b>
                        <br />
                        {source.values[k]}
                      </p>
                    ))}
                </details>
              </>
            )}
            {panel === 'Variáveis' && (
              <button type="button" onClick={() => setManage(true)}>
                Gerenciar variáveis personalizadas
              </button>
            )}
            {panel === 'Variáveis' && (
              <>
                <label className="ds-search">
                  <Search size={16} />
                  <input placeholder="Buscar variável" value={search} onChange={(e) => setSearch(e.target.value)} />
                </label>
                {!context.fields.some((f) =>
                  normalized(groups[f.key.split('.')[0]] + ' ' + f.label).includes(normalized(search)),
                ) && <p>Nenhuma variável encontrada.</p>}
                {Object.entries(groups).map(([id, group]) => {
                  const entries = context.fields.filter(
                    (f) => f.key.startsWith(id + '.') && normalized(group + ' ' + f.label).includes(normalized(search)),
                  );
                  return entries.length ? (
                    <details className="ds-group" key={id + !!search} open={!!search || id === 'company'}>
                      <summary>
                        {group}
                        <ChevronDown size={15} />
                      </summary>
                      {entries.map((f) => (
                        <button
                          key={f.key}
                          title={source.values[f.key] || f.label}
                          onClick={() => {
                            editor.chain().focus().insertContent(token(f.key, f.label)).run();
                          }}
                        >
                          {f.label}
                          <Plus size={14} />
                        </button>
                      ))}
                    </details>
                  ) : null;
                })}
              </>
            )}
            {panel === 'Página' && (
              <>
                <h3>Margens em milímetros</h3>
                <div className="ds-pair">
                  {(['top', 'bottom', 'left', 'right'] as const).map((k, i) => (
                    <NumberField
                      key={k}
                      label={['Superior', 'Inferior', 'Esquerda', 'Direita'][i]}
                      value={layout[k]}
                      min={8}
                      max={75}
                      change={(v) => patch({ layout: { ...layout, [k]: v } })}
                    />
                  ))}
                </div>
                <h3>Espaçamento</h3>
                <NumberField
                  label="Entrelinhas"
                  min={1}
                  max={2.5}
                  step={0.1}
                  value={layout.spacing}
                  change={(spacing) => patch({ layout: { ...layout, spacing } })}
                />
                <NumberField
                  label="Após o parágrafo (pt)"
                  min={0}
                  max={40}
                  value={layout.after}
                  change={(after) => patch({ layout: { ...layout, after } })}
                />
                <NumberField
                  label="Distância mínima do timbrado (mm)"
                  min={0}
                  max={30}
                  value={layout.safety ?? 3}
                  change={(safety) => patch({ layout: { ...layout, safety } })}
                />
                <label className="ds-check">
                  <input
                    type="checkbox"
                    checked={layout.repeatHeader !== false}
                    onChange={(e) => patch({ layout: { ...layout, repeatHeader: e.target.checked } })}
                  />
                  Repetir cabeçalhos das tabelas
                </label>
              </>
            )}
          </aside>
        </div>
      </div>
      {manage && (
        <Overlay label="Variáveis personalizadas" close={() => setManage(false)}>
          <header className="ds-bar">
            <button onClick={() => setManage(false)}>Voltar ao editor</button>
          </header>
          <div className="ds-proof">
            <FieldLibrary
              settings={settings}
              save={async (value) => {
                await resources.saveSettings(value);
                setManage(false);
              }}
            />
          </div>
        </Overlay>
      )}
      {pdf && (
        <Preview
          blob={pdf}
          title={title}
          close={() => setPdf(undefined)}
          draft={draft}
          finish={template || check.missing.length || check.invalid.length ? undefined : finish}
        />
      )}
    </>
  );
}
