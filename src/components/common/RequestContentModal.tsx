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

const modalInputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: '10px',
  backgroundColor: 'rgba(0, 0, 0, 0.45)',
  border: '1px solid rgba(255, 255, 255, 0.15)',
  color: '#FFFFFF',
  fontSize: '13.5px',
  outline: 'none',
  boxSizing: 'border-box',
};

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
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1050,
        backgroundColor: 'rgba(0, 0, 0, 0.86)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '14px',
        overflowY: 'auto',
        overscrollBehavior: 'contain',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: '520px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: '20px',
          border: '1px solid rgba(245, 197, 24, 0.35)',
          backgroundColor: '#12121A',
          boxShadow: '0 24px 80px rgba(0, 0, 0, 0.9)',
          overflow: 'hidden',
          color: '#FFFFFF',
          boxSizing: 'border-box',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid rgba(255, 255, 255, 0.09)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                backgroundColor: 'rgba(245, 197, 24, 0.15)',
                color: '#F5C518',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <MessageSquarePlus size={18} />
            </div>
            <div>
              <h3 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                Request Movie / Web Series
              </h3>
              <p style={{ fontSize: '11.5px', color: '#9CA3AF', margin: '2px 0 0' }}>
                Can&apos;t find a title? Ask our team directly.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeRequestModal}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              color: '#D1D5DB',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
          {/* Fast Fulfillment Notice */}
          <div
            style={{
              borderRadius: '12px',
              border: '1px solid rgba(16, 185, 129, 0.38)',
              backgroundColor: 'rgba(16, 185, 129, 0.1)',
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <Clock size={16} color="#34D399" style={{ flexShrink: 0 }} />
            <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#A7F3D0' }}>
              1 hour ke andar movie/series add ho sakti hai
            </div>
          </div>

          {/* Request Form */}
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: '#9CA3AF', marginBottom: '6px' }}>
                Movie / Series Name *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Stree 2, Mirzapur Season 3, Interstellar..."
                style={modalInputStyle}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: '#9CA3AF', marginBottom: '6px' }}>
                  Content Type
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setType('MOVIE')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      padding: '10px',
                      borderRadius: '10px',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      backgroundColor: type === 'MOVIE' ? '#F5C518' : 'rgba(0, 0, 0, 0.4)',
                      border: `1px solid ${type === 'MOVIE' ? '#F5C518' : 'rgba(255, 255, 255, 0.14)'}`,
                      color: type === 'MOVIE' ? '#000000' : '#D1D5DB',
                    }}
                  >
                    <Film size={14} />
                    <span>Movie</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setType('SERIES')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      padding: '10px',
                      borderRadius: '10px',
                      fontSize: '12px',
                      fontWeight: 800,
                      cursor: 'pointer',
                      backgroundColor: type === 'SERIES' ? '#F5C518' : 'rgba(0, 0, 0, 0.4)',
                      border: `1px solid ${type === 'SERIES' ? '#F5C518' : 'rgba(255, 255, 255, 0.14)'}`,
                      color: type === 'SERIES' ? '#000000' : '#D1D5DB',
                    }}
                  >
                    <Tv size={14} />
                    <span>Series</span>
                  </button>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: '#9CA3AF', marginBottom: '6px' }}>
                  Language
                </label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  style={{ ...modalInputStyle, backgroundColor: '#12121A', fontWeight: 700 }}
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang} style={{ backgroundColor: '#12121A', color: '#FFFFFF' }}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', color: '#9CA3AF', marginBottom: '6px' }}>
                Release Year / Season / Any Note (Optional)
              </label>
              <input
                type="text"
                value={yearOrNote}
                onChange={(e) => setYearOrNote(e.target.value)}
                placeholder="e.g. 2024 release, Hindi audio..."
                style={modalInputStyle}
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              style={{
                width: '100%',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                padding: '12px',
                borderRadius: '12px',
                backgroundColor: '#F5C518',
                color: '#000000',
                fontWeight: 900,
                fontSize: '14px',
                border: 'none',
                cursor: submitting ? 'not-allowed' : 'pointer',
                opacity: submitting ? 0.65 : 1,
              }}
            >
              {submitting ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              <span>{submitting ? 'Sending Request...' : 'Submit Request'}</span>
            </button>
          </form>

          {/* My Requests Status List */}
          <div style={{ paddingTop: '14px', borderTop: '1px solid rgba(255, 255, 255, 0.09)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h4 style={{ fontSize: '11.5px', fontWeight: 800, textTransform: 'uppercase', color: '#9CA3AF', margin: 0 }}>
                Your Recent Requests ({myRequests.length})
              </h4>
              {loadingList && <Loader2 size={14} className="animate-spin" color="#F5C518" />}
            </div>

            {myRequests.length === 0 ? (
              <div
                style={{
                  fontSize: '12px',
                  color: '#9CA3AF',
                  padding: '14px',
                  textAlign: 'center',
                  borderRadius: '12px',
                  border: '1px dashed rgba(255, 255, 255, 0.12)',
                }}
              >
                No previous requests yet. Submit one above!
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '210px', overflowY: 'auto' }}>
                {myRequests.map((req) => (
                  <div
                    key={req.id}
                    style={{
                      borderRadius: '12px',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      backgroundColor: 'rgba(0, 0, 0, 0.35)',
                      padding: '10px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#FFFFFF', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {req.title}
                      </div>
                      <div style={{ fontSize: '11px', color: '#9CA3AF' }}>
                        {req.type} • {req.language}
                        {req.admin_note ? ` • ${req.admin_note}` : ''}
                      </div>
                    </div>

                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '3px 8px',
                        borderRadius: '9999px',
                        fontSize: '10px',
                        fontWeight: 800,
                        textTransform: 'uppercase',
                        flexShrink: 0,
                        backgroundColor:
                          req.status === 'added'
                            ? 'rgba(16, 185, 129, 0.18)'
                            : req.status === 'rejected'
                            ? 'rgba(244, 63, 94, 0.18)'
                            : 'rgba(245, 197, 24, 0.18)',
                        color:
                          req.status === 'added'
                            ? '#34D399'
                            : req.status === 'rejected'
                            ? '#FDA4AF'
                            : '#FDE047',
                        border:
                          req.status === 'added'
                            ? '1px solid rgba(16, 185, 129, 0.4)'
                            : req.status === 'rejected'
                            ? '1px solid rgba(244, 63, 94, 0.4)'
                            : '1px solid rgba(245, 197, 24, 0.4)',
                      }}
                    >
                      {req.status === 'added' ? (
                        <CheckCircle2 size={11} />
                      ) : req.status === 'rejected' ? (
                        <XCircle size={11} />
                      ) : (
                        <Clock size={11} />
                      )}
                      <span>{req.status}</span>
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
