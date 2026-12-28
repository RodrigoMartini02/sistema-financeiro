import assert from 'node:assert/strict';
import test from 'node:test';
import { formatCpf } from '@ui/utils/brazilDocuments';
import type { DocumentTypeInfo, VaultDocument, VaultPerson } from '../types';
import {
  DOCUMENT_STATUS_LABELS,
  DOCUMENT_STATUS_TONES,
  EMPTY_DOCUMENT_FORM,
  FILE_SIZE_MESSAGE,
  FILE_TYPE_MESSAGE,
  MAX_DOCUMENT_BYTES,
  applyDocumentDateReading,
  buildDocumentChanges,
  buildDocumentEntries,
  buildNewDocument,
  buildNewPerson,
  companyDocuments,
  documentCategory,
  documentFileMimeType,
  documentCountdownLabel,
  documentFormFrom,
  documentStandingOn,
  documentTitle,
  documentTypeName,
  fileSizeText,
  personFormFrom,
  personRolesText,
  qualificationCategories,
  suggestedValidUntil,
  typesOfOwner,
  validateDocumentFile,
  validateDocumentForm,
  withRepresentative,
  validatePersonForm,
} from './vault';

// Cofre de documentos (item 5), a parte sem React: abas, textos de situação e validade, o vigente de cada tipo e o histórico, o
// resumo e o filtro, o arquivo e os formulários de documento e de pessoa com as mesmas regras da API.

const type = (id: string, overrides: Partial<DocumentTypeInfo> = {}): DocumentTypeInfo => ({
  id,
  name: `Tipo ${id}`,
  page: 'habilitacao',
  group: 'EMPRESA',
  system: false,
  archived: false,
  ...overrides,
});

const TYPES: DocumentTypeInfo[] = [
  type('CONTRATO_SOCIAL', { name: 'Contrato social' }),
  type('CERTIDAO_FGTS', { name: 'Certificado do FGTS', group: 'CERTIDOES' }),
  type('ATESTADO', { name: 'Atestado' }),
  type('OUTRO_EMPRESA', { name: 'Alvará de funcionamento' }),
  type('ORCAMENTO', { name: 'Orçamento', page: 'orcamento' }),
  type('ANTIGO', { name: 'Tipo arquivado', archived: true }),
  type('DOCUMENTO_IDENTIDADE', { name: 'Documento de identificação', group: 'PESSOAIS' }),
  type('PROCURACAO', { name: 'Procuração', group: 'PESSOAIS' }),
];

test('leitura sugere novas datas sem substituir datas gravadas ou alteradas', () => {
  const dates = {
    issuedOn: { date: '2026-12-20', page: 1, excerpt: 'Emissão 20/12/2026' },
    validUntil: { date: '2027-03-03', page: 2, excerpt: 'Validade 03/03/2027' },
  };
  const values = { ...EMPTY_DOCUMENT_FORM, type: 'CERTIDAO_FGTS', issuedOn: '2026-12-19' };
  const manual = { issuedOn: false, validUntil: true };
  const edited = applyDocumentDateReading(values, dates, manual);
  assert.equal(edited.needsReview, true);
  assert.deepEqual(edited.values, values);
  const read = applyDocumentDateReading({ ...values, issuedOn: '' }, dates, { ...manual, validUntil: false });
  assert.equal(read.needsReview, false);
  assert.equal(read.values.issuedOn, '2026-12-20');
  assert.equal(read.values.validUntil, '2027-03-03');
  // Datas lidas de imagem (OCR) entram no formulário, mas o primeiro "Salvar" para e pede conferência.
  const empty = { ...EMPTY_DOCUMENT_FORM, type: 'CERTIDAO_FGTS' };
  const image = applyDocumentDateReading(empty, { ...dates, fromImage: true }, { issuedOn: false, validUntil: false });
  assert.equal(image.needsReview, true);
  assert.equal(image.values.issuedOn, '2026-12-20');
  assert.equal(image.values.validUntil, '2027-03-03');
  const reversed = applyDocumentDateReading(empty, { issuedOn: dates.validUntil, validUntil: dates.issuedOn }, { issuedOn: false, validUntil: false });
  assert.deepEqual(reversed, { values: empty, needsReview: true }, 'datas fora de ordem não mudam nada');
});

test('sem vencimento lido, a leitura sugere a emissão + 60 dias e pede conferência', () => {
  const values = { ...EMPTY_DOCUMENT_FORM, type: 'CERTIDAO_FGTS' };
  const manual = { issuedOn: false, validUntil: false };
  const reading = { issuedOn: { date: '2026-12-20', page: 1, excerpt: 'Emitido em 20/12/2026' } };
  const suggested = applyDocumentDateReading(values, reading, manual);
  assert.equal(suggested.values.issuedOn, '2026-12-20');
  assert.equal(suggested.values.validUntil, '2027-02-18');
  assert.equal(suggested.needsReview, true);
  const typed = applyDocumentDateReading(values, reading, { issuedOn: false, validUntil: true });
  assert.equal(typed.values.validUntil, '', 'vencimento já mexido pela pessoa não é sugerido');
  assert.equal(suggestedValidUntil('2026-12-20'), '2027-02-18');
  assert.equal(suggestedValidUntil(''), '');
});

test('situação e contador de dias, com a mesma regra da API (vencendo até 5 dias)', () => {
  assert.deepEqual(documentStandingOn('2026-11-16', '2026-11-11'), { status: 'EXPIRING', daysToExpire: 5 });
  assert.deepEqual(documentStandingOn('2026-11-17', '2026-11-11'), { status: 'VALID', daysToExpire: 6 });
  assert.deepEqual(documentStandingOn('2026-11-11', '2026-11-11'), { status: 'EXPIRING', daysToExpire: 0 });
  assert.deepEqual(documentStandingOn('2026-11-10', '2026-11-11'), { status: 'EXPIRED', daysToExpire: -1 });
  assert.equal(documentCountdownLabel(0), 'vence hoje');
  assert.equal(documentCountdownLabel(1), 'vence em 1 dia');
  assert.equal(documentCountdownLabel(12), 'vence em 12 dias');
  assert.equal(documentCountdownLabel(-1), 'vencido há 1 dia');
  assert.equal(documentCountdownLabel(-30), 'vencido há 30 dias');
});

test('uma emissão divergente da digitada pede conferência; o vencimento sugerido sai da emissão do formulário', () => {
  const reading = {
    issuedOn: { date: '2026-11-17', page: 1, excerpt: 'Emitido no dia 17/11/2026' },
    validityNotInformed: true as const,
  };
  const values = { ...EMPTY_DOCUMENT_FORM, type: 'CARTAO_CNPJ', issuedOn: '2026-11-01' };
  const { values: saved, needsReview } = applyDocumentDateReading(values, reading, { issuedOn: false, validUntil: false });
  assert.equal(needsReview, true);
  assert.equal(saved.issuedOn, '2026-11-01');
  assert.equal(saved.validUntil, '2026-12-31');
});

let nextId = 1;
const document = (overrides: Partial<VaultDocument> = {}): VaultDocument => ({
  id: nextId++,
  type: 'CERTIDAO_FGTS',
  personId: null,
  description: null,
  issuedOn: '2026-11-01',
  validUntil: '2026-12-01',
  fileName: 'certidao.pdf',
  fileType: 'application/pdf',
  fileSize: 120_000,
  status: 'VALID',
  daysToExpire: 40,
  current: true,
  createdAt: '2026-11-01T10:00:00-03:00',
  updatedAt: '2026-11-01T10:00:00-03:00',
  ...overrides,
});

const person = (overrides: Partial<VaultPerson> = {}): VaultPerson => ({
  id: 7,
  name: 'Ana Souza',
  cpf: '52998224725',
  roles: ['SOCIO', 'REPRESENTANTE'],
  jobTitle: 'Diretora',
  email: 'ana@exemplo.com',
  phone: '(98) 99999-0000',
  documentCount: 2,
  createdAt: '2026-11-01T10:00:00-03:00',
  ...overrides,
});

const NO_FILE = null;
const PDF_FILE = { name: 'a.pdf', size: 1000, type: 'application/pdf' };

test('situação: nomes e tons do selo', () => {
  assert.deepEqual(DOCUMENT_STATUS_LABELS, { VALID: 'Válido', EXPIRING: 'Vencendo', EXPIRED: 'Vencido' });
  assert.deepEqual(DOCUMENT_STATUS_TONES, { VALID: 'success', EXPIRING: 'warning', EXPIRED: 'danger' });
});

test('tamanho do arquivo em bytes, KB e MB', () => {
  assert.equal(fileSizeText(512), '512 B');
  assert.equal(fileSizeText(120_000), '117 KB');
  assert.equal(fileSizeText(1_572_864), '1,5 MB');
  assert.equal(fileSizeText(MAX_DOCUMENT_BYTES), '10,0 MB');
});

test('catálogo: nome do tipo (ou o código, se saiu do catálogo), título pelo tipo e tipos por dono sem arquivados e orçamento', () => {
  assert.equal(documentTypeName(TYPES, 'CERTIDAO_FGTS'), 'Certificado do FGTS');
  assert.equal(documentTypeName(TYPES, 'SUMIU'), 'SUMIU');
  assert.equal(documentTypeName(undefined, 'CERTIDAO_FGTS'), 'CERTIDAO_FGTS', 'catálogo ainda carregando');
  assert.equal(documentTitle({ type: 'OUTRO_EMPRESA', description: 'Matriz' }, TYPES), 'Alvará de funcionamento');
  assert.equal(documentTitle({ type: 'ATESTADO', description: 'Prefeitura' }, TYPES), 'Atestado', 'a descrição fica para a linha de detalhe');
  assert.deepEqual(typesOfOwner(TYPES, 'EMPRESA').map((item) => item.id), ['CONTRATO_SOCIAL', 'CERTIDAO_FGTS', 'ATESTADO', 'OUTRO_EMPRESA']);
  assert.deepEqual(typesOfOwner(TYPES, 'PESSOA').map((item) => item.id), ['DOCUMENTO_IDENTIDADE', 'PROCURACAO']);
  assert.deepEqual(typesOfOwner(undefined, 'PESSOA'), []);
});

test('agrupamento: o vigente de cada tipo na ordem do catálogo, com o histórico do mesmo tipo e da mesma pessoa', () => {
  const newFgts = document({ type: 'CERTIDAO_FGTS', current: true });
  const oldFgts = document({ type: 'CERTIDAO_FGTS', current: false, status: 'EXPIRED' });
  const oldestFgts = document({ type: 'CERTIDAO_FGTS', current: false, status: 'EXPIRED' });
  const social = document({ type: 'CONTRATO_SOCIAL', validUntil: '2030-01-01', daysToExpire: 1000 });
  const attestA = document({ type: 'ATESTADO' });
  const attestB = document({ type: 'ATESTADO' });
  const identityAna = document({ type: 'DOCUMENTO_IDENTIDADE', personId: 7 });
  const oldIdentityAna = document({ type: 'DOCUMENTO_IDENTIDADE', personId: 7, current: false });
  const identityBia = document({ type: 'DOCUMENTO_IDENTIDADE', personId: 8 });
  const unknownType = document({ type: 'SUMIU' });

  // Na ordem em que a API devolve: por tipo e pessoa, o mais recente primeiro.
  const entries = buildDocumentEntries(
    [attestA, attestB, newFgts, oldFgts, oldestFgts, social, identityAna, oldIdentityAna, identityBia, unknownType],
    TYPES,
  );
  assert.deepEqual(
    entries.map((entry) => [entry.document.id, entry.history.map((old) => old.id)]),
    [
      [social.id, []],
      [newFgts.id, [oldFgts.id, oldestFgts.id]],
      [attestA.id, []],
      [attestB.id, []],
      [identityAna.id, [oldIdentityAna.id]],
      [identityBia.id, []],
      [unknownType.id, []],
    ],
    'tipos pela ordem do catálogo; o que não está no catálogo, por último; o histórico não mistura pessoas',
  );
  assert.deepEqual(buildDocumentEntries([], TYPES), []);
  assert.deepEqual(buildDocumentEntries([newFgts], undefined).map((entry) => entry.document.id), [newFgts.id], 'catálogo ainda carregando');
});

test('grupo do documento: o do tipo; de pessoa é Pessoais e fora do catálogo fica a classificar', () => {
  assert.equal(documentCategory(TYPES[1]), 'Certidões');
  assert.equal(documentCategory(TYPES[1], { personId: null }), 'Certidões');
  assert.equal(documentCategory(TYPES[1], { personId: 7 }), 'Pessoais');
  assert.equal(documentCategory(TYPES[7]), 'Pessoais');
  assert.equal(documentCategory(undefined), 'A classificar');
});

test('grupos da habilitação: os dos vigentes e os dos tipos ativos da empresa, em ordem alfabética', () => {
  const declarationType = type('DECLARACAO', { page: 'declaracoes', group: 'CONTABEIS' });
  const types = [...TYPES, declarationType];
  assert.deepEqual(qualificationCategories([], types), ['Certidões', 'Empresa'], 'tipo de pessoa só conta com arquivo');
  assert.deepEqual(qualificationCategories(undefined, undefined), []);
  assert.deepEqual(qualificationCategories([
    document({ type: 'PROCURACAO', personId: 7 }), document({ type: 'SUMIU' }), document({ type: 'DECLARACAO' }),
  ], types), ['A classificar', 'Certidões', 'Empresa', 'Pessoais'], 'declaração não é da habilitação');
  const archived = [type('ANTIGO', { group: 'CONTABEIS', archived: true })];
  assert.deepEqual(qualificationCategories([], archived), []);
  assert.deepEqual(qualificationCategories([document({ type: 'ANTIGO' })], archived), ['Contábeis'], 'tipo arquivado com arquivo');
  assert.deepEqual(qualificationCategories([document({ type: 'ANTIGO', current: false })], archived), [], 'só o vigente conta');
});

test('documentos da empresa excluem arquivos de pessoas', () => {
  const company = document({ personId: null });
  const ana = document({ personId: 7 });
  const bia = document({ personId: 8 });
  assert.deepEqual(companyDocuments([company, ana, bia]), [company]);
  assert.deepEqual(companyDocuments(undefined), []);
});

test('arquivo: PDF, JPG e PNG até 10 MB; o tipo vem do navegador ou, sem ele, da extensão', () => {
  assert.equal(documentFileMimeType({ name: 'a.pdf', type: 'application/pdf' }), 'application/pdf');
  assert.equal(documentFileMimeType({ name: 'foto.JPEG', type: '' }), 'image/jpeg', 'sem tipo do navegador, a extensão decide');
  assert.equal(documentFileMimeType({ name: 'a.png', type: '' }), 'image/png');
  assert.equal(documentFileMimeType({ name: 'a.pdf', type: 'application/zip' }), null, 'o tipo informado vale mais que a extensão');
  assert.equal(documentFileMimeType({ name: 'a.txt', type: '' }), null);
  assert.equal(documentFileMimeType({ name: 'semextensao', type: '' }), null);

  assert.equal(validateDocumentFile(PDF_FILE), null);
  assert.equal(validateDocumentFile({ name: 'a.pdf', size: MAX_DOCUMENT_BYTES, type: 'application/pdf' }), null, 'exatamente 10 MB passa');
  assert.equal(validateDocumentFile({ name: 'a.pdf', size: MAX_DOCUMENT_BYTES + 1, type: 'application/pdf' }), FILE_SIZE_MESSAGE);
  assert.equal(validateDocumentFile({ name: 'a.docx', size: 10, type: 'application/msword' }), FILE_TYPE_MESSAGE);
  assert.equal(validateDocumentFile({ name: 'a.pdf', size: 0, type: 'application/pdf' }), 'O arquivo está vazio');
});

test('vencimento sugerido: 60 dias após a emissão válida', () => {
  assert.equal(suggestedValidUntil('2026-11-01'), '2026-12-31');
  assert.equal(suggestedValidUntil('2026-02-30'), '');
});

test('formulário de documento: tipo, pessoa, descrição, emissão e vencimento obrigatórios, ordem das datas e arquivo', () => {
  const form = { ...EMPTY_DOCUMENT_FORM, type: 'CERTIDAO_FGTS', issuedOn: '2026-11-01', validUntil: '2026-12-01' };
  assert.deepEqual(validateDocumentForm(form, PDF_FILE, TYPES, 'create'), {});
  assert.deepEqual(validateDocumentForm(EMPTY_DOCUMENT_FORM, PDF_FILE, TYPES, 'create'), { type: 'Escolha o tipo de documento' });
  assert.deepEqual(validateDocumentForm({ ...form, type: 'SUMIU' }, PDF_FILE, TYPES, 'create'), { type: 'Escolha o tipo de documento' });
  assert.deepEqual(validateDocumentForm({ ...form, validUntil: '' }, PDF_FILE, TYPES, 'create'), { validUntil: 'Informe o vencimento do documento' });
  assert.deepEqual(validateDocumentForm({ ...form, issuedOn: '' }, PDF_FILE, TYPES, 'create'), { issuedOn: 'Informe a data de emissão' });
  assert.deepEqual(validateDocumentForm({ ...form, issuedOn: '2026-12-02' }, PDF_FILE, TYPES, 'create'), { issuedOn: 'A emissão não pode ser depois do vencimento' });
  assert.deepEqual(validateDocumentForm(form, NO_FILE, TYPES, 'create'), { file: 'Escolha o arquivo do documento' });
  assert.deepEqual(validateDocumentForm(form, { name: 'a.zip', size: 10, type: 'application/zip' }, TYPES, 'create'), { file: FILE_TYPE_MESSAGE });

  // A descrição é opcional em todos os tipos, de até 120 caracteres.
  const generic = { ...form, type: 'OUTRO_EMPRESA' };
  assert.deepEqual(validateDocumentForm(generic, PDF_FILE, TYPES, 'create'), {});
  assert.deepEqual(validateDocumentForm({ ...generic, description: 'x'.repeat(121) }, PDF_FILE, TYPES, 'create'), { description: 'Até 120 caracteres' });

  // Tipo de pessoa: a pessoa é obrigatória ao guardar.
  const personal = { ...form, type: 'PROCURACAO' };
  assert.deepEqual(validateDocumentForm(personal, PDF_FILE, TYPES, 'create'), { personId: 'Escolha a pessoa do documento' });
  assert.deepEqual(validateDocumentForm({ ...personal, personId: '7' }, PDF_FILE, TYPES, 'create'), {});

  // Editar: o arquivo só entra se trocar; a pessoa e o tipo não mudam.
  assert.deepEqual(validateDocumentForm(form, NO_FILE, TYPES, 'edit'), {});
  assert.deepEqual(validateDocumentForm(personal, NO_FILE, TYPES, 'edit'), {});
  assert.deepEqual(validateDocumentForm(form, { name: 'a.zip', size: 10, type: 'application/zip' }, TYPES, 'edit'), { file: FILE_TYPE_MESSAGE });
});

test('corpo de guardar: o que ficou em branco não vai; a pessoa só nos tipos de pessoa', () => {
  const file = { name: 'a.pdf', data: 'data:application/pdf;base64,AAAA' };
  assert.deepEqual(
    JSON.parse(JSON.stringify(buildNewDocument({ type: 'CERTIDAO_FGTS', personId: '', description: '  ', issuedOn: '2026-11-01', validUntil: '2026-12-01' }, file, TYPES))),
    { type: 'CERTIDAO_FGTS', issuedOn: '2026-11-01', validUntil: '2026-12-01', file },
  );
  assert.deepEqual(
    JSON.parse(JSON.stringify(buildNewDocument({ type: 'PROCURACAO', personId: '7', description: ' Pregão 4/2026 ', issuedOn: '2026-11-01', validUntil: '2026-12-31' }, file, TYPES))),
    { type: 'PROCURACAO', personId: 7, description: 'Pregão 4/2026', issuedOn: '2026-11-01', validUntil: '2026-12-31', file },
  );
  assert.equal(
    'personId' in JSON.parse(JSON.stringify(buildNewDocument({ type: 'CERTIDAO_FGTS', personId: '7', description: '', issuedOn: '', validUntil: '2026-12-01' }, file, TYPES))),
    false,
    'tipo da empresa nunca manda a pessoa',
  );
});

test('corpo de editar: manda as datas e a descrição (vazio limpa) e o arquivo só se trocou', () => {
  const values = { ...EMPTY_DOCUMENT_FORM, type: 'CERTIDAO_FGTS', description: ' Matriz ', issuedOn: '2026-11-01', validUntil: '' };
  assert.deepEqual(buildDocumentChanges(values, null), { description: 'Matriz', issuedOn: '2026-11-01', validUntil: '' });
  const file = { name: 'b.png', data: 'data:image/png;base64,AAAA' };
  assert.deepEqual(buildDocumentChanges(values, file), { description: 'Matriz', issuedOn: '2026-11-01', validUntil: '', file });
  assert.deepEqual(
    documentFormFrom(document({ type: 'PROCURACAO', personId: 7, description: 'Pregão', issuedOn: '2026-12-01', validUntil: '2027-01-01' })),
    { type: 'PROCURACAO', personId: '7', description: 'Pregão', issuedOn: '2026-12-01', validUntil: '2027-01-01' },
  );
});

test('formulário de pessoa: nome, CPF válido e e-mail válido, se houver', () => {
  const emptyForm = { ...personFormFrom(undefined, formatCpf), roles: [] };
  const form = { ...emptyForm, name: 'Ana Souza', cpf: '529.982.247-25', roles: ['SOCIO'] };
  assert.deepEqual(validatePersonForm(form), {});
  assert.deepEqual(validatePersonForm(emptyForm), { name: 'Informe o nome da pessoa', cpf: 'Informe um CPF válido' });
  assert.deepEqual(validatePersonForm({ ...form, cpf: '111.111.111-11' }), { cpf: 'Informe um CPF válido' });
  assert.deepEqual(validatePersonForm({ ...form, name: 'a'.repeat(121) }), { name: 'Até 120 caracteres' });
  assert.deepEqual(validatePersonForm({ ...form, email: 'sem-arroba' }), { email: 'Informe um e-mail válido' });
  assert.deepEqual(validatePersonForm({ ...form, email: ' ana@exemplo.com ' }), {});
});

test('a marcação Representante liga e desliga o papel; sem papel, a pessoa vai como Equipe', () => {
  assert.deepEqual(withRepresentative(['EQUIPE'], true), ['REPRESENTANTE']);
  assert.deepEqual(withRepresentative(['REPRESENTANTE'], false), ['EQUIPE']);
  assert.deepEqual(withRepresentative(['SOCIO_ADMINISTRADOR'], true), ['SOCIO_ADMINISTRADOR', 'REPRESENTANTE']);
  assert.deepEqual(withRepresentative(['SOCIO', 'REPRESENTANTE'], false), ['SOCIO'], 'o papel de sócio, da Receita, fica');
  assert.deepEqual(withRepresentative(['REPRESENTANTE'], true), ['REPRESENTANTE'], 'sem repetir');
});

test('corpo da pessoa: apara os campos e omite os valores opcionais vazios', () => {
  const form = { name: ' Ana Souza ', cpf: '529.982.247-25', roles: ['SOCIO', 'REPRESENTANTE'], email: ' ana@exemplo.com ', phone: '' };
  assert.deepEqual(JSON.parse(JSON.stringify(buildNewPerson(form))), { name: 'Ana Souza', cpf: '52998224725', roles: ['SOCIO', 'REPRESENTANTE'], email: 'ana@exemplo.com' });
});

test('formulário usa nome e telefone da ficha e o e-mail do login', () => {
  const login = { name: 'Ana', phone: '999999999', cpf: '52998224725', email: 'login@exemplo.com' };
  assert.deepEqual(personFormFrom(person({ phone: '888888888' }), formatCpf, login), {
    name: 'Ana Souza',
    cpf: '529.982.247-25',
    roles: ['SOCIO', 'REPRESENTANTE'],
    email: 'login@exemplo.com',
    phone: '888888888',
  });
  assert.equal(personFormFrom(person({ phone: null }), formatCpf, login).phone, login.phone);
  assert.equal(personFormFrom(undefined, formatCpf, login).name, login.name);
});

test('papéis por extenso: na ordem da lista padrão; código desconhecido aparece como está', () => {
  const roles = [{ id: 'SOCIO', name: 'Sócio' }, { id: 'REPRESENTANTE', name: 'Representante' }, { id: 'EQUIPE', name: 'Equipe' }];
  assert.equal(personRolesText(['REPRESENTANTE', 'SOCIO'], roles), 'Sócio, Representante');
  assert.equal(personRolesText(['SOCIO', 'ANTIGO'], roles), 'Sócio, ANTIGO');
  assert.equal(personRolesText(['SOCIO'], undefined), 'SOCIO', 'lista ainda carregando');
  assert.equal(personRolesText([], roles), '');
});
test('históricos de um mesmo tipo e titular ficam separados por edital de origem', () => {
  const current = document({ type: 'CERTIDAO_FGTS', originNoticeId: 42 });
  const general = document({ type: 'CERTIDAO_FGTS' });
  const previous = document({ type: 'CERTIDAO_FGTS', originNoticeId: 42, current: false });
  const other = document({ type: 'CERTIDAO_FGTS', originNoticeId: 43, current: false });
  const entries = buildDocumentEntries([current, general, previous, other], TYPES);
  assert.deepEqual(entries.map(row => row.history.map(file => file.id)), [[previous.id], []]);
});
