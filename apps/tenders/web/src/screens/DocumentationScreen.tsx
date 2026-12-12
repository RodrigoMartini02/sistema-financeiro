import { useId } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { DocumentationFilesTab } from '../components/DocumentationFilesTab';
import { ProposalDraftsTab } from '../components/ProposalDraftsTab';
import { TabPanel, Tabs } from '../components/Tabs';
import { useTenderAccess } from '../hooks/useTenderAccess';

const DOCUMENTATION_TABS = [
  { id: 'proposta', label: 'Proposta de preço' },
  { id: 'habilitacao', label: 'Documentos de habilitação' },
  { id: 'declaracoes', label: 'Declarações' },
] as const;

type DocumentationTab = (typeof DOCUMENTATION_TABS)[number]['id'];

export function DocumentationScreen() {
  const access = useTenderAccess(true);
  const [params, setParams] = useSearchParams();
  const idPrefix = useId();
  const requested = params.get('aba');
  if (requested === 'pessoas' || requested === 'sancoes') {
    const search = new URLSearchParams(params);
    search.delete('aba');
    return <Navigate to={{ pathname: '/' + requested, search: search.toString() }} replace />;
  }

  const accountId = access.data?.account.id;
  if (accountId === undefined) return null;
  const noticeParam = Number(params.get('edital'));
  const requestedNoticeId = Number.isSafeInteger(noticeParam) && noticeParam > 0 ? noticeParam : null;
  const tab = requested === 'cofre' ? 'habilitacao' : DOCUMENTATION_TABS.find((item) => item.id === requested)?.id ?? 'proposta';
  function changeTab(next: DocumentationTab) {
    setParams((current) => {
      const search = new URLSearchParams(current);
      if (next === 'proposta') search.delete('aba');
      else search.set('aba', next);
      return search;
    });
  }

  return (
    <section className="min-w-0 [&_[role=tablist]]:flex-wrap">
      <Tabs tabs={DOCUMENTATION_TABS} active={tab} onChange={changeTab} label="Documentação" idPrefix={idPrefix} />
      <div hidden={tab !== 'proposta'}>
        <TabPanel idPrefix={idPrefix} tabId="proposta">
          <ProposalDraftsTab key={accountId + ':' + requestedNoticeId} accountId={accountId} active={tab === 'proposta'}
            requestedNoticeId={requestedNoticeId} isTitular={access.data?.role === 'TITULAR'} onContinue={() => changeTab('habilitacao')} />
        </TabPanel>
      </div>
      {tab !== 'proposta' && <TabPanel idPrefix={idPrefix} tabId={tab}>
        {tab === 'declaracoes'
          ? <DocumentationFilesTab key={accountId + '-decl'} declarations />
          : <DocumentationFilesTab key={accountId + '-docs'} onContinue={() => changeTab('declaracoes')} />}
      </TabPanel>}
    </section>
  );
}
