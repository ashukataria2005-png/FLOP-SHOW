import fs from 'fs';
import path from 'path';

export interface ErrorLogEntry {
  source: 'server' | 'client' | 'player';
  context?: string;
  route?: string;
  tmdbId?: string;
  provider?: string;
  httpStatus?: number;
  message: string;
  stack?: string;
  meta?: Record<string, unknown>;
}

const LOG_PATHS = [
  path.resolve(process.cwd(), 'backend', 'logs', 'error_log.log'),
  path.resolve(process.cwd(), 'error_log'),
];

export function writeInternalErrorLog(entry: ErrorLogEntry): void {
  const timestamp = new Date().toISOString();
  const lines = [
    `[${timestamp}] [${entry.source.toUpperCase()}]${entry.context ? ` [${entry.context}]` : ''}`,
    `  route: ${entry.route || '-'} | tmdbId: ${entry.tmdbId || '-'} | provider: ${entry.provider || '-'} | status: ${entry.httpStatus ?? '-'}`,
    `  message: ${entry.message}`,
  ];
  if (entry.meta && Object.keys(entry.meta).length > 0) {
    lines.push(`  meta: ${JSON.stringify(entry.meta)}`);
  }
  if (entry.stack) {
    lines.push(`  stack: ${entry.stack.replace(/\r?\n/g, ' \\n ')}`);
  }
  lines.push('---');
  const payload = lines.join('\n') + '\n';

  for (const logPath of LOG_PATHS) {
    try {
      const dir = path.dirname(logPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.appendFileSync(logPath, payload, 'utf8');
    } catch {
      // Never crash request flow if filesystem is read-only
    }
  }
}
