import assert from 'node:assert/strict';
import test from 'node:test';
import { companyDraftForDocument } from './companyRegistration';

test('cadastro mantém dados manuais para a mesma empresa e os limpa ao trocar de CNPJ válido', () => {
  const manual = { legalName: 'Nome editado', tradeName: '', openingDate: '01/02/2020' };
  const draft = companyDraftForDocument(manual, '22.493.902/0001-40');
  assert.deepEqual(draft, { ...manual, cnpj: '22493902000140' });
  assert.equal(companyDraftForDocument(draft, '22.493.902/0001-4'), draft);
  assert.equal(companyDraftForDocument(draft, '22493902000140'), draft);
  assert.deepEqual(companyDraftForDocument(draft, '11.222.333/0001-81'), { cnpj: '11222333000181' });
});
