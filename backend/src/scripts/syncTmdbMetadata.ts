import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), 'backend', '.env') });

import { getAdapter } from '../db/adapter.js';
import { runMigrationsAsync } from '../db/migrator.js';
import { syncAllTmdbMetadata } from '../services/catalogSyncService.js';

async function main() {
  const onlyIncomplete = process.argv.includes('--incomplete');
  const limitArg = process.argv.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? parseInt(limitArg.split('=')[1], 10) : undefined;

  getAdapter();
  await runMigrationsAsync();

  console.log('[syncTmdbMetadata] Syncing real TMDB runtimes, seasons, and episode counts...');
  const summary = await syncAllTmdbMetadata({ onlyIncomplete, limit, concurrency: 8 });
  console.log('[syncTmdbMetadata] Complete:', JSON.stringify(summary, null, 2));

  process.exit(0);
}

main().catch((err) => {
  console.error('[syncTmdbMetadata] Error:', err);
  process.exit(1);
});
