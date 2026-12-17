import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Film,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Tv,
  XCircle,
} from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  adminBadgeStyle,
  adminHeaderWrapStyle,
  adminInnerCardStyle,
  adminInputStyle,
  adminSecondaryBtnStyle,
} from './adminUiStyles';

interface AdminContentRequestRow {
  id: string;
  user_id: string;
  user_name?: string | null;
  user_email?: string | null;
  user_phone?: string | null;
  title: string;
  type: 'MOVIE' | 'SERIES';
  language: string;
  year_or_note?: string | null;
  status: 'pending' | 'added' | 'rejected';
  admin_note?: string | null;
  created_at: string;
  updated_at: string;
}

export const AdminContentRequestsPage: React.FC = () => {
  const { showToast } = useApp();
  const [requests, setRequests] = useState<AdminContentRequestRow[]>([]);
  const [counts, setCounts] = useState({ total: 0, pending: 0, added: 0, rejected: 0 });
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'pending' | 'added' | 'rejected'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  const loadRequests = async (status = statusFilter) => {
    setLoading(true);
    try {
      const res = await api.admin.contentRequests.list(status);
      setRequests(Array.isArray(res?.requests) ? res.requests : []);
      if (res?.counts) setCounts(res.counts);
      const nextNotes: Record<string, string> = {};
      for (const r of res?.requests || []) {
        nextNotes[r.id] = r.admin_note || '';
      }
      setNoteDrafts((prev) => ({ ...nextNotes, ...prev }));
    } catch (err: any) {
      showToast(err?.message || 'Failed to load content requests.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRequests(statusFilter);
  }, [statusFilter]);

  const handleStatusUpdate = async (id: string, nextStatus: 'pending' | 'added' | 'rejected') => {
    setUpdatingId(id);
    try {
      const note = (noteDrafts[id] || '').trim() || undefined;
      const res = await api.admin.contentRequests.updateStatus(id, nextStatus, note);
      showToast(res?.message || `Request marked as ${nextStatus}.`, 'success');
      await loadRequests(statusFilter);
    } catch (err: any) {
      showToast(err?.message || 'Failed to update request status.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const filtered = requests.filter((r) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      r.title.toLowerCase().includes(q) ||
      (r.language || '').toLowerCase().includes(q) ||
      (r.user_name || '').toLowerCase().includes(q) ||
      (r.user_email || '').toLowerCase().includes(q) ||
      (r.user_phone || '').toLowerCase().includes(q)
    );
  });

  return (
    <div style={{ maxWidth: '1160px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '22px' }}>
      <div style={{ ...adminHeaderWrapStyle, paddingBottom: '18px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div>
          <div style={{ marginBottom: '6px' }}>
            <span style={adminBadgeStyle('amber')}>USER DEMAND QUEUE</span>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <MessageSquarePlus size={24} color="#F5C518" />
            <span>User Movie &amp; Series Requests</span>
          </h1>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Review titles requested by signed-in users and mark them Added or Rejected in real time.
          </p>
        </div>

        <button type="button" onClick={() => void loadRequests(statusFilter)} style={adminSecondaryBtnStyle(false)}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Refresh Queue</span>
        </button>
      </div>

      {/* Summary & Search Row */}
      <div style={adminHeaderWrapStyle}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          {(
            [
              { id: 'ALL', label: `All (${counts.total})` },
              { id: 'pending', label: `Pending (${counts.pending})` },
              { id: 'added', label: `Added (${counts.added})` },
              { id: 'rejected', label: `Rejected (${counts.rejected})` },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '10px',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  backgroundColor: active ? '#F5C518' : 'rgba(255, 255, 255, 0.05)',
                  border: `1px solid ${active ? '#F5C518' : 'rgba(255, 255, 255, 0.12)'}`,
                  color: active ? '#0E0E12' : '#D1D5DB',
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div style={{ position: 'relative', minWidth: '250px', flex: '0 1 300px' }}>
          <Search size={15} color="#9CA3AF" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by title, user, or language..."
            style={{ ...adminInputStyle, paddingLeft: '36px' }}
          />
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '80px 0', color: '#9CA3AF', gap: '10px' }}>
          <Loader2 size={20} className="animate-spin" color="#F5C518" />
          <span>Loading requests...</span>
        </div>
      ) : filtered.length === 0 ? (
        <div
          style={{
            borderRadius: '16px',
            border: '1px dashed rgba(255, 255, 255, 0.15)',
            backgroundColor: 'var(--bg-surface, #12121A)',
            padding: '56px 20px',
            textAlign: 'center',
            fontSize: '13.5px',
            color: '#9CA3AF',
          }}
        >
          No content requests found in this queue.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {filtered.map((req) => (
            <div
              key={req.id}
              style={{
                ...adminInnerCardStyle(true),
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '16px',
              }}
            >
              <div style={{ flex: '1 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <span style={adminBadgeStyle('neutral')}>
                    {req.type === 'SERIES' ? <Tv size={12} /> : <Film size={12} />}
                    <span>{req.type}</span>
                  </span>
                  <span style={{ fontSize: '15.5px', fontWeight: 800, color: '#FFFFFF' }}>{req.title}</span>
                  <span style={adminBadgeStyle('blue')}>{req.language || 'Hindi'}</span>
                  <span
                    style={adminBadgeStyle(
                      req.status === 'added' ? 'emerald' : req.status === 'rejected' ? 'rose' : 'amber'
                    )}
                  >
                    {req.status.toUpperCase()}
                  </span>
                </div>

                {req.year_or_note && (
                  <div style={{ fontSize: '12.5px', color: '#D1D5DB' }}>Note: {req.year_or_note}</div>
                )}

                <div style={{ fontSize: '11.5px', color: '#9CA3AF', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  <span>
                    Requested by: <strong style={{ color: '#E5E7EB' }}>{req.user_name || 'User'}</strong>
                    {req.user_email ? ` (${req.user_email})` : ''}
                    {req.user_phone ? ` • ${req.user_phone}` : ''}
                  </span>
                  <span>•</span>
                  <span>
                    {new Date(req.created_at).toLocaleString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                <input
                  type="text"
                  value={noteDrafts[req.id] ?? ''}
                  onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))}
                  placeholder="Optional admin note..."
                  style={{ ...adminInputStyle, width: '210px', padding: '8px 10px' }}
                />
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button
                    type="button"
                    disabled={updatingId === req.id || req.status === 'added'}
                    onClick={() => void handleStatusUpdate(req.id, 'added')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '8px 12px',
                      borderRadius: '9px',
                      backgroundColor: 'rgba(16, 185, 129, 0.18)',
                      border: '1px solid rgba(16, 185, 129, 0.45)',
                      color: '#34D399',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: updatingId === req.id || req.status === 'added' ? 'not-allowed' : 'pointer',
                      opacity: req.status === 'added' ? 0.45 : 1,
                    }}
                  >
                    <CheckCircle2 size={14} />
                    <span>Added</span>
                  </button>
                  <button
                    type="button"
                    disabled={updatingId === req.id || req.status === 'rejected'}
                    onClick={() => void handleStatusUpdate(req.id, 'rejected')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '8px 12px',
                      borderRadius: '9px',
                      backgroundColor: 'rgba(244, 63, 94, 0.18)',
                      border: '1px solid rgba(244, 63, 94, 0.45)',
                      color: '#FDA4AF',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: updatingId === req.id || req.status === 'rejected' ? 'not-allowed' : 'pointer',
                      opacity: req.status === 'rejected' ? 0.45 : 1,
                    }}
                  >
                    <XCircle size={14} />
                    <span>Reject</span>
                  </button>
                  {req.status !== 'pending' && (
                    <button
                      type="button"
                      disabled={updatingId === req.id}
                      onClick={() => void handleStatusUpdate(req.id, 'pending')}
                      style={adminSecondaryBtnStyle(false)}
                      title="Move back to Pending"
                    >
                      <Clock size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
