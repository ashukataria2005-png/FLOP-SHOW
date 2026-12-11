import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), 'backend', '.env') });

import { getAdapter } from '../db/adapter.js';
import { runMigrationsAsync } from '../db/migrator.js';
import { expandCatalogTo2000 } from '../services/catalogSyncService.js';

async function main() {
  const targetArg = Number(process.argv[2]);
  const targetTotal = Number.isFinite(targetArg) && targetArg >= 2000 ? targetArg : 2080;

  getAdapter();
  await runMigrationsAsync();

  console.log(`[expandCatalog2000] Expanding catalog to >= ${targetTotal} titles (Indian + Global)...`);
  const summary = await expandCatalogTo2000(targetTotal);
  console.log('[expandCatalog2000] Complete:', JSON.stringify(summary, null, 2));

  process.exit(0);
}

main().catch((err) => {
  console.error('[expandCatalog2000] Error:', err);
  process.exit(1);
});
