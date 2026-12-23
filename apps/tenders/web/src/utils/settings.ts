import { documentGroups } from '../../../api/src/domains';
import type { TendersPermissions } from './navigation';
export const settingsPages = [
  ['empresa', 'Empresa', 'viewCompany'],
  ['dependentes', 'Dependentes', 'manageVaultPeople'],
  ['tipos-documento', 'Tipos de documento', 'viewCompany'],
  ['modelos-documentos', 'Modelos de documentos', 'manageCompany'],
  ['timbrados', 'Timbrados', 'manageCompany'],
  ['regras-de-precificacao', 'Regras de precificação', 'manageCompany'],
  ['integracoes-ia', 'Integrações de IA', 'manageProposalAi'],
  ['assinatura', 'Assinatura', 'manageBilling'],
  ['contas', 'Contas habilitadas', 'manageEnabledAccounts'],
  ['coleta', 'Coleta', 'viewCollectionRuns'],
] as const;
export type SettingsPage = (typeof settingsPages)[number][0];
export function visibleSettingsItems(permissions: TendersPermissions) {
  const access = { ...permissions, viewCompany: permissions.viewCompany ?? permissions.manageCompany };
  return settingsPages
    .filter(([, , key]) => access[key])
    .map(([id, label]) => ({ id, label, path: '/configuracoes/' + id }));
}
export function legacyTarget(path: string, search: string, permissions: TendersPermissions) {
  const p = new URLSearchParams(search);
  const config = p.get('config'),
    tab = p.get('aba'),
    id = p.get('edital');
  const pages = visibleSettingsItems(permissions);
  const settings = (key: string) => pages.find((page) => page.id === key)?.path ?? pages[0]?.path ?? '/';
  let to = path;
  if (config === 'documentos-empresa' || path === '/configuracoes/documentos-empresa') {
    p.delete('config');
    p.set('aba', p.get('area') === 'declaracoes' ? 'declaracoes' : 'habilitacao');
    to = '/documentos';
  } else if (config === 'oportunidades' || (path === '/configuracoes/oportunidades' && config === null)) {
    p.delete('config');
    to = '/buscar';
  } else if (config !== null) {
    p.delete('config');
    if (config !== 'notificacoes')
      to = settings(
        ['usuarios', 'pessoas', 'dependentes'].includes(config)
          ? 'dependentes'
          : config === 'perfil'
            ? 'empresa'
            : config,
      );
  } else if (path === '/configuracoes') to = settings('assinatura');
  else if (path === '/admin/contas') to = settings('contas');
  else if (path === '/pessoas') to = settings('dependentes');
  else if (path === '/documentacao' || path === '/sancoes') {
    p.delete('aba');
    if (tab === 'pessoas') to = settings('dependentes');
    else if (tab !== 'cofre' && id && /^[1-9]\d*$/.test(id)) {
      to = '/documentos';
      p.set('aba', tab === 'declaracoes' || tab === 'proposta' ? tab : 'habilitacao');
    } else {
      to = '/documentos';
      const area = tab === 'declaracoes' || p.get('area') === 'declaracoes' ? 'declaracoes'
        : tab === 'proposta' || (!tab && path !== '/sancoes') ? 'proposta' : 'habilitacao';
      p.set('aba', area);
      if (path === '/sancoes' || tab === 'sancoes') p.set('area', 'sancoes');
    }
  } else if (path === '/documentos' && tab) {
    if (documentGroups.some(group => group === tab)) return null;
    p.delete('aba');
    if (tab === 'modelos') {
      if (id || p.has('proposta')) p.set('novo', '1');
      else to = settings('modelos-documentos');
    }
    if (tab === 'timbrados') to = settings('timbrados');
    if (tab === 'variaveis') p.set('variaveis', '1');
  } else return null;
  return { pathname: to, search: p.toString() };
}
