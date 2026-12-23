import { documentGroup, documentGroups, findDocumentType, type DocumentGroup } from '../../../api/src/domains';
import type { DocumentTypeInfo } from '../types';

export const documentTabs = [
  { id: 'proposta', label: 'Proposta de preços' },
  { id: 'habilitacao', label: 'Documentos de habilitação' },
  { id: 'declaracoes', label: 'Declarações' },
] as const;

/**
 * A aba aberta: a da proposta em edição, a do tipo pedido (pelo catálogo da conta; sem ele, a aba do endereço), a da
 * página pedida ou a do endereço.
 */
export function activeDocumentTab(params: URLSearchParams, types?: readonly DocumentTypeInfo[]): DocumentGroup {
  if (params.has('proposta')) return 'proposta';
  const fromAddress = documentGroups.find(tab => params.get('aba') === tab);
  const type = findDocumentType(types, params.get('tipo'));
  if (type) return documentGroup(type) ?? fromAddress ?? 'proposta';
  const page = documentGroups.find(tab => params.get('pagina') === tab);
  return page ?? fromAddress ?? 'proposta';
}

export function documentTabSearch(params: URLSearchParams, group: DocumentGroup) {
  const next = new URLSearchParams(params);
  for (const key of ['novo', 'editar', 'tipo', 'pagina', 'proposta', 'exigencia', 'nome', 'preparacao', 'anonimo',
    'oficial', 'arquivo', 'variaveis', 'cliente', 'pessoa', 'anexar', 'area', 'origem']) next.delete(key);
  next.set('aba', group);
  return next;
}

export function documentsOrigin(params: URLSearchParams) {
  return params.get('origem') === 'documentos'
    ? documentGroups.find(tab => params.get('aba') === tab) : undefined;
}

/** O endereço de Documentos com o edital selecionado, onde fica o painel de exigências. */
export function noticeDocumentsLink(noticeId: number, area: DocumentGroup = 'habilitacao', focus?: string) {
  const params = new URLSearchParams({ aba: area, edital: String(noticeId) });
  if (focus) params.set('foco', focus);
  return '/documentos?' + params;
}

/** O endereço de Tipos de documento com o nome e a página que a análise sugeriu, voltando para o edital. */
export function typeCreationLink(noticeId: number, name: string, page: string) {
  return '/configuracoes/tipos-documento?' + new URLSearchParams({ nome: name, pagina: page, edital: String(noticeId) });
}
