import { lazy, Suspense, useId } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { DocumentationFilesTab } from '../components/DocumentationFilesTab';
import { LoadingBlock } from '../components/LoadStates';
import { ProposalDraftsTab } from '../components/ProposalDraftsTab';
import { TabPanel, Tabs } from '../components/Tabs';
import { useTenderAccess } from '../hooks/useTenderAccess';
import { peopleSettingsTarget } from '../utils/settings';

const SanctionsTab = lazy(() => import('../components/SanctionsTab').then(({ SanctionsTab }) => ({ default: SanctionsTab })));

const DOCUMENTATION_TABS = [
  { id: 'proposta', label: 'Proposta de preço' },
  { id: 'habilitacao', label: 'Documentos de habilitação' },
  { id: 'declaracoes', label: 'Declarações' },
  { id: 'sancoes', label: 'Sanções' },
] as const;

type DocumentationTab = (typeof DOCUMENTATION_TABS)[number]['id'];

export function DocumentationScreen() {
  const access = useTenderAccess(true);
  const [params, setParams] = useSearchParams();
  const idPrefix = useId();
  const requested = params.get('aba');
  if (!access.data) return null;
  if (requested === 'pessoas') {
    return <Navigate to={peopleSettingsTarget(access.data.permissions)} replace />;
  }

  const accountId = access.data.account.id;
  const noticeParam = Number(params.get('edital'));
  const requestedNoticeId = Number.isSafeInteger(noticeParam) && noticeParam > 0 ? noticeParam : null;
  const tab = requested === 'cofre' ? 'habilitacao' : DOCUMENTATION_TABS.find((item) => item.id === requested)?.id ?? 'proposta';
  const filesTab = tab === 'habilitacao' || tab === 'declaracoes';
  function changeTab(next: DocumentationTab) {
    setParams((current) => {
      const search = new URLSearchParams(current);
      if (next === 'proposta') search.delete('aba');
      else search.set('aba', next);
      return search;
    });
  }

  return (
    <section className={`min-w-0 [&_[role=tablist]]:flex-wrap${filesTab ? ' flex min-h-0 flex-1 flex-col [&>[role=tablist]]:shrink-0' : ''}`}>
      <Tabs tabs={DOCUMENTATION_TABS} active={tab} onChange={changeTab} label="Documentação" idPrefix={idPrefix} />
      <div hidden={tab !== 'proposta'}>
        <TabPanel idPrefix={idPrefix} tabId="proposta">
          <ProposalDraftsTab key={accountId + ':' + requestedNoticeId} accountId={accountId} active={tab === 'proposta'}
            requestedNoticeId={requestedNoticeId} isTitular={access.data.role === 'TITULAR'} onContinue={() => changeTab('habilitacao')} />
        </TabPanel>
      </div>
      {filesTab && <TabPanel idPrefix={idPrefix} tabId={tab} className="flex min-h-0 flex-1 flex-col">
        <DocumentationFilesTab key={accountId + '-' + tab} isTitular={access.data.role === 'TITULAR'} declarations={tab === 'declaracoes'} />
      </TabPanel>}
      {tab === 'sancoes' && <TabPanel idPrefix={idPrefix} tabId={tab}>
        <Suspense fallback={<LoadingBlock label="Carregando as consultas de sanções…" />}>
          <SanctionsTab key={accountId} />
        </Suspense>
      </TabPanel>}
    </section>
  );
}
