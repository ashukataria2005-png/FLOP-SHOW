import { getAdapter, DbAdapter } from '../db/adapter.js';

export interface PurchaseRecord {
  id: string;
  user_id: string;
  content_id: string;
  canonical_content_id?: string | null;
  tmdb_id?: string | null;
  amount_paid: number;
  status: 'COMPLETED' | 'REFUNDED' | 'FAILED';
  purchased_at: string;
  expires_at?: string | null;
  is_expired?: boolean;
  days_remaining?: number;
  title?: string;
  poster?: string;
  type?: string;
  slug?: string;
}

function buildContentIdCandidates(rawId: string): { raw: string; numericTmdb: string | null } {
  const raw = String(rawId || '').trim();
  const match = raw.match(/^(?:tmdb-(?:tv|movie)-)?(\d+)$/i);
  return {
    raw,
    numericTmdb: match ? match[1] : null,
  };
}

export const purchaseRepository = {
  async resolveCanonicalContentId(rawContentId: string, adapter?: DbAdapter): Promise<string> {
    const db = adapter || getAdapter();
    const { raw, numericTmdb } = buildContentIdCandidates(rawContentId);
    if (!raw) return '';

    if (numericTmdb) {
      const { rows } = await db.query(
        `SELECT id FROM content
         WHERE id = ? OR slug = ? OR CAST(tmdb_id AS TEXT) = ?
            OR id = ? OR id = ?
         LIMIT 1;`,
        [raw, raw, numericTmdb, `tmdb-tv-${numericTmdb}`, `tmdb-movie-${numericTmdb}`]
      );
      if (rows[0]) return String((rows[0] as { id: string }).id);
    } else {
      const { rows } = await db.query(
        `SELECT id FROM content WHERE id = ? OR slug = ? LIMIT 1;`,
        [raw, raw]
      );
      if (rows[0]) return String((rows[0] as { id: string }).id);
    }
    return raw;
  },

  async createPurchase(
    purchase: {
      id: string;
      userId: string;
      contentId: string;
      amountPaid: number;
      status?: 'COMPLETED' | 'REFUNDED' | 'FAILED';
      purchasedAt: string;
      expiresAt?: string | null;
    },
    adapter?: DbAdapter
  ): Promise<void> {
    const db = adapter || getAdapter();
    const status = purchase.status || 'COMPLETED';

    // Resolve to primary key content.id in case slug or TMDB id/prefix was passed
    const { raw, numericTmdb } = buildContentIdCandidates(purchase.contentId);
    const targetContentId = await this.resolveCanonicalContentId(purchase.contentId, db);

    // Check if an existing purchase row exists for this user and content (across canonical id, raw id, or tmdb variants)
    const { rows: existingRows } = await db.query(
      numericTmdb
        ? `SELECT id FROM purchases
           WHERE user_id = ?
             AND (content_id = ? OR content_id = ? OR content_id = ? OR content_id = ? OR content_id = ?)
           LIMIT 1;`
        : `SELECT id FROM purchases WHERE user_id = ? AND (content_id = ? OR content_id = ?) LIMIT 1;`,
      numericTmdb
        ? [purchase.userId, targetContentId, raw, numericTmdb, `tmdb-tv-${numericTmdb}`, `tmdb-movie-${numericTmdb}`]
        : [purchase.userId, targetContentId, raw]
    );

    if (existingRows.length > 0) {
      // Update existing purchase with new validity and amount
      await db.run(
        `UPDATE purchases
         SET amount_paid = ?, status = ?, purchased_at = ?, expires_at = ?, content_id = ?
         WHERE id = ?;`,
        [
          purchase.amountPaid,
          status,
          purchase.purchasedAt,
          purchase.expiresAt || null,
          targetContentId,
          (existingRows[0] as any).id,
        ]
      );
    } else {
      await db.run(
        `INSERT INTO purchases (id, user_id, content_id, amount_paid, status, purchased_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, content_id) DO UPDATE SET
           amount_paid = EXCLUDED.amount_paid,
           status = EXCLUDED.status,
           purchased_at = EXCLUDED.purchased_at,
           expires_at = EXCLUDED.expires_at;`,
        [
          purchase.id,
          purchase.userId,
          targetContentId,
          purchase.amountPaid,
          status,
          purchase.purchasedAt,
          purchase.expiresAt || null,
        ]
      );
    }
  },

  /**
   * Server-side entitlement check:
   * Purchase is active strictly if status is COMPLETED and expires_at > CURRENT_TIMESTAMP.
   * Matches canonical content.id, slug, tmdb_id, and tmdb-tv-/tmdb-movie- prefixes.
   */
  async isOwned(userId: string, contentId: string, adapter?: DbAdapter): Promise<boolean> {
    const db = adapter || getAdapter();
    const now = new Date().toISOString();
    const { raw, numericTmdb } = buildContentIdCandidates(contentId);
    if (!raw) return false;

    const { rows } = await db.query(
      numericTmdb
        ? `SELECT 1 FROM purchases p
           LEFT JOIN content c ON (
             p.content_id = c.id
             OR p.content_id = c.slug
             OR (c.tmdb_id IS NOT NULL AND (
               p.content_id = CAST(c.tmdb_id AS TEXT)
               OR p.content_id = ('tmdb-tv-' || CAST(c.tmdb_id AS TEXT))
               OR p.content_id = ('tmdb-movie-' || CAST(c.tmdb_id AS TEXT))
             ))
           )
           WHERE p.user_id = ?
             AND (
               p.content_id = ? OR p.content_id = ? OR p.content_id = ? OR p.content_id = ?
               OR c.id = ? OR c.slug = ?
               OR (c.tmdb_id IS NOT NULL AND CAST(c.tmdb_id AS TEXT) = ?)
             )
             AND p.status = 'COMPLETED'
             AND p.expires_at IS NOT NULL
             AND p.expires_at > ?
           LIMIT 1;`
        : `SELECT 1 FROM purchases p
           LEFT JOIN content c ON (p.content_id = c.id OR p.content_id = c.slug)
           WHERE p.user_id = ?
             AND (p.content_id = ? OR c.id = ? OR c.slug = ?)
             AND p.status = 'COMPLETED'
             AND p.expires_at IS NOT NULL
             AND p.expires_at > ?
           LIMIT 1;`,
      numericTmdb
        ? [
            userId,
            raw,
            numericTmdb,
            `tmdb-tv-${numericTmdb}`,
            `tmdb-movie-${numericTmdb}`,
            raw,
            raw,
            numericTmdb,
            now,
          ]
        : [userId, raw, raw, raw, now]
    );
    return rows.length > 0;
  },

  /**
   * Get all user purchases with expiry details, canonical IDs, and active status.
   */
  async getPurchasesByUser(userId: string): Promise<PurchaseRecord[]> {
    const db = getAdapter();
    const { rows } = await db.query(
      `SELECT p.*, c.id AS canonical_content_id, c.tmdb_id, c.title, c.poster, c.type, c.slug
       FROM purchases p
       LEFT JOIN content c ON (
         p.content_id = c.id
         OR p.content_id = c.slug
         OR (c.tmdb_id IS NOT NULL AND (
           p.content_id = CAST(c.tmdb_id AS TEXT)
           OR p.content_id = ('tmdb-tv-' || CAST(c.tmdb_id AS TEXT))
           OR p.content_id = ('tmdb-movie-' || CAST(c.tmdb_id AS TEXT))
         ))
       )
       WHERE p.user_id = ? AND p.status = 'COMPLETED'
       ORDER BY p.purchased_at DESC;`,
      [userId]
    );

    const now = Date.now();
    return (rows as any[]).map(p => {
      const expiresAt = p.expires_at || (p.purchased_at ? new Date(new Date(p.purchased_at).getTime() + 30 * 24 * 60 * 60 * 1000).toISOString() : null);
      const isExpired = expiresAt ? new Date(expiresAt).getTime() <= now : true;
      const daysRemaining = expiresAt
        ? Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / (1000 * 60 * 60 * 24)))
        : 0;

      return {
        ...p,
        content_id: p.canonical_content_id || p.content_id,
        canonical_content_id: p.canonical_content_id || p.content_id,
        tmdb_id: p.tmdb_id ? String(p.tmdb_id) : null,
        expires_at: expiresAt,
        is_expired: isExpired,
        days_remaining: daysRemaining,
      };
    });
  },
};
