import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Film,
  Loader2,
  MessageSquarePlus,
  Search,
  Tv,
  XCircle,
} from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';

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
    <div className="space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <MessageSquarePlus className="w-6 h-6 text-amber-400" />
            User Movie & Series Requests
          </h1>
          <p className="text-sm text-white/60 mt-1">
            Review titles requested by signed-in users and mark them Added or Rejected in real time.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadRequests(statusFilter)}
          className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white"
        >
          Refresh Queue
        </button>
      </div>

      {/* Summary & Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'ALL', label: `All (${counts.total})` },
              { id: 'pending', label: `Pending (${counts.pending})` },
              { id: 'added', label: `Added (${counts.added})` },
              { id: 'rejected', label: `Rejected (${counts.rejected})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
                statusFilter === tab.id
                  ? 'bg-amber-500 text-black border-amber-400'
                  : 'bg-[#12121a] text-white/70 border-white/10 hover:bg-white/5'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by title, user, or language..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#12121a] border border-white/15 text-xs text-white placeholder-white/40 focus:outline-none focus:border-amber-400"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-white/60 gap-2">
          <Loader2 className="w-5 h-5 animate-spin text-amber-400" />
          Loading requests...
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#12121a] py-16 text-center text-sm text-white/50">
          No content requests found in this queue.
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((req) => (
            <div
              key={req.id}
              className="rounded-2xl border border-white/10 bg-[#12121a] p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-white/10 text-white/80">
                    {req.type === 'SERIES' ? <Tv className="w-3 h-3" /> : <Film className="w-3 h-3" />}
                    {req.type}
                  </span>
                  <span className="text-base font-bold text-white">{req.title}</span>
                  <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                    {req.language || 'Hindi'}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                      req.status === 'added'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : req.status === 'rejected'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    }`}
                  >
                    {req.status}
                  </span>
                </div>

                {req.year_or_note && (
                  <div className="text-xs text-white/70">Note: {req.year_or_note}</div>
                )}

                <div className="text-xs text-white/45 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    Requested by: <strong className="text-white/75">{req.user_name || 'User'}</strong>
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

              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 flex-shrink-0">
                <input
                  type="text"
                  value={noteDrafts[req.id] ?? ''}
                  onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))}
                  placeholder="Optional admin note..."
                  className="px-3 py-2 rounded-xl bg-black/50 border border-white/10 text-xs text-white placeholder-white/35 focus:outline-none focus:border-amber-400 sm:w-52"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={updatingId === req.id || req.status === 'added'}
                    onClick={() => void handleStatusUpdate(req.id, 'added')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs font-bold text-emerald-300 disabled:opacity-40"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Added
                  </button>
                  <button
                    type="button"
                    disabled={updatingId === req.id || req.status === 'rejected'}
                    onClick={() => void handleStatusUpdate(req.id, 'rejected')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-xs font-bold text-rose-300 disabled:opacity-40"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                  {req.status !== 'pending' && (
                    <button
                      type="button"
                      disabled={updatingId === req.id}
                      onClick={() => void handleStatusUpdate(req.id, 'pending')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-white/70"
                      title="Move back to Pending"
                    >
                      <Clock className="w-3.5 h-3.5" />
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
