import { DOCUMENT_TYPES } from '../../../../api/src/domains';
import { FieldLibrary } from './FieldLibrary';
import { Overlay } from './Session';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EditorContent, useEditor } from '@tiptap/react';
import { ChevronDown, Eye, Plus, Search } from 'lucide-react';
import { fetchNotice } from '../../services/noticesService';
import { fetchProposalDraft, fetchProposalDrafts, fetchProposalNotices } from '../../services/proposalDraftService';
import { cleanHtml, editorBody, extensions } from './extensions';
import { Toolbar } from './Toolbar';
import { Canvas, NumberField, Paper } from './Paper';
import { token } from './models';
import { canSign, groups, inspect, isPartner, resolveFields, tables } from './variables';
import { companyPaper, imageKey, message, noPaper, openItem, readImage, type StudioWriting } from './studio';
import type { Resources } from './Session';
import { createPdf } from './print';
import { Preview } from './Preview';

type Props = {
  writing: StudioWriting;
  resources: Resources;
  title: string;
  change: (model: StudioWriting) => void;
  notify: (s: string) => void;
  finish: (data: string, blob: Blob) => Promise<void>;
};
const panels = ['Dados', 'Variáveis', 'Página'] as const;
export function WritingEditor({ writing: w, resources, title, change, notify, finish }: Props) {
  const { account, company, people, settings, items, logo } = resources;
  const [panel, setPanel] = useState<(typeof panels)[number]>(resources.showVariables ? 'Variáveis' : 'Dados');
  const [manage, setManage] = useState(false);
  const [search, setSearch] = useState('');
  const [pdf, setPdf] = useState<Blob>();
  const [making, make] = useState(false);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const client = useQueryClient();
  const custom = items.filter((i) => i.kind === 'letterhead');
  const template = w.kind === 'template';
  const editor = useEditor({
    extensions,
    content: w.body,
    editorProps: {
      attributes: { 'aria-label': 'Texto do documento', role: 'textbox' },
      transformPastedHTML: cleanHtml,
    },
    onUpdate: ({ editor }) => change({ ...w, body: editorBody(editor.getJSON()) }),
    onCreate: () => setActions(document.getElementById('studio-preview-action')),
    shouldRerenderOnTransaction: false,
  });
  const patch = (changes: Partial<StudioWriting>) => change({ ...w, ...changes });
  const notices = useQuery({
    queryKey: ['documentNotices', account],
    queryFn: ({ signal }) => fetchProposalNotices(signal),
  });
  const proposals = useQuery({
    queryKey: ['documentProposals', account],
    queryFn: ({ signal }) => fetchProposalDrafts(signal),
  });
  const notice = useQuery({
    queryKey: ['documentNotice', account, w.noticeId],
    enabled: !!w.noticeId,
    queryFn: () => fetchNotice(w.noticeId!),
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
  const paper =
    w.letterheadId === 'company'
      ? companyPaper(logo)
      : selected.data?.payload.kind === 'letterhead'
        ? selected.data.payload.paper
        : noPaper;
  const context = resolveFields(settings, company, people, w, notice.data, proposal.data);
  const check = inspect(w.body, paper, context);
  const errors = [selected.error, notice.error, proposal.error, proposals.error, notices.error].filter(Boolean);
  const loading = selected.isLoading || notice.isLoading || proposal.isLoading;
  const fields = context.fields.filter(
    (f) =>
      check.used.includes(f.key) &&
      !tables.includes(f.key) &&
      !(w.proposalId && ['proposal.total', 'proposal.words'].includes(f.key)) &&
      !['signer', 'partner'].includes(f.key.split('.')[0]) &&
      !f.key.startsWith('date.') &&
      (!context.values[f.key] || f.key in w.values || f.key.startsWith('custom.') || f.key.startsWith('extra.')),
  );
  const layout = w.layout;
  const normalized = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  async function preview() {
    if (!w.documentType) {
      setPanel('Dados');
      return notify('Escolha o tipo documental.');
    }
    if (w.proposalId && proposal.data) patch({ proposalRevision: proposal.data.revision });
    if (check.invalid.length || check.missing.length) {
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
      const blob = await createPdf({ writing: w, paper, context, images });
      if (blob.size > 10485760) throw Error('O PDF ultrapassa 10 MB. Reduza o tamanho das imagens.');
      notify('');
      setPdf(blob);
    } catch (e) {
      notify(message(e));
    } finally {
      make(false);
    }
  }
  function selectNotice(id: number | null) {
    const matches = proposals.data?.filter((p) => p.noticeId === id) ?? [];
    const only = matches.length === 1 && id && !matches[0].adaptationId ? matches[0].id : null;
    patch({
      noticeId: id,
      proposalId: only,
      proposalRevision: undefined,
      representativeId: null,
      values: clearReferences(),
    });
  }
  function clearReferences() {
    return Object.fromEntries(
      Object.entries(w.values).filter(([k]) => !k.startsWith('notice.') && !k.startsWith('proposal.')),
    );
  }
  const signerId = w.representativeId ?? proposal.data?.representativeId ?? null;
  if (!editor) return <p>Abrindo editor…</p>;
  return (
    <>
      {actions &&
        createPortal(
          <button
            className="primary"
            disabled={making || loading || !!selected.error || !!notice.error || !!proposal.error}
            onClick={() => void preview()}
          >
            <Eye size={16} />
            {making ? 'Gerando…' : 'Prévia em PDF'}
          </button>,
          actions,
        )}
      <div className="ds-session" inert={making}>
        <Toolbar editor={editor} notify={notify} />
        <div className="ds-work">
          <Canvas>
            <Paper {...{ account, paper, context }}>
              <div
                style={
                  {
                    padding: [layout.top, layout.right, layout.bottom, layout.left].map((v) => v + 'mm').join(' '),
                    lineHeight: layout.spacing,
                    '--ds-after': layout.after + 'pt',
                  } as React.CSSProperties
                }
                className="ds-text"
              >
                <EditorContent editor={editor} />
              </div>
            </Paper>
          </Canvas>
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
                    onChange={(e) => patch({ documentType: e.target.value || undefined })}
                  >
                    <option value="">Selecione o tipo</option>
                    {DOCUMENT_TYPES.filter((t) => !t.legacy || t.id === w.documentType).map((t) => (
                      <option value={t.id} key={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                {w.documentType?.startsWith('OUTRO_') && (
                  <label>
                    Tipo personalizado
                    <input
                      maxLength={100}
                      value={w.customType ?? ''}
                      placeholder="Informe o tipo para conferência"
                      onChange={(e) => patch({ customType: e.target.value || undefined })}
                    />
                  </label>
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
                {!template && (
                  <>
                    <label>
                      Edital
                      <select
                        disabled={!!w.requirementId}
                        value={w.noticeId ?? ''}
                        onChange={(e) => selectNotice(Number(e.target.value) || null)}
                      >
                        <option value="">Selecionar edital</option>
                        {w.noticeId && !notices.data?.some((n) => n.id === w.noticeId) && (
                          <option value={w.noticeId}>{notice.data?.purchaseNumber ?? w.noticeId}</option>
                        )}
                        {notices.data?.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.number} · {n.agency}
                          </option>
                        ))}
                      </select>
                    </label>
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
                            representativeId: null,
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
                <label>
                  Quem assina
                  <select
                    value={signerId ?? ''}
                    onChange={(e) => patch({ representativeId: Number(e.target.value) || null })}
                  >
                    <option value="" disabled={!!proposal.data?.representativeId}>
                      Selecionar representante
                    </option>
                    {people.filter(canSign).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                {check.used.some((k) => k.startsWith('partner.') && k !== 'partner.list') && (
                  <label>
                    Sócio
                    <select
                      value={w.partnerId ?? ''}
                      onChange={(e) => patch({ partnerId: Number(e.target.value) || null })}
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
                        context.values[f.key] && !(f.key in w.values) ? context.values[f.key] : (w.values[f.key] ?? '')
                      }
                      onChange={(e) => patch({ values: { ...w.values, [f.key]: e.target.value } })}
                    />
                  </label>
                ))}
                <details>
                  <summary>Conferir valores preenchidos</summary>
                  {check.used
                    .filter((k) => context.values[k])
                    .map((k) => (
                      <p key={k}>
                        <b>{context.fields.find((f) => f.key === k)?.label}</b>
                        <br />
                        {context.values[k]}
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
                          title={context.values[f.key] || f.label}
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
                <p>A folha de edição é contínua. Confira as páginas e o timbrado na prévia do PDF.</p>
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
          finish={template ? undefined : finish}
          noticeId={w.noticeId}
        />
      )}
    </>
  );
}
