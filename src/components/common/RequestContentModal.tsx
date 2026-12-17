import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Film,
  Loader2,
  MessageSquarePlus,
  Send,
  Tv,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';

interface UserRequestItem {
  id: string;
  user_id: string;
  title: string;
  type: 'MOVIE' | 'SERIES';
  language: string;
  year_or_note?: string | null;
  status: 'pending' | 'added' | 'rejected';
  admin_note?: string | null;
  created_at: string;
  updated_at: string;
}

const LANGUAGES = [
  'Hindi',
  'English',
  'Hindi Dubbed',
  'Punjabi',
  'Tamil (Hindi Dub)',
  'Telugu (Hindi Dub)',
  'Korean / Japanese',
  'Other',
];

export const RequestContentModal: React.FC = () => {
  const { isRequestModalOpen, closeRequestModal, isAuthenticated, showToast } = useApp();

  const [title, setTitle] = useState('');
  const [type, setType] = useState<'MOVIE' | 'SERIES'>('MOVIE');
  const [language, setLanguage] = useState('Hindi');
  const [yearOrNote, setYearOrNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [myRequests, setMyRequests] = useState<UserRequestItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  const loadMine = async () => {
    if (!isAuthenticated) return;
    setLoadingList(true);
    try {
      const res = await api.requests.getMine();
      if (Array.isArray(res?.requests)) {
        setMyRequests(res.requests);
      }
    } catch {
      // Ignore transient errors
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    if (isRequestModalOpen && isAuthenticated) {
      void loadMine();
    }
  }, [isRequestModalOpen, isAuthenticated]);

  if (!isRequestModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (cleanTitle.length < 2) {
      showToast('Please enter the Movie or Series name.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.requests.submit({
        title: cleanTitle,
        type,
        language,
        yearOrNote: yearOrNote.trim() || undefined,
      });
      showToast(res?.message || 'Request submitted! 1 hour ke andar movie/series add ho sakti hai.', 'success');
      setTitle('');
      setYearOrNote('');
      await loadMine();
    } catch (err: any) {
      showToast(err?.message || 'Failed to submit request. Please try again.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={closeRequestModal}
      className="fixed inset-0 z-[1050] bg-black/85 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      style={{ overscrollBehavior: 'contain' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl border border-amber-500/35 bg-[#12121a] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
              <MessageSquarePlus className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-white">Request Movie / Web Series</h3>
              <p className="text-[11px] text-white/55">Can&apos;t find a title? Ask our team directly.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeRequestModal}
            className="p-2 rounded-full bg-white/5 hover:bg-white/15 text-white/70"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Mandatory Fast Fulfillment Notice */}
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            <div className="text-xs font-bold text-emerald-200">
              1 hour ke andar movie/series add ho sakti hai
            </div>
          </div>

          {/* Request Form */}
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="block text-[11px] font-bold uppercase text-white/60 mb-1">
                Movie / Series Name *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Stree 2, Mirzapur Season 3, Interstellar..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-sm text-white placeholder-white/35 focus:outline-none focus:border-amber-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase text-white/60 mb-1">
                  Content Type
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setType('MOVIE')}
                    className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold border ${
                      type === 'MOVIE'
                        ? 'bg-amber-500 text-black border-amber-400'
                        : 'bg-black/40 text-white/70 border-white/10'
                    }`}
                  >
                    <Film className="w-3.5 h-3.5" />
                    Movie
                  </button>
                  <button
                    type="button"
                    onClick={() => setType('SERIES')}
                    className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold border ${
                      type === 'SERIES'
                        ? 'bg-amber-500 text-black border-amber-400'
                        : 'bg-black/40 text-white/70 border-white/10'
                    }`}
                  >
                    <Tv className="w-3.5 h-3.5" />
                    Series
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-white/60 mb-1">
                  Language
                </label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-black/50 border border-white/15 text-xs font-bold text-white focus:outline-none focus:border-amber-400"
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-white/60 mb-1">
                Release Year / Season / Any Note (Optional)
              </label>
              <input
                type="text"
                value={yearOrNote}
                onChange={(e) => setYearOrNote(e.target.value)}
                placeholder="e.g. 2024 release, Hindi audio..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/50 border border-white/15 text-xs text-white placeholder-white/35 focus:outline-none focus:border-amber-400"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-sm transition-colors disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>{submitting ? 'Sending Request...' : 'Submit Request'}</span>
            </button>
          </form>

          {/* My Requests Status List */}
          <div className="pt-4 border-t border-white/10 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-white/60">
                Your Recent Requests ({myRequests.length})
              </h4>
              {loadingList && <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />}
            </div>

            {myRequests.length === 0 ? (
              <div className="text-xs text-white/45 py-3 text-center rounded-xl border border-dashed border-white/10">
                No previous requests yet. Submit one above!
              </div>
            ) : (
              <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                {myRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl border border-white/10 bg-black/35 px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{req.title}</div>
                      <div className="text-[11px] text-white/50">
                        {req.type} • {req.language}
                        {req.admin_note ? ` • ${req.admin_note}` : ''}
                      </div>
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase flex-shrink-0 ${
                        req.status === 'added'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : req.status === 'rejected'
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      }`}
                    >
                      {req.status === 'added' ? (
                        <CheckCircle2 className="w-3 h-3" />
                      ) : req.status === 'rejected' ? (
                        <XCircle className="w-3 h-3" />
                      ) : (
                        <Clock className="w-3 h-3" />
                      )}
                      {req.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
