import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus, UserPlus } from 'lucide-react';
import { Button } from '@ui/components/button';
import { Dialog } from '@ui/components/dialog';
import { Field, Select, ToggleRow } from '@ui/components/form';
import { InfoBanner } from '@ui/components/InfoBanner';
import { useConfirm } from '@ui/context/ConfirmContext';
import { useDomainLists } from '../../hooks/useDomainLists';
import { useOwnerProfile } from '../../hooks/useOwnerProfile';
import { useTeam } from '../../hooks/useTeam';
import { useTeamAccess } from '../../hooks/useTeamAccess';
import { useVaultDocumentActions } from '../../hooks/useVaultDocumentActions';
import { useDeleteVaultPerson, useUpdateVaultPerson, useVaultDocuments, useVaultPeople } from '../../hooks/useVault';
import { fetchBilling } from '../../services/billingService';
import { tendersQueryKeys } from '../../services/queryKeys';
import { getUser } from '../../services/session';
import type { TendersApiError } from '../../services/tendersApiError';
import type { TenderBilling, VaultPerson } from '../../types';
import { formatCents, priceNote, usersLabel } from '../../utils/billing';
import { formatIsoDate } from '../../utils/dates';
import { readLoggedUserName } from '../../utils/loggedUser';
import { fullName, workTitle } from '../../utils/teamMembers';
import { documentsOfPerson } from '../../utils/vault';
import { DocumentFormDialog, type DocumentFormTarget } from '../DocumentFormDialog';
import { LoadError, LoadingBlock } from '../LoadStates';
import { PersonFormDialog, type PersonFormTarget } from '../PersonFormDialog';
import { MemberFormDialog, type MemberFormTarget } from './MemberFormDialog';
import { OwnerProfileDialog } from './OwnerProfileDialog';
import { PersonalDocuments } from './PersonalDocuments';
import { UserAvatar } from './UserAvatar';

type OpenForm = { kind: 'new'; person?: VaultPerson } | { kind: 'edit'; userId: number } | { kind: 'owner' } | null;
type ProfileUser = NonNullable<Extract<PersonFormTarget, { mode: 'create' }>['user']>;

const CARD_CLASS = 'grid min-w-0 gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-700 dark:bg-slate-800';

function digits(value: string | null | undefined): string {
  return value?.replace(/\D/g, '') ?? '';
}

export function UsersSection({ accountId }: { accountId: number }) {
  const team = useTeam();
  const owner = useOwnerProfile(true);
  const lists = useDomainLists();
  const people = useVaultPeople(true);
  const documents = useVaultDocuments();
  const billing = useQuery<TenderBilling, TendersApiError>({
    queryKey: tendersQueryKeys.billing(accountId),
    queryFn: () => fetchBilling(accountId),
  });
  const access = useTeamAccess();
  const confirm = useConfirm();
  const removePerson = useDeleteVaultPerson();
  const linkPerson = useUpdateVaultPerson();
  const [openForm, setOpenForm] = useState<OpenForm>(null);
  const [personTarget, setPersonTarget] = useState<PersonFormTarget | null>(null);
  const [documentTarget, setDocumentTarget] = useState<DocumentFormTarget | null>(null);
  const [linkTarget, setLinkTarget] = useState<{ person: VaultPerson; userId: string } | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const types = lists.data?.documentTypes;
  const storageAvailable = documents.data?.storageAvailable === true;
  const { actions, error: documentError } = useVaultDocumentActions({
    types, storageAvailable, onEdit: (document) => setDocumentTarget({ mode: 'edit', document }),
  });

  if (team.isPending || people.isPending) return <LoadingBlock label="Carregando os usuários…" />;
  if (team.isError) {
    return <LoadError message={team.error.message} onRetry={() => void team.refetch()} retrying={team.isFetching} />;
  }
  if (people.isError) {
    return <LoadError message={people.error.message} onRetry={() => void people.refetch()} retrying={people.isFetching} />;
  }

  const subscription = billing.data?.subscription;
  const profile = owner.data?.profile ?? null;
  const ownerName = profile ? fullName(profile) : readLoggedUserName();
  const sessionUser = getUser();
  const ownerId = profile?.userId ?? sessionUser?.id;
  const ownerCpf = digits(sessionUser?.documento);
  const ownerUser = ownerId === undefined ? undefined : {
    id: ownerId, name: ownerName, cpf: ownerCpf.length === 14 ? '' : ownerCpf,
    email: profile?.email ?? sessionUser?.email ?? '', phone: profile?.phone ?? '',
  };
  const members = team.data;
  const profiles = people.data.items;
  const linked = new Map(profiles.flatMap((person) => person.userId == null ? [] : [[person.userId, person] as const]));
  const visibleUsers = new Set([ownerId, ...members.map((member) => member.userId)]);
  const pendingProfiles = profiles.filter((person) => person.userId == null || !visibleUsers.has(person.userId));
  const unlinkedUsers: ProfileUser[] = [
    ...(ownerUser && !linked.has(ownerUser.id) ? [ownerUser] : []),
    ...members.filter((member) => !linked.has(member.userId)).map((member) => ({
      id: member.userId, name: fullName(member), cpf: digits(member.document), email: member.email, phone: member.phone ?? '',
    })),
  ];
  const atLimit = profiles.length >= people.data.limit;
  const editing = openForm?.kind === 'edit' ? members.find((member) => member.userId === openForm.userId) : undefined;
  const memberTarget: MemberFormTarget | null = openForm?.kind === 'new' ? openForm
    : editing ? { kind: 'edit', member: editing } : null;
  const closeForm = () => setOpenForm(null);
  const closeLink = () => setLinkTarget(null);

  function candidates(person: VaultPerson) {
    return unlinkedUsers.filter((user) => !user.cpf || user.cpf === person.cpf);
  }

  function startLink(person: VaultPerson, userId?: number) {
    linkPerson.reset();
    const choices = candidates(person);
    const exact = choices.filter((user) => user.cpf === person.cpf);
    setLinkTarget({ person, userId: userId?.toString() ?? (exact.length === 1 ? String(exact[0].id) : '') });
  }

  async function handleRemove(person: VaultPerson) {
    const confirmed = await confirm({
      title: 'Excluir ficha de documentos',
      message: 'A ficha de ' + person.name + ' será excluída junto com os documentos pessoais associados.',
      confirmLabel: 'Excluir',
      variant: 'danger',
    });
    if (confirmed) removePerson.mutate(person.id);
  }

  function documentSection(person: VaultPerson) {
    return <PersonalDocuments person={person} documents={documentsOfPerson(documents.data?.items, person.id)}
      types={types} roles={lists.data?.personRoles} actions={actions}
      onAdd={() => setDocumentTarget({ mode: 'create', owner: 'PESSOA', personId: person.id })}
      onEdit={() => setPersonTarget({ mode: 'edit', person })}
      onRemove={() => void handleRemove(person)} />;
  }

  function userDocuments(user: ProfileUser) {
    const person = linked.get(user.id);
    if (person) return documentSection(person);
    const existing = user.cpf ? pendingProfiles.find((item) => item.cpf === user.cpf && item.userId == null) : undefined;
    return <div className="border-t border-slate-100 pt-2 dark:border-slate-700">
      {existing ? <Button type="button" variant="secondary" size="sm" onClick={() => startLink(existing, user.id)}>Vincular ficha existente</Button>
        : <Button type="button" variant="secondary" size="sm" disabled={atLimit}
            onClick={() => setPersonTarget({ mode: 'create', user })}>Cadastrar dados pessoais</Button>}
    </div>;
  }

  return (
    <section aria-label="Usuários" className="grid min-w-0 gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="text-sm text-slate-600 dark:text-slate-300">
          <p>Gerencie o acesso a Licitações e os documentos pessoais da equipe.</p>
          {subscription?.accessType === 'cortesia' && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Cortesia. Sem cobrança e sem limite de usuários.</p>
          )}
          {subscription?.accessType === 'assinatura' && billing.data && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {priceNote(billing.data.price)} Agora são {usersLabel(subscription.usersCount)}, {formatCents(subscription.monthlyAmountCents)}/mês.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" disabled={atLimit} icon={<Plus size={15} aria-hidden="true" />}
            onClick={() => setPersonTarget({ mode: 'create' })}>Cadastrar sem acesso</Button>
          <Button type="button" icon={<UserPlus size={15} aria-hidden="true" />}
            onClick={() => setOpenForm({ kind: 'new' })}>Adicionar usuário</Button>
        </div>
      </div>

      {atLimit && <InfoBanner variant="info">Limite de {people.data.limit} fichas de documentos por empresa atingido.</InfoBanner>}
      {documents.isError && <LoadError message={documents.error.message} onRetry={() => void documents.refetch()} retrying={documents.isFetching} />}
      {documents.data && !storageAvailable && <InfoBanner variant="warn">O envio e a abertura de arquivos estão indisponíveis agora.</InfoBanner>}
      {(warning ?? access.data?.warning) && <InfoBanner variant="warn">{warning ?? access.data?.warning}</InfoBanner>}
      {(access.error || removePerson.error || documentError) && (
        <p role="alert" className="text-xs text-red-600 dark:text-red-400">
          {access.error?.message ?? removePerson.error?.message ?? documentError}
        </p>
      )}

      <ul className="grid min-w-0 gap-2">
        <li className={CARD_CLASS}>
          <div className="flex flex-wrap items-center gap-3">
            <UserAvatar name={ownerName} photoUrl={profile?.photoUrl ?? null} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{ownerName} <span className="font-normal text-slate-500 dark:text-slate-400">(você, titular)</span></p>
              {ownerUser?.email && <p className="break-all text-xs text-slate-500 dark:text-slate-400">{ownerUser.email}</p>}
            </div>
            <Button type="button" variant="secondary" size="sm" icon={<Pencil size={14} aria-hidden="true" />}
              disabled={profile === null} onClick={() => setOpenForm({ kind: 'owner' })}>Meus dados</Button>
          </div>
          {ownerUser && userDocuments(ownerUser)}
        </li>

        {members.map((member) => {
          const pending = access.isPending && access.variables?.userId === member.userId;
          const hasAccess = pending && access.variables ? access.variables.hasAccess : member.hasAccess;
          const name = fullName(member);
          const work = workTitle(member, lists.data);
          return (
            <li key={member.userId} className={CARD_CLASS}>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <UserAvatar name={name} photoUrl={member.photoUrl} />
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">{name}</p>
                    <p className="break-all text-xs text-slate-500 dark:text-slate-400">{work ? work + ' · ' : ''}{member.email}</p>
                  </div>
                </div>
                <div className="w-full sm:w-auto">
                  <ToggleRow label="Acesso a Licitações"
                    description={hasAccess ? (member.grantedAt ? 'Liberado em ' + formatIsoDate(member.grantedAt) : 'Liberado') : 'Sem acesso'}
                    checked={hasAccess} disabled={access.isPending}
                    onChange={() => {
                      setWarning(null);
                      access.mutate({ userId: member.userId, hasAccess: !hasAccess });
                    }} />
                </div>
                <Button type="button" variant="secondary" size="sm" icon={<Pencil size={14} aria-hidden="true" />}
                  aria-label={'Editar ' + name} onClick={() => setOpenForm({ kind: 'edit', userId: member.userId })}>Editar</Button>
              </div>
              {userDocuments({ id: member.userId, name, cpf: digits(member.document), email: member.email, phone: member.phone ?? '' })}
            </li>
          );
        })}

        {pendingProfiles.map((person) => (
          <li key={'person:' + person.id} className={CARD_CLASS}>
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium">{person.name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Sem acesso</p>
              </div>
              {person.userId == null && candidates(person).length > 0 && <Button type="button" variant="secondary" size="sm"
                onClick={() => startLink(person)}>Vincular usuário</Button>}
              {person.userId == null && <Button type="button" variant="secondary" size="sm"
                onClick={() => setOpenForm({ kind: 'new', person })}>Criar acesso</Button>}
            </div>
            {documentSection(person)}
          </li>
        ))}
      </ul>

      <MemberFormDialog target={memberTarget} lists={lists.data} onClose={closeForm} onWarning={setWarning} />
      <OwnerProfileDialog profile={openForm?.kind === 'owner' ? profile : null} onClose={closeForm} />
      <PersonFormDialog target={personTarget} roles={lists.data?.personRoles ?? []} onClose={() => setPersonTarget(null)} />
      <DocumentFormDialog target={documentTarget} types={types} people={profiles} storageAvailable={storageAvailable}
        onClose={() => setDocumentTarget(null)} />
      {linkTarget && <Dialog portal open title={'Vincular ficha de ' + linkTarget.person.name} onClose={closeLink}>
        <form className="grid gap-3" onSubmit={(event) => {
          event.preventDefault();
          if (!linkTarget.userId || linkPerson.isPending) return;
          linkPerson.mutate({ id: linkTarget.person.id, changes: { userId: Number(linkTarget.userId) } }, { onSuccess: closeLink });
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
          <p className="text-xs text-slate-500 dark:text-slate-400">Confirme a identidade antes de vincular a ficha e seus documentos ao usuário.</p>
          {linkPerson.error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{linkPerson.error.message}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={closeLink}>Cancelar</Button>
            <Button type="submit" disabled={!linkTarget.userId || linkPerson.isPending}>{linkPerson.isPending ? 'Vinculando…' : 'Vincular'}</Button>
          </div>
        </form>
      </Dialog>}
    </section>
  );
}
