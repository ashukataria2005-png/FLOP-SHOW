import { createServer } from './server.js';
import { runMigrationsAsync } from './db/migrator.js';
import { seedDatabase } from './db/seed.js';
import { config, validateSecurityConfig } from './config/env.js';
import { telegramService } from './services/telegramService.js';
import { metadataCron } from './jobs/metadataCron.js';
import { ensureMinimumCatalogOnBoot } from './services/catalogSyncService.js';
import { startMetadataEnricherWorker, stopMetadataEnricherWorker } from './services/metadataEnricherWorker.js';
import { startHeroAutoRotationScheduler, stopHeroAutoRotationScheduler } from './services/homeCurationService.js';

async function start() {
  try {
    validateSecurityConfig();
    console.log('------------------------------------------------------------');
    console.log('Starting FLOPSHOW Backend Services...');
    console.log(`Environment: ${config.nodeEnv}`);
    console.log(`Database Mode: ${config.databaseType.toUpperCase()}${config.isPostgres ? ' (PostgreSQL via DATABASE_URL)' : ' (Local SQLite active)'}`);
    if (!config.isPostgres) console.log(`SQLite Path: ${config.databasePath}`);
    console.log('------------------------------------------------------------');

    // Run schema migrations automatically on startup (async for both SQLite and PostgreSQL)
    const migrationResult = await runMigrationsAsync();
    console.log(`Migrations check: ${migrationResult.applied.length} applied (${migrationResult.total} total)`);

    // Seed system accounts (admin + demo) — idempotent, safe to run on every startup
    await seedDatabase();
    console.log('✓ System accounts verified (admin + demo)');

    const app = createServer();

    const host = config.host || '0.0.0.0';
    const server = app.listen(config.port, host, () => {
      const displayHost = host === '0.0.0.0' ? 'localhost' : host;
      console.log(`✓ FLOPSHOW API Server running at http://${displayHost}:${config.port} (bound to ${host}:${config.port})`);
      console.log(`  Health check: http://${displayHost}:${config.port}/api/health`);
      console.log(`  Content catalog: http://${displayHost}:${config.port}/api/content`);
      console.log('------------------------------------------------------------');

      // Seed default Telegram credentials if unset in app_settings and register webhook
      telegramService.initDefaultTelegramSettings().catch(tgErr => {
        console.warn('[Telegram Bot] Startup init warning:', tgErr?.message || tgErr);
      });

      // Auto-start Metadata Ingestion Cron Scheduler (every 6 hours)
      metadataCron.start().catch(cronErr => {
        console.warn('[MetadataCron] Auto-start warning:', (cronErr as Error)?.message || cronErr);
      });

      // Non-blocking boot check: populate >= 2000 titles & sync incomplete TMDB metadata
      setTimeout(() => {
        ensureMinimumCatalogOnBoot().catch(() => {});
      }, 8000);

      // Autonomous 24/7 1-minute TMDB metadata enricher with persistent checklist
      startMetadataEnricherWorker();
      // Hourly check for 24-hour automated Hero Banner rotation
      startHeroAutoRotationScheduler();
    });

    // Graceful shutdown
    const handleShutdown = () => {
      console.log('Shutting down FLOPSHOW Backend...');
      metadataCron.stop();
      stopMetadataEnricherWorker();
      stopHeroAutoRotationScheduler();
      server.close(() => {
        console.log('Server closed.');
        process.exit(0);
      });
    };

    process.on('SIGINT', handleShutdown);
    process.on('SIGTERM', handleShutdown);
  } catch (err) {
    console.error('Fatal error starting FLOPSHOW backend:', err);
    process.exit(1);
  }
}

start();
