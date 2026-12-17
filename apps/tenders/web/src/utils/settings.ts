import type { TendersPermissions } from './navigation';
export const settingsPages = [
  ['empresa', 'Empresa', 'viewCompany'],
  ['dependentes', 'Dependentes', 'manageVaultPeople'],
  ['documentos-empresa', 'Documentos da empresa', 'viewCompany'],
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
  if (config === 'oportunidades' || (path === '/configuracoes/oportunidades' && config === null)) {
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
    else if (tab === 'cofre') to = settings('documentos-empresa');
    else if (id && /^[1-9]\d*$/.test(id)) {
      to = '/editais/' + id + '/preparacao';
      p.delete('edital');
      if (tab) p.set('area', tab);
    } else {
      to =
        tab === 'habilitacao' || tab === 'sancoes' || path === '/sancoes' || tab === 'declaracoes'
          ? settings('documentos-empresa')
          : '/acompanhamento';
      if (path === '/sancoes' || tab === 'sancoes') p.set('area', 'sancoes');
      if (tab === 'declaracoes') p.set('area', tab);
      if (tab === 'proposta') p.set('propostas', '1');
    }
  } else if (path === '/documentos' && tab) {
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
