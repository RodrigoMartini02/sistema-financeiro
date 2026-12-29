import { CustomerPicker } from '../CustomerPicker';
import { getAssociation, getCustomer } from '../../services/customers';
import { recipientBody } from './recipient';
import { useState } from 'react';
import { Dialog } from '@ui/components/dialog';
import { downloadPreparationFile } from '../PreparationFiles';
import { Link } from 'react-router-dom';
import {
  DOCUMENT_PAGE_NAMES, JOINT_DECLARATION_TYPE, documentGroup, findDocumentType, isDeclaration, isPersonalDocument, type DocumentGroup,
} from '../../../../api/src/domains';
import { useDocumentTypes } from '../../hooks/useDocumentTypes';
import { fresh, newWriting, openItem, type Item, type Summary } from './studio';
import { canSign } from './variables';
import type { DocumentPage, DocumentTypeInfo, VaultPerson } from '../../types';
import type { ProposalNoticeOption } from '../../../../api/src/services/proposalAnalysisTypes';

/** Os tipos ativos da conta numa página (ou em todas as que o editor emite, sem página). */
export function typesForPage(types: readonly DocumentTypeInfo[] | undefined, page?: DocumentPage | null) {
  return (types ?? []).filter((type) => !type.archived && (page ? type.page === page : type.page !== 'orcamento'));
}

export function DocumentOwner({
  people,
  value,
  onChange,
}: {
  people: VaultPerson[];
  value: string;
  onChange: (value: string) => void;
}) {
  const owners = people.filter(canSign);
  return (
    <label>
      Titular do documento no cofre
      <select required value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Selecione a pessoa</option>
        {owners.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
      </select>
      {!owners.length && <span>Cadastre um representante no cofre para vincular este documento pessoal.</span>}
    </label>
  );
}

export function NewDocument({
  account,
  group,
  people,
  params,
  modelsList,
  papers,
  defaultId,
  notices,
  close,
  create,
}: {
  account: number;
  group?: DocumentGroup;
  people: VaultPerson[];
  params: URLSearchParams;
  modelsList: Summary[];
  papers: Summary[];
  defaultId: string;
  notices: ProposalNoticeOption[];
  close: () => void;
  create: (item: Item) => void;
}) {
  const catalog = useDocumentTypes();
  const expected = params.get('tipo') ?? '';
  const expectedPage = (['proposta', 'habilitacao', 'declaracoes'] as const).find((page) => page === params.get('pagina'));
  const requirementId = params.get('exigencia') ?? undefined;
  const official = params.get('oficial');
  const original = params.get('arquivo');
  const anonymous = params.has('anonimo');
  const [title, setTitle] = useState(params.get('nome') ?? '');
  const [type, setType] = useState(expected);
  const [ownerId, setOwnerId] = useState('');
  const personal = isPersonalDocument(findDocumentType(catalog, type));
  const page = expectedPage ?? group;
  const pageOf = (id?: string | null) => findDocumentType(catalog, id)?.page;
  // A exigência aceita o tipo dela; sendo declaração, também a conjunta, que reúne várias.
  const forRequirement = !!expected && !!requirementId;
  const accepts = (id: string) => id === expected
    || (forRequirement && id === JOINT_DECLARATION_TYPE && isDeclaration(findDocumentType(catalog, expected)));
  // A conjunta não leva o nome de uma exigência só.
  const suggestedTitle = (id: string) =>
    (forRequirement && id === JOINT_DECLARATION_TYPE ? findDocumentType(catalog, id)?.name : params.get('nome')) ?? '';
  const [customerId, setCustomerId] = useState(params.get('cliente') ?? '');
  const [notice, setNotice] = useState(params.get('edital') ?? '');
  const [paper, setPaper] = useState(anonymous || official ? 'none' : '');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [source, setSource] = useState(() => {
    const matching = modelsList.filter((m) => m.documentType === expected);
    return expected && !official && !anonymous && matching.length === 1 ? matching[0].id : '';
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const options =
    official || anonymous
      ? []
      : [
          ...modelsList.map((t) => ({ id: t.id, name: t.title, type: t.documentType, page: pageOf(t.documentType) })),
        ].filter((o) => o.page !== 'orcamento' && (!expected || !o.type || accepts(o.type)) &&
          (!page || !o.page || o.page === page));
  const typeOptions = typesForPage(catalog).filter((t) =>
    forRequirement ? accepts(t.id) : t.id === type || !page || documentGroup(t) === page);
  function choose(id: string) {
    setSource(id);
    const model = options.find((m) => m.id === id);
    setTitle(model?.name ?? params.get('nome') ?? '');
    setType(model?.type || expected);
  }
  async function submit() {
    setBusy(true);
    try {
      const custom = source ? await openItem(source) : undefined;
      if (custom && custom.payload.kind !== 'template') throw Error('Modelo indisponível.');
      const content =
        custom?.payload.kind === 'template'
          ? custom.payload
          : newWriting('document', defaultId);
      const customer = notice ? (await getAssociation(Number(notice))).customer : customerId ? await getCustomer(customerId) : null;
      if (customer?.archived || (customerId && customerId !== customer?.id))
        throw Error('O cliente não corresponde ao edital. Confira o vínculo em Clientes.');
      const description = notices.find((n) => String(n.id) === notice)?.number;
      create(
        fresh(
          (
            (title.trim() || findDocumentType(catalog, type)?.name || 'Documento') +
            (description && !title.includes(description) ? ' — ' + description : '')
          ).slice(0, 150),
          {
            ...content,
            kind: 'document',
            anonymous,
            officialModel: official ?? undefined,
            documentType: type,
            noticeId: Number(notice) || null,
            body: (customer || notice) && !official ? recipientBody(content.body) : content.body,
            customerId: customer?.id,
            department: undefined,
            contactId: undefined,
            customerRevision: customer?.revision,
            values: Object.fromEntries(Object.entries(content.values).filter(([key]) => !key.startsWith('notice.') && !key.startsWith('customer.'))),
            proposalId: params.get('proposta') || null,
            proposalRevision: undefined,
            partnerId: null,
            representativeId: personal ? Number(ownerId) : null,
            requirementId,
            letterheadId: paper || content.letterheadId || defaultId,
            templateId: custom?.id,
            templateRevision: custom?.revision,
          },
        ),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível abrir o modelo.');
      setBusy(false);
    }
  }
  return (
    <Dialog portal centered open title={group === 'declaracoes' ? 'Nova declaração' : 'Novo documento'} size="sm" onClose={close}>
      <form
        className="ds grid gap-3 p-1"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {anonymous && (
          <p role="alert">O edital veda identificação. Comece sem timbrado e confira o texto antes de emitir.</p>
        )}
        {official && (
          <div role="alert">
            Modelo oficial obrigatório · {official}. Use o original como base. Arquivos Word podem ser importados no
            editor. Confira a formatação e os campos antes da emissão. Se o formato for obrigatório, preencha o original
            e use Anexar arquivo pronto, no menu da exigência.
            {original && /^[a-zA-Z0-9_-]+$/.test(original) && (
              <button
                type="button"
                onClick={() =>
                  void downloadPreparationFile('/notices/' + notice + '/files/' + original + '/download').catch(() =>
                    setError('Consulte os arquivos oficiais no edital.'),
                  )
                }
              >
                Baixar fonte oficial
              </button>
            )}
          </div>
        )}
        {!official && !anonymous && (
          <label>
            Modelo
            <input
              type="search"
              placeholder="Pesquisar modelos"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select aria-label="Modelo" value={source} onChange={(e) => choose(e.target.value)}>
              <option value="">Documento em branco</option>
              {options
                .filter((o) => o.id === source || o.name.toLowerCase().includes(search.toLowerCase()))
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        <label>
          Tipo de documento
          <select
            required
            disabled={forRequirement && typeOptions.length < 2}
            value={type}
            onChange={(e) => {
              if (title === suggestedTitle(type)) setTitle(suggestedTitle(e.target.value));
              setType(e.target.value);
            }}
          >
            <option value="">Selecione</option>
            {typeOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}{page ? '' : ' · ' + DOCUMENT_PAGE_NAMES[t.page]}
              </option>
            ))}
          </select>
          {catalog && !typeOptions.length && <span>
            Nenhum tipo {page ? 'em ' + DOCUMENT_PAGE_NAMES[page] : ''}. Crie em{' '}
            <Link to="/configuracoes/tipos-documento">Configurações → Tipos de documento</Link>.
          </span>}
        </label>
        {personal && <DocumentOwner people={people} value={ownerId} onChange={setOwnerId} />}
        <label>
          Nome do documento
          <input
            maxLength={150}
            value={title}
            placeholder={findDocumentType(catalog, type)?.name}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        {(!notice || customerId) && (
          <CustomerPicker account={account} id={customerId} onChange={setCustomerId} label="Cliente (opcional)" />
        )}
        <label>
          Edital {requirementId ? '' : '(opcional)'}
          {!requirementId && !params.has('proposta') && (
            <input
              type="search"
              placeholder="Número ou órgão"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          )}
          <select
            aria-label="Edital"
            disabled={!!requirementId || params.has('proposta')}
            value={notice}
            onChange={(e) => setNotice(e.target.value)}
          >
            <option value="">Sem edital</option>
            {notice && !notices.some((n) => String(n.id) === notice) && <option value={notice}>Edital {notice}</option>}
            {notices
              .filter(
                (n) =>
                  String(n.id) === notice ||
                  [n.number, n.agency].join(' ').toLowerCase().includes(filter.toLowerCase()),
              )
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.number ?? n.id} · {n.agency}
                </option>
              ))}
          </select>
        </label>
        <label>
          Timbrado
          <select disabled={anonymous} value={paper} onChange={(e) => setPaper(e.target.value)}>
            <option value="">Do modelo ou padrão da empresa</option>
            {papers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
            <option value="company">Identidade da empresa</option>
            <option value="none">Sem timbrado</option>
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={close}>
            Cancelar
          </button>
          <button className="primary" disabled={busy}>
            Criar documento
          </button>
        </div>
      </form>
    </Dialog>
  );
}
