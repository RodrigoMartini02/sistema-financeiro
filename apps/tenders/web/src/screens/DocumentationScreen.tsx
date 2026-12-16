import { useId } from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { DocumentationFilesTab } from '../components/DocumentationFilesTab';
import { ProposalDraftsTab } from '../components/ProposalDraftsTab';
import { TabPanel, Tabs } from '../components/Tabs';
import { useTenderAccess } from '../hooks/useTenderAccess';
import { peopleSettingsTarget } from '../utils/settings';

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
  if (!access.data) return null;
  if (requested === 'pessoas') {
    return <Navigate to={peopleSettingsTarget(access.data.permissions)} replace />;
  }
  if (requested === 'sancoes') {
    const next = new URLSearchParams(params);
    next.set('aba', 'habilitacao');
    return <Navigate to={{ search: next.toString() }} replace />;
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
            requestedNoticeId={requestedNoticeId} canConfigureAi={Boolean(access.data.permissions.manageProposalAi)}
            onSelectNotice={(id) => setParams((current) => {
              const next = new URLSearchParams(current);
              if (id) next.set('edital', String(id));
              else next.delete('edital');
              return next;
            })}
            onContinue={() => changeTab('habilitacao')} />
        </TabPanel>
      </div>
      {filesTab && <TabPanel idPrefix={idPrefix} tabId={tab} className="flex min-h-0 flex-1 flex-col">
        <DocumentationFilesTab key={accountId + '-' + tab} section="qualification" declarations={tab === 'declaracoes'} />
      </TabPanel>}
    </section>
  );
}
