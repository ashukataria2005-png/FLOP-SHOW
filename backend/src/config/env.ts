import dotenv from 'dotenv';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';

// Load .env from project root, backend folder, and parent directory if applicable
const rootEnvPath = path.resolve(process.cwd(), '.env');
const backendEnvPath = path.resolve(process.cwd(), 'backend', '.env');
const parentEnvPath = path.resolve(process.cwd(), '..', '.env');

dotenv.config({ path: rootEnvPath });
dotenv.config({ path: backendEnvPath });
if (fs.existsSync(parentEnvPath)) {
  dotenv.config({ path: parentEnvPath });
}

// Fallback constant for TMDB metadata API key if not set in environment
const DEFAULT_TMDB_API_KEY = '8374543294a7bc401f36d0833470074b';

const rawPort = process.env.PORT;
const parsedPort = rawPort ? parseInt(rawPort, 10) : 5000;
const port = isNaN(parsedPort) || parsedPort <= 0 ? 5000 : parsedPort;

const nodeEnv = process.env.NODE_ENV || 'development';
const isProd = nodeEnv === 'production';

// Parse allowed CORS origins from FRONTEND_URL, CLIENT_ORIGIN, ALLOWED_ORIGINS, CORS_ORIGIN
const defaultOrigins = [
  'https://mystakeindia.com',
  'https://www.mystakeindia.com',
  'https://flop-show.onrender.com',
  'https://flop-show-29a2.onrender.com',
  'https://flop-show-29a2.onrender.com',
  'https://flop-show.netlify.app',
  'capacitor://localhost',
  'ionic://localhost',
  'https://localhost',
];
const envOriginStrings = [
  process.env.FRONTEND_URL,
  process.env.CLIENT_ORIGIN,
  process.env.ALLOWED_ORIGINS,
  process.env.CORS_ORIGIN
];
const rawOrigins = [
  ...defaultOrigins,
  ...envOriginStrings
    .filter((val): val is string => Boolean(val && typeof val === 'string'))
    .flatMap(val => val.split(',').map(s => s.trim().replace(/\/+$/, '')))
].filter(Boolean);

const allowedOrigins = Array.from(new Set(rawOrigins));

// Fallback upload directory check
const defaultUploadDir = fs.existsSync(path.resolve(process.cwd(), 'backend', 'uploads'))
  ? path.resolve(process.cwd(), 'backend', 'uploads')
  : path.resolve(process.cwd(), 'uploads');

// Database configuration
// Local: SQLite file path (default)
// Production: PostgreSQL connection URL (e.g. Supabase, Neon, Render Postgres)
const rawDatabaseUrl = process.env.DATABASE_URL?.trim() || '';
const isPostgres = Boolean(
  rawDatabaseUrl && (rawDatabaseUrl.startsWith('postgres://') || rawDatabaseUrl.startsWith('postgresql://'))
);

const DEV_PLACEHOLDER_JWT_SECRET = 'flopshow_super_secret_dev_key_2026_change_in_production';
const WEAK_JWT_SECRETS = new Set([
  DEV_PLACEHOLDER_JWT_SECRET,
  'secret',
  'changeme',
  'password',
  'jwt_secret',
  'dev_secret',
  'test',
  'flopshow_secret',
]);
const rawEnvJwtSecret = (process.env.JWT_SECRET || '').trim();
const resolvedJwtSecret = rawEnvJwtSecret || DEV_PLACEHOLDER_JWT_SECRET;
const resolvedPlaybackSigningSecret =
  process.env.PLAYBACK_SIGNING_SECRET?.trim() ||
  crypto
    .createHmac('sha256', resolvedJwtSecret)
    .update('flopshow-playback-signing-v1')
    .digest('hex');

export function validateSecurityConfig(): void {
  if (!isProd) return;
  if (!rawEnvJwtSecret) {
    throw new Error(
      '[Security] FATAL: JWT_SECRET environment variable must be set in production.'
    );
  }
  if (WEAK_JWT_SECRETS.has(rawEnvJwtSecret.toLowerCase()) || rawEnvJwtSecret.length < 32) {
    throw new Error(
      '[Security] FATAL: JWT_SECRET is too weak or uses a default placeholder. Provide a strong random secret (>= 32 chars) in production.'
    );
  }
}

export const config = {
  port,
  host: process.env.HOST || '0.0.0.0',
  nodeEnv,
  isProd,
  frontendUrl: process.env.FRONTEND_URL || process.env.CLIENT_ORIGIN || 'https://flop-show-29a2.onrender.com',
  allowedOrigins,
  // Database configuration
  databaseUrl: rawDatabaseUrl,
  isPostgres,
  databaseType: isPostgres ? ('postgres' as const) : ('sqlite' as const),
  databasePath: process.env.DATABASE_PATH
    ? path.resolve(process.cwd(), process.env.DATABASE_PATH)
    : path.resolve(process.cwd(), 'backend', 'data', 'flopshow.db'),
  uploadDir: process.env.UPLOAD_DIR
    ? path.resolve(process.cwd(), process.env.UPLOAD_DIR)
    : defaultUploadDir,
  jwtSecret: resolvedJwtSecret,
  playbackSigningSecret: resolvedPlaybackSigningSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '180d',
  refreshTokenTtlDays: Math.max(1, parseInt(process.env.REFRESH_TOKEN_TTL_DAYS || '180', 10) || 180),
  adminId: process.env.ADMIN_ID || 'Admin',
  adminPassword: process.env.ADMIN_PASSWORD || 'Kataria2005#',
  devAdminEmail: process.env.DEV_ADMIN_EMAIL || 'admin@flopshow.tv',
  devAdminPassword: process.env.DEV_ADMIN_PASSWORD || '',
  tmdbApiKey: (process.env.TMDB_API_KEY || DEFAULT_TMDB_API_KEY).trim(),
  omdbApiKey: process.env.OMDB_API_KEY || 'trilogy',
  cloudinaryCloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
  cloudinaryApiKey: process.env.CLOUDINARY_API_KEY || '',
  cloudinaryApiSecret: process.env.CLOUDINARY_API_SECRET || '',
  // Source Engine v2 (self-hosted TMDB-Embed-API, public no-auth endpoint)
  sourceApiUrl: (process.env.SOURCE_API_URL || 'https://flopshow-api.onrender.com').trim().replace(/\/+$/, ''),
  // Telegram Payment Alert & 1-Click Bot Integration
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN?.trim() || '',
  telegramAdminChatId: process.env.TELEGRAM_ADMIN_CHAT_ID?.trim() || '',
  backendBaseUrl:
    process.env.BACKEND_BASE_URL?.trim() ||
    process.env.RENDER_EXTERNAL_URL?.trim() ||
    'https://flop-show-29a2.onrender.com',
};

export function isSourceEngineConfigured(): boolean {
  return Boolean(config.sourceApiUrl && /^https?:\/\//i.test(config.sourceApiUrl));
}

export function isTelegramConfigured(): boolean {
  return Boolean(config.telegramBotToken && config.telegramAdminChatId);
}




