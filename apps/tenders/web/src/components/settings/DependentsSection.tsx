import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Input, Select } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { onlyDigits } from '@ui/utils/brazilDocuments';
import { isCompanyPartnerRole, partnerNameKey } from '../../../../api/src/domains';
import { useDomainLists } from '../../hooks/useDomainLists';
import { useTeam } from '../../hooks/useTeam';
import { useVaultPeople } from '../../hooks/useVault';
import { formatIsoDate, getBrasiliaTodayIso } from '../../utils/dates';
import { fullName } from '../../utils/teamMembers';
import { personRolesText } from '../../utils/vault';
import { CompactTable } from '../ListView';
import { LoadError, LoadingBlock } from '../LoadStates';
import { PersonFormDialog, type PersonFormTarget } from '../PersonFormDialog';
import { UserAvatar } from './UserAvatar';

interface DependentRow extends PersonFormTarget {
  key: string;
  name: string;
  email: string;
  photoUrl: string | null;
}

export function DependentsSection({ accountId, canManageTeam }: { accountId: number; canManageTeam: boolean }) {
  const team = useTeam();
  const lists = useDomainLists();
  const people = useVaultPeople(true);
  const [target, setTarget] = useState<PersonFormTarget | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [savedPersonId, setSavedPersonId] = useState<number>();
  const [warning, setWarning] = useState<string | null>(null);

  if (team.isPending || people.isPending || lists.isPending) return <LoadingBlock label="Carregando os dependentes…" />;
  if (!team.data) return <LoadError message={team.error?.message ?? 'Não foi possível carregar a equipe.'}
    retrying={team.isFetching} onRetry={() => void team.refetch()} />;
  if (!people.data) return <LoadError message={people.error?.message ?? 'Não foi possível carregar as fichas.'}
    retrying={people.isFetching} onRetry={() => void people.refetch()} />;
  if (!lists.data) return <LoadError message={lists.error?.message ?? 'Não foi possível carregar o cadastro.'}
    retrying={lists.isFetching} onRetry={() => void lists.refetch()} />;

  const profiles = people.data.items;
  const byUser = new Map(profiles.flatMap((person) => person.userId == null ? [] : [[person.userId, person] as const]));
  const byUnlinkedCpf = new Map(profiles.filter((person) => person.userId == null).map((person) => [person.cpf, person]));
  const attached = new Set<number>();

  function rowForUser(user: NonNullable<PersonFormTarget['user']>, photoUrl: string | null): DependentRow {
    const person = byUser.get(user.id) ?? byUnlinkedCpf.get(user.cpf);
    if (person) {
      attached.add(person.id);
      byUnlinkedCpf.delete(person.cpf);
    }
    return {
      key: 'user-' + user.id, person, user: { ...user, photoUrl }, name: user.name || person?.name || '', email: user.email, photoUrl,
    };
  }

  const rows = team.data.map((member) => {
    const document = onlyDigits(member.document ?? '');
    return rowForUser({
      id: member.userId, name: fullName(member), cpf: document.length === 11 ? document : '',
      email: member.email, phone: member.phone ?? '', owner: member.isOwner,
      hasAccess: member.isOwner ? undefined : member.hasAccess,
    }, member.photoUrl);
  });
  rows.push(...profiles
    .filter((person) => !attached.has(person.id) && person.roles.some((role) => !isCompanyPartnerRole(role)))
    .map((person) => ({
      key: 'person-' + person.id, person, name: person.name, email: person.email ?? '', photoUrl: null,
    })));
  const today = getBrasiliaTodayIso();
  const hasAccess = (row: DependentRow) => Boolean(row.user?.owner || row.user?.hasAccess);
  const expired = (row: DependentRow) => Boolean(row.person?.powerOfAttorneyValidUntil && row.person.powerOfAttorneyValidUntil < today);
  const roles = lists.data.personRoles;
  const visibleRows = rows.filter(row => {
    const searchable = [row.name, row.email, row.person ? personRolesText(row.person.roles, roles) : 'Equipe'].join(' ');
    if (!partnerNameKey(searchable).includes(partnerNameKey(search))) return false;
    return filter === 'all' || (filter === 'active' ? hasAccess(row) : filter === 'expired' ? expired(row) : !hasAccess(row));
  });
  const savedPerson = profiles.find(person => person.id === savedPersonId);
  const atLimit = profiles.length >= people.data.limit;

  return <section aria-label="Dependentes" className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
      <div>
        <h2 className="font-semibold">Pessoas e acessos</h2>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-300">{rows.length} no total · {rows.filter(hasAccess).length} com acesso · {rows.filter(expired).length} com procuração vencida</p>
      </div>
      {savedPerson && <Link className="ml-auto text-sm font-semibold text-brand-700 underline underline-offset-4 dark:text-cyan-300"
        to={'/documentos?aba=habilitacao&pessoa=' + savedPerson.id + '&anexar=1'}>
        Anexar documento · {savedPerson.name}
      </Link>}
      <Button type="button" className="max-sm:w-full" icon={<Plus size={16} aria-hidden="true" />} disabled={atLimit} onClick={() => setTarget({})}>
        Adicionar dependente
      </Button>
    </div>
    <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
      <label className="relative min-w-0">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <Input type="search" className="w-full !pl-9" aria-label="Buscar dependente" placeholder="Buscar pessoa" title="Busque por nome, e-mail ou função"
          value={search} onChange={e => setSearch(e.target.value)} />
      </label>
      <Select className="max-w-32 sm:max-w-none" aria-label="Filtrar dependentes" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="all">Todos</option>
        <option value="active">Com acesso</option>
        <option value="inactive">Sem acesso</option>
        <option value="expired">Procuração vencida</option>
      </Select>
    </div>
    {atLimit && <p className="text-sm text-slate-600 dark:text-slate-300">Limite de {people.data.limit} fichas atingido.</p>}
    {warning && <InfoBanner variant="warn">{warning}</InfoBanner>}
    {visibleRows.length > 0 ? <div className="tenders-profile-table tenders-profile-dependents flex min-h-0 flex-col">
      <CompactTable label="Dependentes da empresa" items={visibleRows} getKey={(row) => row.key} scrollRows
        rowAction={{
          label: (row) => 'Editar ' + row.name,
          run: (row, element) => {
            element.focus();
            setTarget(row);
          },
        }}
        columns={[
          { key: 'name', label: 'Dependente', render: (row) => <div className="flex min-w-0 items-center gap-2">
            <UserAvatar name={row.name} photoUrl={row.photoUrl} size={36} />
            <div className="min-w-0 break-words [overflow-wrap:anywhere]">
              <p className="font-medium">{row.name}</p>
              {row.email && <p className="text-xs text-slate-500 dark:text-slate-400">{row.email}</p>}
            </div>
          </div> },
          { key: 'role', label: 'Função e acesso', render: (row) => <div className="grid justify-items-start gap-1">
            <span>{row.person ? personRolesText(row.person.roles, roles) : 'Equipe'}</span>
            <span className={'rounded-md px-2 py-0.5 text-[11px] font-medium ' + (hasAccess(row)
              ? 'bg-teal-50 text-teal-800 dark:bg-teal-900 dark:text-teal-200' : 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-200')}>
              {row.user?.owner ? 'Titular' : hasAccess(row) ? 'Com acesso' : 'Sem acesso'}
            </span>
          </div> },
          { key: 'validity', label: 'Validade da procuração', className: 'whitespace-normal',
            render: (row) => row.person?.powerOfAttorneyValidUntil ? <span className={expired(row) ? 'font-medium text-red-600 dark:text-red-300' : ''}>
              {expired(row) && 'Vencida · '}{formatIsoDate(row.person.powerOfAttorneyValidUntil)}</span> : '—' },
        ]} />
    </div> : <p role="status" className="rounded-xl border border-slate-200 p-4 text-center text-sm text-slate-600 dark:border-slate-700 dark:text-slate-300">
      {rows.length ? 'Nenhuma pessoa encontrada com esses filtros.' : 'Nenhum dependente cadastrado.'}
    </p>}
    {target && <PersonFormDialog target={target} accountId={accountId} canManageTeam={canManageTeam}
      roles={lists.data.personRoles}
      onSaved={id => { setSavedPersonId(id); setTarget(null); }}
      onClose={() => setTarget(null)} onWarning={(message) => { if (message) setWarning(message); }} />}
  </section>;
}
