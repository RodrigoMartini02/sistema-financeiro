import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import { closeLocalTestDatabase, createTestAccount, databaseTestsSkipReason, withRollback } from '../collector/dbTestSupport';
import { tenderDocumentTypes } from '../db/schema';
import { SYSTEM_DOCUMENT_TYPES, type DocumentTypeDefinition } from '../domains';
import { listDocumentTypes } from './documentTypes';

// Tipos padrão gravados em cada conta. Banco local, numa transação desfeita.

// Vínculo com a empresa e Certificação deixam de ser tipos padrão (plano .plans/ficha-so-documentos-principais.md): a 0039
// os arquiva em cada conta, e a lista da conta não pode regravá-los como padrão.
const MIGRATION_0039 = readFileSync(path.join(__dirname, '..', '..', 'migrations', '0039_archive_optional_personal_types.sql'), 'utf8');
const RETIRED = ['CERTIFICACAO', 'VINCULO_EMPRESA'];

const byId = (a: DocumentTypeDefinition, b: DocumentTypeDefinition) => a.id.localeCompare(b.id);
const standardTypes = [...SYSTEM_DOCUMENT_TYPES].sort(byId);

describe('tipos de documento (banco local)', { skip: databaseTestsSkipReason }, () => {
  after(closeLocalTestDatabase);

  test('depois da 0039, os dois ficam arquivados e comuns, e a lista da conta não os volta para padrão', async () => {
    await withRollback(async (tx) => {
      const { accountId } = await createTestAccount(tx, 'tipos-0039');
      // Como a 0035 deixou toda conta: os dois gravados como tipos padrão.
      await tx.insert(tenderDocumentTypes).values([
        { accountId, id: 'VINCULO_EMPRESA', name: 'Vínculo com a empresa', page: 'habilitacao', group: 'PESSOAIS', system: true },
        { accountId, id: 'CERTIFICACAO', name: 'Certificação', page: 'habilitacao', group: 'PESSOAIS', system: true },
      ]);

      await tx.execute(sql.raw(MIGRATION_0039));

      const catalog = await listDocumentTypes(tx, accountId);
      const retired = catalog.filter((type) => RETIRED.includes(type.id)).map(({ id, system, archived }) => ({ id, system, archived }));
      assert.deepEqual(retired, [
        { id: 'CERTIFICACAO', system: false, archived: true },
        { id: 'VINCULO_EMPRESA', system: false, archived: true },
      ]);
      assert.deepEqual(catalog.filter((type) => type.system).sort(byId), standardTypes, 'os tipos padrão seguem ativos e sem os dois');
    });
  });

  test('a lista grava na conta os 33 tipos padrão e renomeia o tipo dela que tem o nome de um padrão', async () => {
    await withRollback(async (tx) => {
      const { accountId } = await createTestAccount(tx, 'tipos-lista');
      const { accountId: otherId } = await createTestAccount(tx, 'tipos-lista-outra');
      const own = { id: 'TALVARA', name: 'Alvará de localização e funcionamento', page: 'habilitacao', group: 'EMPRESA' } as const;
      for (const id of [accountId, otherId]) await tx.delete(tenderDocumentTypes).where(eq(tenderDocumentTypes.accountId, id));
      await tx.insert(tenderDocumentTypes).values([
        { accountId, id: 'CONTRATO_SOCIAL', name: 'Contrato Social', page: 'habilitacao', group: 'EMPRESA', system: true },
        { accountId, ...own },
        { accountId: otherId, ...own },
      ]);

      const catalog = await listDocumentTypes(tx, accountId);
      assert.deepEqual(catalog.filter((type) => type.system).sort(byId), standardTypes);
      assert.equal(catalog.find((type) => type.id === own.id)?.name, 'Alvará de localização e funcionamento — da conta');
      assert.deepEqual(await listDocumentTypes(tx, accountId), catalog, 'a segunda leitura não muda nada');

      const others = await tx.select({ id: tenderDocumentTypes.id, name: tenderDocumentTypes.name }).from(tenderDocumentTypes)
        .where(eq(tenderDocumentTypes.accountId, otherId));
      assert.deepEqual(others, [{ id: own.id, name: own.name }], 'a outra conta não muda');
    });
  });
});
