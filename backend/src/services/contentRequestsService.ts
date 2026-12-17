import crypto from 'crypto';
import { getAdapter } from '../db/adapter.js';

export type ContentRequestType = 'movie' | 'series';
export type ContentRequestStatus = 'pending' | 'added' | 'rejected';

export interface ContentRequestRecord {
  id: string;
  user_id: string;
  title: string;
  type: ContentRequestType;
  language: string;
  year_or_note: string;
  status: ContentRequestStatus;
  admin_note: string;
  created_at: string;
  updated_at: string;
  user_name?: string | null;
  user_email?: string | null;
  user_phone?: string | null;
}

let tableEnsured = false;

async function ensureContentRequestsTable(): Promise<void> {
  if (tableEnsured) return;
  const db = getAdapter();
  await db.run(`
    CREATE TABLE IF NOT EXISTS content_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'movie',
      language TEXT NOT NULL DEFAULT 'Hindi',
      year_or_note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      admin_note TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  await db
    .run(`CREATE INDEX IF NOT EXISTS idx_content_requests_user_created ON content_requests(user_id, created_at);`)
    .catch(() => {});
  await db
    .run(`CREATE INDEX IF NOT EXISTS idx_content_requests_status_created ON content_requests(status, created_at);`)
    .catch(() => {});
  tableEnsured = true;
}

export const contentRequestsService = {
  async createRequest(
    userId: string,
    input: {
      title: string;
      type?: string;
      language?: string;
      yearOrNote?: string;
    }
  ): Promise<ContentRequestRecord> {
    await ensureContentRequestsTable();
    const db = getAdapter();

    const cleanTitle = (input.title || '').trim().slice(0, 140);
    if (!cleanTitle || cleanTitle.length < 2) {
      const err = new Error('Please enter the Movie or Web Series name (at least 2 characters).');
      (err as any).statusCode = 400;
      throw err;
    }

    const reqType: ContentRequestType =
      String(input.type || '').trim().toLowerCase() === 'series' ? 'series' : 'movie';
    const cleanLanguage = (input.language || 'Hindi').trim().slice(0, 40) || 'Hindi';
    const cleanNote = (input.yearOrNote || '').trim().slice(0, 240);

    // Light anti-spam check: prevent identical pending request or > 6 requests in 1 hour
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { rows: recentRows } = await db.query(
      `SELECT id, title, status FROM content_requests WHERE user_id = ? AND created_at >= ?;`,
      [userId, oneHourAgo]
    );

    if (recentRows.length >= 6) {
      const err = new Error('You can submit up to 6 requests per hour. Please wait a little while.');
      (err as any).statusCode = 429;
      throw err;
    }

    const duplicate = (recentRows as any[]).find(
      (r) =>
        r.status === 'pending' &&
        String(r.title || '').trim().toLowerCase() === cleanTitle.toLowerCase()
    );
    if (duplicate) {
      const err = new Error(`"${cleanTitle}" is already in your pending request queue!`);
      (err as any).statusCode = 409;
      throw err;
    }

    const id = `creq_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();

    await db.run(
      `INSERT INTO content_requests (id, user_id, title, type, language, year_or_note, status, admin_note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', '', ?, ?);`,
      [id, userId, cleanTitle, reqType, cleanLanguage, cleanNote, now, now]
    );

    const { rows } = await db.query(`SELECT * FROM content_requests WHERE id = ? LIMIT 1;`, [id]);
    return rows[0] as ContentRequestRecord;
  },

  async listUserRequests(userId: string): Promise<ContentRequestRecord[]> {
    await ensureContentRequestsTable();
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT * FROM content_requests WHERE user_id = ? ORDER BY created_at DESC LIMIT 50;`,
      [userId]
    );
    return rows as ContentRequestRecord[];
  },

  async listAdminRequests(statusFilter?: string): Promise<{
    requests: ContentRequestRecord[];
    counts: { pending: number; added: number; rejected: number; total: number };
  }> {
    await ensureContentRequestsTable();
    const db = getAdapter();

    const normStatus = (statusFilter || '').trim().toLowerCase();
    const validFilter = normStatus === 'pending' || normStatus === 'added' || normStatus === 'rejected';

    const { rows } = await db.query(
      validFilter
        ? `SELECT cr.*, u.name as user_name, u.email as user_email, u.phone as user_phone
           FROM content_requests cr
           LEFT JOIN users u ON cr.user_id = u.id
           WHERE cr.status = ?
           ORDER BY cr.created_at DESC
           LIMIT 200;`
        : `SELECT cr.*, u.name as user_name, u.email as user_email, u.phone as user_phone
           FROM content_requests cr
           LEFT JOIN users u ON cr.user_id = u.id
           ORDER BY CASE WHEN cr.status = 'pending' THEN 0 ELSE 1 END, cr.created_at DESC
           LIMIT 200;`,
      validFilter ? [normStatus] : []
    );

    const { rows: countRows } = await db.query(
      `SELECT
         COUNT(*) as total,
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending_count,
         SUM(CASE WHEN status = 'added' THEN 1 ELSE 0 END) as added_count,
         SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected_count
       FROM content_requests;`
    );
    const stats = (countRows?.[0] as any) || {};

    return {
      requests: rows as ContentRequestRecord[],
      counts: {
        pending: Number(stats.pending_count || 0),
        added: Number(stats.added_count || 0),
        rejected: Number(stats.rejected_count || 0),
        total: Number(stats.total || 0),
      },
    };
  },

  async updateRequestStatus(
    id: string,
    status: ContentRequestStatus,
    adminNote?: string
  ): Promise<ContentRequestRecord> {
    await ensureContentRequestsTable();
    const db = getAdapter();
    const cleanStatus: ContentRequestStatus =
      status === 'added' || status === 'rejected' ? status : 'pending';
    const cleanNote = typeof adminNote === 'string' ? adminNote.trim().slice(0, 240) : '';
    const now = new Date().toISOString();

    await db.run(
      `UPDATE content_requests SET status = ?, admin_note = ?, updated_at = ? WHERE id = ?;`,
      [cleanStatus, cleanNote, now, id]
    );

    const { rows } = await db.query(
      `SELECT cr.*, u.name as user_name, u.email as user_email, u.phone as user_phone
       FROM content_requests cr
       LEFT JOIN users u ON cr.user_id = u.id
       WHERE cr.id = ? LIMIT 1;`,
      [id]
    );
    if (!rows[0]) {
      const err = new Error('Content request not found.');
      (err as any).statusCode = 404;
      throw err;
    }
    return rows[0] as ContentRequestRecord;
  },
};
