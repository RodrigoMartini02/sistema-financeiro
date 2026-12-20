import { loadEnvironment } from '../config/environment';
import { loadCollectorConfig } from './config';
import { createCollectorDatabase } from './database';
import { findImplausibleSourceDates, repairImplausibleSourceDates } from './sourceDateRepair';

// Reparo das datas impossíveis das fontes municipais (ver sourceDateRepair.ts).
//   npm run repair:source-dates            só lista o que seria alterado
//   npm run repair:source-dates -- --apply deixa essas datas vazias (escreve no banco: só com confirmação)

const usage = 'npm run repair:source-dates -- [--apply]';

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) { console.log(usage); return; }
  if (args.some((arg) => arg !== '--apply')) throw new Error(usage);
  const apply = args.includes('--apply');
  if (process.env['DOTENV_CONFIG_PATH']) loadEnvironment(process.env);
  const config = loadCollectorConfig(process.env);
  const { pool, db } = createCollectorDatabase(config.databaseUrl);
  try {
    const found = await findImplausibleSourceDates(db);
    for (const row of found) console.log(JSON.stringify({ implausible: row }));
    if (!found.length) console.log(JSON.stringify({ msg: 'nenhuma data impossível' }));
    if (apply && found.length) console.log(JSON.stringify({ repaired: await repairImplausibleSourceDates(db) }));
    else if (found.length) console.log(JSON.stringify({ msg: 'nada alterado; use --apply para deixar essas datas vazias' }));
  } finally {
    await pool.end();
  }
}

if (require.main === module) main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Falha no reparo das datas.');
  process.exitCode = 1;
});
