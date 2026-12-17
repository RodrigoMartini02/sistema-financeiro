import { useState } from 'react';
import { Button } from '@ui/components/button';
import { card, Workspace, Heading, Feedback, actionableRow, row } from '../components/commercial/Kit';
import { useSheets, useSheet, sheetKey, sheetLabel } from '../components/commercial/Pricing';
import { PriceForm } from '../components/commercial/PriceForm';
import { Simulator } from '../components/commercial/Simulator';

function Tables({ account }: { account: number }) {
  const [view, setView] = useState<'list' | 'create' | 'edit' | 'simulate'>('list');
  const [key, setKey] = useState('');
  const list = useSheets(account);
  const selected = useSheet(account, key);
  function open(target: typeof view, key = '') {
    setKey(key);
    setView(target);
  }
  if (view === 'list')
    return (
      <>
        <Heading title="Tabelas de preços" note="Versões, vigência e simulação por município.">
          <Button onClick={() => open('create')}>Nova tabela</Button>
        </Heading>
        <div className={card}>
          <Feedback
            error={list.error}
            pending={list.isLoading}
            empty={
              list.data?.length === 0 ? 'Crie uma tabela para simular os preços dos produtos e serviços.' : undefined
            }
          />
          {list.data?.map((sheet) => (
            <div
              {...actionableRow('Simular ' + sheetLabel(sheet), () => open('simulate', sheetKey(sheet)))}
              key={sheetKey(sheet)}
            >
              <strong className="min-w-0 break-words">{sheetLabel(sheet)}</strong>
              <div className={row}>
                {!list.data.some((other) => other.id === sheet.id && other.version > sheet.version) && (
                  <Button variant="secondary" onClick={() => open('edit', sheetKey(sheet))}>
                    Nova versão
                  </Button>
                )}
                <Button onClick={() => open('simulate', sheetKey(sheet))}>Simular</Button>
              </div>
            </div>
          ))}
        </div>
      </>
    );
  return (
    <>
      <Heading title={view === 'simulate' ? 'Simulador de preços' : view === 'create' ? 'Nova tabela' : 'Nova versão'}>
        <Button variant="secondary" onClick={() => open('list')}>
          Voltar às tabelas
        </Button>
      </Heading>
      <Feedback error={selected.error} pending={selected.isLoading} />
      {view === 'simulate'
        ? selected.data && <Simulator account={account} table={selected.data} />
        : (view === 'create' || selected.data) && (
            <PriceForm account={account} table={selected.data} open={(table) => open('simulate', sheetKey(table))} />
          )}
    </>
  );
}
export default function PriceTablesScreen() {
  return <Workspace>{(account) => <Tables account={account} />}</Workspace>;
}
