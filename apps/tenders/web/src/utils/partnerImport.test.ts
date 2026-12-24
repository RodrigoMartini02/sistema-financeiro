import assert from 'node:assert/strict';
import test from 'node:test';
import { formatCpf } from '@ui/utils/brazilDocuments';
import { matchContract, partnerReview, preparePartners } from './partnerImport';

const cnpj = '11222333000181';
const alice = { name: 'Alice Ferreira', role: 'SOCIO_ADMINISTRADOR' as const, cpfMiddle: '982247' };
const joao = { name: 'Joao Garcia', role: 'SOCIO' as const, cpfMiddle: '456789' };
const aliceCpf = '52998224725';
const joaoCpf = '12345678909';
const existing = { name: 'Alice Ferreira', cpf: aliceCpf, roles: ['SOCIO_ADMINISTRADOR'] };
const pages = (text: string) => [{ page: 1, text: 'CNPJ nº 11.222.333/0001-81 ' + text }];

test('contrato da empresa cruza por nome, CPF e qualificação do QSA, independentemente da ordem', () => {
  const rows = preparePartners([alice, joao], []);
  const result = matchContract(rows, pages(
    'JOÃO  GARCIA, brasileiro, solteiro, RG 12345, inscrito no CPF sob o nº ' + formatCpf(joaoCpf)
    + ', residente nesta cidade. ALICE\nFERREIRA, CPF/MF: ' + aliceCpf), cnpj);
  assert.deepEqual(result.map(row => [row.cpf, row.role, row.source]),
    [[aliceCpf, alice.role, 'contract'], [joaoCpf, joao.role, 'contract']]);
  assert.equal(partnerReview(result[1], result, []).link, false);
  assert.throws(() => matchContract(rows, pages(''), '00000000000000'), /CNPJ/);
});

test('CPF inválido, mascarado, ambíguo, divergente ou de testemunha não é sugerido', () => {
  for (const text of ['Alice Ferreira CPF: ***.982.247-**', 'Alice Ferreira CPF 529.982.247-00',
    'Alice Ferreira, testemunha CPF ' + aliceCpf, 'Alice Ferreira, CPF ' + joaoCpf,
    'Alice Ferreira e João Garcia CPF ' + aliceCpf, 'Sem nome CPF ' + aliceCpf]) {
    assert.equal(matchContract(preparePartners([alice, joao], []), pages(text), cnpj)[0].cpf, '');
  }
  const ambiguous = preparePartners([{ ...alice, cpfMiddle: null }], []);
  assert.equal(matchContract(ambiguous, pages('Alice Ferreira CPF ' + aliceCpf + '. Alice Ferreira CPF ' + joaoCpf), cnpj)[0].cpf, '');
});

test('três sócios no mesmo contrato mantêm a ficha existente e completam apenas os outros dois', () => {
  const carlos = { name: 'Carlos Garcia', role: alice.role, cpfMiddle: '000001' };
  const rows = preparePartners([alice, joao, carlos], [existing]);
  const result = matchContract(rows, pages(
    'Alice Ferreira, inscrita no CPF sob o nº ' + formatCpf(aliceCpf) +
    '. JOÃO GARCIA, brasileiro, natural de São Paulo, portador da carteira de identidade nº 123, CPF nº ' + formatCpf(joaoCpf) +
    ' e Carlos Garcia, inscrito no CPF sob o nº 000.000.001-91.'), cnpj);
  assert.deepEqual(result.map(row => row.source), ['vault', 'contract', 'contract']);
  assert.deepEqual(result.map(row => row.selected), [false, true, true]);
});

test('sobrenomes em comum e homônimos não geram associação indevida', () => {
  const ambiguous = preparePartners([{ ...alice, cpfMiddle: null }, { ...alice, name: 'Maria Alice Ferreira', cpfMiddle: null }], []);
  const result = matchContract(ambiguous, pages('Maria Alice Ferreira, CPF ' + aliceCpf), cnpj);
  assert.ok(result.every(row => !row.cpf));
});

test('não duplica sócia, preserva digitação, reconhece pessoa já cadastrada sem vínculo societário', () => {
  const people = [existing, { name: 'João Garcia', cpf: joaoCpf, roles: ['REPRESENTANTE'] }];
  const rows = preparePartners([alice, joao], people);
  assert.equal(rows[0].selected, false);
  assert.equal(partnerReview(rows[0], rows, people).existing, true);
  assert.equal(partnerReview(rows[1], rows, people).link, true);
  const manual = { ...rows[1], source: 'manual' as const, cpf: '12' };
  assert.equal(matchContract([manual], pages('João Garcia CPF ' + joaoCpf), cnpj)[0].cpf, '12');
  assert.match(partnerReview({ ...manual, cpf: aliceCpf }, [], people).error ?? '', /outra ficha/);
  assert.match(partnerReview({ ...manual, cpf: aliceCpf }, [], []).error ?? '', /diverge/);
  assert.match(partnerReview(rows[1], [rows[1], { ...rows[1] }], people).error ?? '', /repetido/);
});
