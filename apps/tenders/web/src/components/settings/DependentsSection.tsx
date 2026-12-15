import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@ui/components/button';
import { InfoBanner } from '@ui/components/InfoBanner';
import { onlyDigits } from '@ui/utils/brazilDocuments';
import { isCompanyPartnerRole } from '../../../../api/src/domains';
import { useDomainLists } from '../../hooks/useDomainLists';
import { useOwnerProfile } from '../../hooks/useOwnerProfile';
import { useTeam } from '../../hooks/useTeam';
import { useVaultPeople } from '../../hooks/useVault';
import { getUser } from '../../services/session';
import { formatIsoDate } from '../../utils/dates';
import { readLoggedUserName } from '../../utils/loggedUser';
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

export function DependentsSection({ accountId }: { accountId: number }) {
  const team = useTeam();
  const owner = useOwnerProfile(true);
  const lists = useDomainLists();
  const people = useVaultPeople(true);
  const [target, setTarget] = useState<PersonFormTarget | null>(null);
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

  const profile = owner.data?.profile;
  const sessionUser = getUser();
  const ownerId = profile?.userId ?? sessionUser?.id;
  const ownerDocument = onlyDigits(sessionUser?.documento ?? '');
  const rows: DependentRow[] = [];
  if (ownerId !== undefined) rows.push(rowForUser({
    id: ownerId, name: profile ? fullName(profile) : readLoggedUserName(), cpf: ownerDocument.length === 11 ? ownerDocument : '',
    email: profile?.email ?? sessionUser?.email ?? '', phone: profile?.phone ?? '', owner: true,
  }, profile?.photoUrl ?? null));
  rows.push(...team.data.map((member) => rowForUser({
    id: member.userId, name: fullName(member), cpf: onlyDigits(member.document ?? ''), email: member.email,
    phone: member.phone ?? '', hasAccess: member.hasAccess,
  }, member.photoUrl)));
  rows.push(...profiles
    .filter((person) => !attached.has(person.id) && person.roles.some((role) => !isCompanyPartnerRole(role)))
    .map((person) => ({
      key: 'person-' + person.id, person, name: person.name, email: person.email ?? '', photoUrl: null,
    })));
  const atLimit = profiles.length >= people.data.limit;

  return <section aria-label="Dependentes" className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
    <div className="flex shrink-0 justify-end">
      <Button type="button" icon={<Plus size={16} aria-hidden="true" />} disabled={atLimit} onClick={() => setTarget({})}>
        Adicionar dependente
      </Button>
    </div>
    {atLimit && <p className="text-sm text-slate-500">Limite de {people.data.limit} fichas atingido.</p>}
    {warning && <InfoBanner variant="warn">{warning}</InfoBanner>}
    {rows.length > 0 ? <div className="tenders-profile-table tenders-profile-dependents flex min-h-0 flex-col">
      <CompactTable label="Dependentes da empresa" items={rows} getKey={(row) => row.key} scrollRows
        rowAction={{
          label: (row) => 'Editar ' + row.name,
          run: (row, element) => {
            element.focus();
            setTarget(row);
          },
        }}
        columns={[
          { key: 'name', label: 'Dependente', render: (row) => <div className="flex min-w-0 items-center gap-2">
            <UserAvatar name={row.name} photoUrl={row.photoUrl} size={30} />
            <div className="min-w-0 break-words [overflow-wrap:anywhere]">
              <p className="font-medium">{row.name}</p>
              {row.email && <p className="text-xs text-slate-500 dark:text-slate-400">{row.email}</p>}
            </div>
          </div> },
          { key: 'role', label: 'Papel na empresa', render: (row) => row.person
            ? personRolesText(row.person.roles, lists.data.personRoles) : 'Equipe' },
          { key: 'validity', label: 'Validade da procuração', className: 'whitespace-normal',
            render: (row) => row.person?.powerOfAttorneyValidUntil ? formatIsoDate(row.person.powerOfAttorneyValidUntil) : '—' },
        ]} />
    </div> : <p role="status" className="rounded-xl border border-slate-200 p-4 text-center text-sm text-slate-500 dark:border-slate-700">
      Nenhum dependente cadastrado.
    </p>}
    {target && <PersonFormDialog target={target} accountId={accountId} roles={lists.data.personRoles} documentTypes={lists.data.documentTypes}
      onClose={() => setTarget(null)} onWarning={(message) => { if (message) setWarning(message); }} />}
  </section>;
}
