import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { closeLocalTestDatabase, createTestAccount, databaseTestsSkipReason, withRollback } from '../collector/dbTestSupport';
import { tenderDocumentTypes } from '../db/schema';
import { SYSTEM_DOCUMENT_TYPES } from '../domains';
import { listDocumentTypes } from './documentTypes';

// Vínculo com a empresa e Certificação deixam de ser tipos padrão (plano .plans/ficha-so-documentos-principais.md): a 0039
// os arquiva em cada conta, e a lista da conta não pode regravá-los como padrão. Banco local, numa transação desfeita.

const MIGRATION_0039 = readFileSync(path.join(__dirname, '..', '..', 'migrations', '0039_archive_optional_personal_types.sql'), 'utf8');
const RETIRED = ['CERTIFICACAO', 'VINCULO_EMPRESA'];

describe('tipos de documento: 0039 (banco local)', { skip: databaseTestsSkipReason }, () => {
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
      assert.deepEqual(catalog.filter((type) => type.system).map((type) => type.id).sort(),
        SYSTEM_DOCUMENT_TYPES.map((type) => type.id).sort(), 'os 7 tipos padrão seguem ativos e sem os dois');
    });
  });
});
