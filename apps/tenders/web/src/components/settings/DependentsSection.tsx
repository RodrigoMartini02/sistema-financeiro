import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FilePlus2, Paperclip, Pencil, Plus, Search, UserPlus } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Input, Select, ToggleRow } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { useConfirm } from '@ui/context/ConfirmContext';
import { onlyDigits } from '@ui/utils/brazilDocuments';
import { normalizeSearchText } from '@ui/utils/text';
import { isCompanyPartnerRole } from '../../../../api/src/domains';
import { useDomainLists } from '../../hooks/useDomainLists';
import { useOwnerProfile } from '../../hooks/useOwnerProfile';
import { useTeam } from '../../hooks/useTeam';
import { useTeamAccess } from '../../hooks/useTeamAccess';
import { useDeleteVaultPerson, useUpdateVaultPerson, useVaultPeople } from '../../hooks/useVault';
import { fetchBilling } from '../../services/billingService';
import { tendersQueryKeys } from '../../services/queryKeys';
import { getUser } from '../../services/session';
import type { TendersApiError } from '../../services/tendersApiError';
import type { TeamMember, TenderBilling, VaultPerson } from '../../types';
import { formatCents, priceNote, usersLabel } from '../../utils/billing';
import { formatIsoDate } from '../../utils/dates';
import { readLoggedUserName } from '../../utils/loggedUser';
import { fullName, workTitle } from '../../utils/teamMembers';
import { personRolesText } from '../../utils/vault';
import { CompactTable } from '../ListView';
import { LoadError, LoadingBlock } from '../LoadStates';
import { PersonFormDialog, type PersonFormTarget } from '../PersonFormDialog';
import { Pill, type PillTone } from '../Pill';
import { CompanyFact, profileError } from './CompanyDetailsDialogs';
import { MemberFormDialog, type MemberFormTarget } from './MemberFormDialog';
import { OwnerProfileDialog } from './OwnerProfileDialog';
import { ProfilePersonDocumentsDialog } from './ProfilePersonDocumentsDialog';
import { UserAvatar } from './UserAvatar';

type ProfileUser = NonNullable<Extract<PersonFormTarget, { mode: 'create' }>['user']>;
type Access = 'owner' | 'active' | 'suspended' | 'none';
interface DependentRow {
  key: string;
  name: string;
  email: string;
  photoUrl: string | null;
  standing: Access;
  person?: VaultPerson;
  user?: ProfileUser;
  member?: TeamMember;
}

const accessStates: Record<Access, { label: string; tone: PillTone }> = {
  owner: { label: 'Titular', tone: 'brand' },
  active: { label: 'Ativo', tone: 'success' },
  suspended: { label: 'Acesso suspenso', tone: 'warning' },
  none: { label: 'Sem acesso', tone: 'muted' },
};

function profileUser(member: TeamMember): ProfileUser {
  return { id: member.userId, name: fullName(member), cpf: onlyDigits(member.document ?? ''),
    email: member.email, phone: member.phone ?? '' };
}

export function DependentsSection({ accountId }: { accountId: number }) {
  const team = useTeam();
  const owner = useOwnerProfile(true);
  const lists = useDomainLists();
  const people = useVaultPeople(true);
  const billing = useQuery<TenderBilling, TendersApiError>({
    queryKey: tendersQueryKeys.billing(accountId),
    queryFn: () => fetchBilling(accountId),
  });
  const access = useTeamAccess();
  const confirm = useConfirm();
  const removePerson = useDeleteVaultPerson();
  const linkPerson = useUpdateVaultPerson();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const [standing, setStanding] = useState('');
  const [detail, setDetail] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingOwner, setEditingOwner] = useState(false);
  const [memberForm, setMemberForm] = useState<MemberFormTarget | null>(null);
  const [personForm, setPersonForm] = useState<PersonFormTarget | null>(null);
  const [documentPerson, setDocumentPerson] = useState<VaultPerson | null>(null);
  const [linkTarget, setLinkTarget] = useState<{ person: VaultPerson; userId: string } | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  if (team.isPending || people.isPending) return <LoadingBlock label="Carregando os dependentes…" />;
  if (!team.data && team.isError) return <LoadError message={team.error.message} onRetry={() => void team.refetch()} retrying={team.isFetching} />;
  if (!people.data && people.isError) return <LoadError message={people.error.message} onRetry={() => void people.refetch()} retrying={people.isFetching} />;
  if (!team.data || !people.data) return null;

  const subscription = billing.data?.subscription;
  const profile = owner.data?.profile;
  const sessionUser = getUser();
  const ownerId = profile?.userId ?? sessionUser?.id;
  const ownerCpf = onlyDigits(sessionUser?.documento ?? '');
  const ownerUser: ProfileUser | undefined = ownerId === undefined ? undefined : {
    id: ownerId, name: profile ? fullName(profile) : readLoggedUserName(), cpf: ownerCpf.length === 11 ? ownerCpf : '',
    email: profile?.email ?? sessionUser?.email ?? '', phone: profile?.phone ?? '',
  };
  const members = team.data;
  const profiles = people.data.items;
  const roles = lists.data?.personRoles ?? [];
  const atLimit = profiles.length >= people.data.limit;
  const perUser = new Map(profiles.flatMap((person) => person.userId == null ? [] : [[person.userId, person] as const]));
  const users = [...(ownerUser ? [ownerUser] : []), ...members.map(profileUser)];
  const knownUsers = new Set(users.map(({ id }) => id));
  const unlinkedUsers = users.filter(({ id }) => !perUser.has(id));
  const pendingProfiles = profiles.filter(({ userId }) => userId == null || !knownUsers.has(userId));
  const rows: DependentRow[] = [
    ...(ownerUser ? [{
      key: 'owner', person: perUser.get(ownerUser.id), user: ownerUser, name: ownerUser.name, email: ownerUser.email,
      photoUrl: profile?.photoUrl ?? null, standing: 'owner' as const,
    }] : []),
    ...members.map((member): DependentRow => ({
      key: 'user-' + member.userId, member, person: perUser.get(member.userId), user: profileUser(member),
      name: fullName(member), email: member.email, photoUrl: member.photoUrl, standing: member.hasAccess ? 'active' : 'suspended',
    })),
    ...pendingProfiles.filter(({ roles: personRoles }) => personRoles.some((id) => !isCompanyPartnerRole(id)))
      .map((person): DependentRow => ({
        key: 'person-' + person.id, person, name: person.name, email: person.email ?? '', photoUrl: null, standing: 'none',
      })),
  ];
  const roleText = (row: DependentRow) => row.person?.roles.length
    ? personRolesText(row.person.roles, roles) : row.member ? workTitle(row.member, lists.data) || 'Equipe' : 'Equipe';
  const term = normalizeSearchText(search.trim());
  const visible = rows.filter((row) => (!standing || row.standing === standing)
    && (!role || (row.person?.roles ?? ['EQUIPE']).includes(role))
    && normalizeSearchText(`${row.name} ${row.email} ${roleText(row)}`).includes(term));
  const current = rows.find(({ key }) => key === detail);
  const candidates = (person: VaultPerson) => unlinkedUsers.filter((user) => !user.cpf || user.cpf === person.cpf);

  function startLink(person: VaultPerson, userId?: number) {
    linkPerson.reset();
    const exact = candidates(person).filter((user) => user.cpf === person.cpf);
    setLinkTarget({ person, userId: userId !== undefined ? String(userId) : exact.length === 1 ? String(exact[0].id) : '' });
    setDetail(null);
  }

  function showDocuments(row: DependentRow) {
    setDetail(null);
    if (row.person) {
      setDocumentPerson(row.person);
      return;
    }
    if (!row.user) return;
    const existing = row.user.cpf ? pendingProfiles.find((person) => person.userId == null && person.cpf === row.user?.cpf) : undefined;
    if (existing) startLink(existing, row.user.id);
    else setPersonForm({ mode: 'create', user: row.user });
  }

  async function remove(person: VaultPerson) {
    const confirmed = await confirm({
      title: 'Excluir ficha de documentos',
      message: 'A ficha de ' + person.name + ' será excluída junto com os documentos pessoais associados.'
        + (person.roles.some(isCompanyPartnerRole) ? ' A pessoa também sairá do quadro societário.' : ''),
      confirmLabel: 'Excluir ficha',
      variant: 'danger',
    });
    if (confirmed) removePerson.mutate(person.id, { onSuccess: () => setDetail(null) });
  }

  function edit(row: DependentRow) {
    setDetail(null);
    if (row.standing === 'owner') setEditingOwner(true);
    else if (row.member) setMemberForm({ kind: 'edit', member: row.member });
    else if (row.person) setPersonForm({ mode: 'edit', person: row.person });
  }

  return <section aria-label="Dependentes" className="tenders-dependents flex min-h-0 min-w-0 flex-1 flex-col gap-3">
    <div className="tenders-dependent-tools grid shrink-0 items-center gap-2">
      <div className="tenders-dependent-search relative min-w-0">
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <Input type="search" aria-label="Buscar dependente" placeholder="Buscar por nome ou e-mail" className="ui-field-with-prefix w-full"
          value={search} onChange={(event) => setSearch(event.target.value)} />
      </div>
      <Select aria-label="Filtrar por papel na empresa" className="w-full min-w-0" value={role} onChange={(event) => setRole(event.target.value)}>
        <option value="">Todos os papéis</option>
        {roles.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
      </Select>
      <Select aria-label="Filtrar por acesso" className="w-full min-w-0" value={standing} onChange={(event) => setStanding(event.target.value)}>
        <option value="">Todos os acessos</option>
        {Object.entries(accessStates).map(([id, state]) => <option key={id} value={id}>{state.label}</option>)}
      </Select>
      <Button type="button" className="tenders-dependent-add justify-self-start"
        icon={<Plus size={16} aria-hidden="true" />} onClick={() => setAdding(true)}>Adicionar dependente</Button>
    </div>

    {(warning ?? access.data?.warning) && <InfoBanner variant="warn">{warning ?? access.data?.warning}</InfoBanner>}
    {(access.error || removePerson.error) && <p role="alert" className={profileError}>{access.error?.message ?? removePerson.error?.message}</p>}

    {visible.length > 0 ? <div className="tenders-profile-table tenders-profile-dependents flex min-h-0 flex-col">
      <CompactTable label="Dependentes da empresa" scrollRows resetKey={JSON.stringify([search, role, standing])}
        items={visible} getKey={(row) => row.key}
        rowAction={{ label: (row) => 'Abrir ficha de ' + row.name, run: (row) => setDetail(row.key) }}
        columns={[
          { key: 'name', label: 'Dependente', render: (row) => <div className="flex min-w-0 items-center gap-2">
            <UserAvatar name={row.name} photoUrl={row.photoUrl} size={30} />
            <div className="min-w-0">
              <p className="break-words font-medium">{row.name}</p>
              {row.email && <p className="break-words text-xs text-slate-500 dark:text-slate-400">{row.email}</p>}
            </div>
          </div> },
          { key: 'role', label: 'Papel na empresa', render: roleText },
          { key: 'documents', label: 'Documentos', render: (row) => {
            const count = row.person?.documentCount ?? 0;
            return <Button type="button" size="sm" variant="ghost"
              disabled={!row.person && atLimit && !pendingProfiles.some(({ cpf, userId }) => userId == null && cpf === row.user?.cpf)}
              icon={count ? <Paperclip size={14} aria-hidden="true" /> : <FilePlus2 size={14} aria-hidden="true" />}
              aria-label={'Documentos de ' + row.name} onClick={() => showDocuments(row)}>
              {count ? `${count} ${count === 1 ? 'arquivo' : 'arquivos'}` : 'Anexar'}
            </Button>;
          } },
          { key: 'access', label: 'Acesso ao sistema', render: (row) => <Pill tone={accessStates[row.standing].tone}>{accessStates[row.standing].label}</Pill> },
          { key: 'granted', label: 'Liberado em', render: (row) => row.member?.grantedAt ? formatIsoDate(row.member.grantedAt) : '—' },
          { key: 'actions', label: 'Ações', render: (row) => <Button type="button" size="sm" variant="ghost"
            aria-label={'Abrir ficha de ' + row.name} icon={<Pencil size={16} aria-hidden="true" />}
            onClick={() => setDetail(row.key)} /> },
        ]} />
    </div> : <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-slate-200 p-4 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400"
      role="status">
      {rows.length ? 'Nenhum dependente encontrado.' : 'Nenhum dependente cadastrado.'}
      {rows.length > 0 && <Button type="button" size="sm" variant="ghost"
        onClick={() => { setSearch(''); setRole(''); setStanding(''); }}>Limpar filtros</Button>}
    </div>}

    {adding && <Dialog portal open title="Adicionar dependente" onClose={() => setAdding(false)}>
      <div className="grid gap-3">
        <Button type="button" variant="secondary" disabled={atLimit} onClick={() => {
          setAdding(false);
          setPersonForm({ mode: 'create' });
        }}>Cadastrar sem acesso ao sistema</Button>
        <Button type="button" icon={<UserPlus size={15} aria-hidden="true" />} onClick={() => {
          setAdding(false);
          setMemberForm({ kind: 'new' });
        }}>Cadastrar com acesso ao sistema</Button>
        {atLimit && <p className="text-xs text-slate-500">Limite de {people.data.limit} fichas de documentos atingido.</p>}
        {subscription?.accessType === 'assinatura' && billing.data && <p className="text-xs text-slate-500 dark:text-slate-400">
          {priceNote(billing.data.price)} Atualmente são {usersLabel(subscription.usersCount)}, {formatCents(subscription.monthlyAmountCents)}/mês.
        </p>}
      </div>
    </Dialog>}
    {current && <Dialog portal open title={current.name} onClose={() => setDetail(null)} size="card">
      <div className="grid gap-3">
        <dl className="grid grid-cols-2 gap-3">
          <CompanyFact label="Papel na empresa">{roleText(current)}</CompanyFact>
          <CompanyFact label="Acesso ao sistema">{accessStates[current.standing].label}</CompanyFact>
          <CompanyFact label="E-mail">{current.email}</CompanyFact>
          <CompanyFact label="Telefone">{current.user?.phone || current.person?.phone}</CompanyFact>
        </dl>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" disabled={current.standing === 'owner' && !profile}
            onClick={() => edit(current)}>{current.standing === 'owner' ? 'Meus dados' : 'Editar dados'}</Button>
          <Button type="button" variant="secondary" size="sm" icon={<Paperclip size={14} aria-hidden="true" />}
            disabled={!current.person && atLimit && !pendingProfiles.some(({ cpf, userId }) => userId == null && cpf === current.user?.cpf)}
            onClick={() => showDocuments(current)}>{current.person ? 'Documentos pessoais' : 'Cadastrar ficha pessoal'}</Button>
          {current.user && current.person && <Button type="button" variant="ghost" size="sm" onClick={() => {
            if (!current.person) return;
            setPersonForm({ mode: 'edit', person: current.person });
            setDetail(null);
          }}>Editar ficha pessoal</Button>}
          {current.person?.userId == null && current.person && candidates(current.person).length > 0
            && <Button type="button" variant="ghost" size="sm" onClick={() => current.person && startLink(current.person)}>Vincular usuário</Button>}
        </div>
        {current.member && <ToggleRow label="Acesso a Licitações" checked={current.member.hasAccess} disabled={access.isPending}
          onChange={() => {
            if (!current.member) return;
            setWarning(null);
            access.mutate({ userId: current.member.userId, hasAccess: !current.member.hasAccess });
          }} />}
        {current.standing === 'none' && current.person?.userId == null && current.person && <Button type="button" size="sm"
          icon={<UserPlus size={15} aria-hidden="true" />} onClick={() => {
            setMemberForm({ kind: 'new', person: current.person });
            setDetail(null);
          }}>Criar acesso</Button>}
        {current.person && <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
          <Button type="button" size="sm" variant="ghost" disabled={removePerson.isPending}
            onClick={() => current.person && void remove(current.person)}>Excluir ficha pessoal</Button>
        </div>}
        {access.error && <p role="alert" className={profileError}>{access.error.message}</p>}
      </div>
    </Dialog>}
    <MemberFormDialog target={memberForm} lists={lists.data} onClose={() => setMemberForm(null)} onWarning={setWarning} />
    <OwnerProfileDialog profile={editingOwner ? profile ?? null : null} onClose={() => setEditingOwner(false)} />
    <PersonFormDialog target={personForm} roles={roles} onClose={() => setPersonForm(null)} />
    {documentPerson && <ProfilePersonDocumentsDialog person={documentPerson} onClose={() => setDocumentPerson(null)} />}
    {linkTarget && <Dialog portal open title={'Vincular ficha de ' + linkTarget.person.name} onClose={() => setLinkTarget(null)}>
      <form className="grid gap-3" onSubmit={(event) => {
        event.preventDefault();
        if (!linkTarget.userId || linkPerson.isPending) return;
        linkPerson.mutate({ id: linkTarget.person.id, changes: { userId: Number(linkTarget.userId) } }, { onSuccess: () => setLinkTarget(null) });
      }}>
        <Field label="Usuário da empresa" required>
          <Select aria-label="Usuário da empresa" value={linkTarget.userId}
            onChange={(event) => setLinkTarget({ ...linkTarget, userId: event.target.value })} data-dialog-autofocus>
            <option value="">Escolha o usuário</option>
            {candidates(linkTarget.person).map((user) => (
              <option key={user.id} value={user.id}>{user.name} · {user.email}</option>
            ))}
          </Select>
        </Field>
        {linkPerson.error && <p role="alert" className={profileError}>{linkPerson.error.message}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setLinkTarget(null)}>Cancelar</Button>
          <Button type="submit" disabled={!linkTarget.userId || linkPerson.isPending}>{linkPerson.isPending ? 'Vinculando…' : 'Vincular'}</Button>
        </div>
      </form>
    </Dialog>}
  </section>;
}
