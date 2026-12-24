import { useEffect, useState } from 'react';
import { InfoBanner } from '@ui/components/InfoBanner';
import { onlyDigits } from '@ui/utils/brazilDocuments';
import { useDomainLists } from '../hooks/useDomainLists';
import { useRequiredDocuments, useVaultDocuments, useVaultPeople } from '../hooks/useVault';
import { getUser } from '../services/session';
import type { RequiredDocument } from '../types';
import { formatIsoDate } from '../utils/dates';
import { findDocumentTypeInfo } from '../utils/vault';
import { DocumentFormDialog, type DocumentFormTarget } from './DocumentFormDialog';
import { CompactTable } from './ListView';
import { LoadError, LoadingBlock } from './LoadStates';
import { PersonFormDialog, type PersonFormTarget } from './PersonFormDialog';
import { Pill, type PillTone } from './Pill';

const STATUS: Record<RequiredDocument['status'], { label: string; tone: PillTone }> = {
  OK: { label: 'Em dia', tone: 'success' },
  MISSING: { label: 'Falta', tone: 'warning' },
  EXPIRED: { label: 'Vencido', tone: 'danger' },
};

/** Quem entrou, para cadastrar a própria ficha (o login já existe; o CPF vem da sessão, se houver). */
function ownSheetTarget(owner: boolean): PersonFormTarget {
  const user = getUser();
  const cpf = onlyDigits(user?.documento ?? '');
  return { user: {
    id: user?.id ?? 0, name: [user?.nome, user?.sobrenome].filter(Boolean).join(' '), cpf: cpf.length === 11 ? cpf : '',
    email: user?.email ?? '', phone: '', owner,
  } };
}

/**
 * Os documentos obrigatórios de quem entrou (task F): a empresa e as fichas pelas quais o usuário responde. Clicar na
 * linha anexa o documento daquele tipo e pessoa; sem ficha, cadastra a própria. Usada na tela de pendências e no
 * perfil da empresa.
 */
export function RequiredDocumentsList({ accountId, canManageTeam, onComplete }: {
  accountId: number;
  canManageTeam: boolean;
  /** Chamado quando não sobra pendência (a tela de pendências libera o app). */
  onComplete?: () => void;
}) {
  const required = useRequiredDocuments();
  const lists = useDomainLists();
  const documents = useVaultDocuments();
  const people = useVaultPeople(true);
  const [form, setForm] = useState<DocumentFormTarget | null>(null);
  const [sheet, setSheet] = useState<PersonFormTarget | null>(null);
  const pending = required.data?.pending;
  useEffect(() => {
    if (pending === 0) onComplete?.();
  }, [pending, onComplete]);

  if (required.isPending) return <LoadingBlock label="Carregando os documentos obrigatórios…" />;
  if (required.isError) return <LoadError message={required.error.message}
    onRetry={() => void required.refetch()} retrying={required.isFetching} />;

  const catalog = lists.data?.documentTypes;
  const storageAvailable = documents.data?.storageAvailable === true;
  const typeName = (id: string) => findDocumentTypeInfo(catalog, id)?.name ?? id;
  const holder = (item: RequiredDocument) => item.needsPerson ? 'Sua ficha (ainda não cadastrada)'
    : item.personName ?? 'Empresa';

  function open(item: RequiredDocument) {
    if (item.needsPerson) {
      setSheet(ownSheetTarget(canManageTeam));
      return;
    }
    setForm({ mode: 'create', owner: item.personId === null ? 'EMPRESA' : 'PESSOA', type: item.type, personId: item.personId ?? undefined });
  }

  return <div className="grid min-w-0 gap-3">
    {documents.data && !storageAvailable && <InfoBanner variant="warn">O envio de arquivos está indisponível agora.</InfoBanner>}
    <CompactTable label="Documentos obrigatórios" items={required.data.items}
      getKey={(item) => `${item.type}:${item.personId ?? (item.needsPerson ? 'ficha' : 'empresa')}`}
      rowAction={{
        enabled: (item) => Boolean(item.needsPerson) || storageAvailable,
        label: (item) => (item.needsPerson ? 'Cadastrar sua ficha' : 'Anexar ' + typeName(item.type)) + ' · ' + holder(item),
        run: (item, row) => {
          row.focus({ preventScroll: true });
          open(item);
        },
      }}
      columns={[
        { key: 'document', label: 'Documento', render: (item) => <div className="min-w-0 break-words [overflow-wrap:anywhere]">
          {typeName(item.type)}
          <p className="text-xs text-slate-500 dark:text-slate-400">{holder(item)}</p>
        </div> },
        { key: 'status', label: 'Situação', render: (item) => <Pill tone={STATUS[item.status].tone}>{STATUS[item.status].label}</Pill> },
        { key: 'validUntil', label: 'Vencimento', render: (item) => formatIsoDate(item.validUntil) },
      ]} />
    <DocumentFormDialog target={form} types={catalog} people={people.data?.items ?? []} storageAvailable={storageAvailable}
      accountingYears={documents.data?.accountingYears} onClose={() => setForm(null)} />
    {sheet && <PersonFormDialog target={sheet} accountId={accountId} canManageTeam={canManageTeam}
      onSaved={() => setSheet(null)} onClose={() => setSheet(null)} onWarning={() => undefined} />}
  </div>;
}
