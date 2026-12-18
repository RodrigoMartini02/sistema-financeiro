import { documentGroup, documentGroups, type DocumentGroup } from '../../../api/src/domains';

export const documentTabs = [
  { id: 'proposta', label: 'Proposta de preços' },
  { id: 'habilitacao', label: 'Documentos de habilitação' },
  { id: 'declaracoes', label: 'Declarações' },
] as const;

export function activeDocumentTab(params: URLSearchParams): DocumentGroup {
  if (params.has('proposta')) return 'proposta';
  if (params.has('tipo')) return documentGroup(params.get('tipo'));
  return documentGroups.find(tab => params.get('aba') === tab) ?? 'proposta';
}

export function documentTabSearch(params: URLSearchParams, group: DocumentGroup) {
  const next = new URLSearchParams(params);
  for (const key of ['novo', 'editar', 'tipo', 'proposta', 'exigencia', 'nome', 'preparacao', 'anonimo',
    'oficial', 'arquivo', 'variaveis', 'cliente', 'pessoa', 'anexar', 'area', 'origem']) next.delete(key);
  next.set('aba', group);
  return next;
}

export function documentsOrigin(params: URLSearchParams) {
  return params.get('origem') === 'documentos'
    ? documentGroups.find(tab => params.get('aba') === tab) : undefined;
}

export function preparationReturn(params: URLSearchParams) {
  const id = Number(params.get('edital'));
  if (!params.has('preparacao') || !Number.isSafeInteger(id) || id <= 0) return '';
  const next = new URLSearchParams();
  const origin = documentsOrigin(params);
  if (origin) {
    next.set('origem', 'documentos');
    next.set('aba', origin);
  }
  const focus = params.get('exigencia');
  if (focus) next.set('foco', focus);
  return '/editais/' + id + '/preparacao' + (next.size ? '?' + next : '');
}

export function preparationLink(noticeId: number, area: DocumentGroup, proposal?: string) {
  const params = new URLSearchParams({ area, origem: 'documentos', aba: area });
  if (proposal) params.set('proposta', proposal);
  return '/editais/' + noticeId + '/preparacao?' + params;
}
