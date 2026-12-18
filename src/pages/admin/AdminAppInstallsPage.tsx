import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Gift,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  adminBadgeStyle,
  adminCardStyle,
  adminHeaderWrapStyle,
  adminInnerCardStyle,
  adminInputStyle,
  adminSecondaryBtnStyle,
} from './adminUiStyles';

interface AppInstallEventRow {
  id: string;
  recordType: 'reward' | 'download';
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  userPhone: string | null;
  source: 'popup' | 'direct' | 'apk_login';
  ipAddress: string;
  rewardStatus: 'granted' | 'blocked_ip_limit' | 'download_only';
  createdAt: string;
  expiresAt: string | null;
}

type FilterTab = 'all' | 'granted' | 'blocked_ip_limit' | 'popup' | 'direct';

function formatIstDateTime(raw?: string | null): string {
  if (!raw) return '—';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return String(raw);
  try {
    return dt.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return dt.toISOString();
  }
}

export const AdminAppInstallsPage: React.FC = () => {
  const { showToast } = useApp();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [summary, setSummary] = useState({
    popupDownloads: 0,
    directDownloads: 0,
    totalPassesGranted: 0,
    blockedIpLimit: 0,
  });
  const [events, setEvents] = useState<AppInstallEventRow[]>([]);
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await api.admin.getAppInstalls();
      if (res?.summary) {
        setSummary(res.summary);
      }
      setEvents(Array.isArray(res?.events) ? res.events : []);
    } catch (err: any) {
      showToast(err?.message || 'Failed to load app install analytics.', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadData(false);
  }, []);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((row) => {
      if (activeTab === 'granted' && row.rewardStatus !== 'granted') return false;
      if (activeTab === 'blocked_ip_limit' && row.rewardStatus !== 'blocked_ip_limit') return false;
      if (activeTab === 'popup' && row.source !== 'popup') return false;
      if (activeTab === 'direct' && row.source !== 'direct') return false;

      if (!q) return true;
      return (
        (row.userName || '').toLowerCase().includes(q) ||
        (row.userEmail || '').toLowerCase().includes(q) ||
        (row.userPhone || '').toLowerCase().includes(q) ||
        (row.ipAddress || '').toLowerCase().includes(q) ||
        row.source.toLowerCase().includes(q)
      );
    });
  }, [events, activeTab, searchQuery]);

  const kpiCards = [
    {
      label: 'Popup Downloads',
      value: summary.popupDownloads,
      icon: Download,
      tone: '#F5C518',
      bg: 'rgba(245, 197, 24, 0.14)',
      border: 'rgba(245, 197, 24, 0.35)',
    },
    {
      label: 'Direct Downloads',
      value: summary.directDownloads,
      icon: Smartphone,
      tone: '#38BDF8',
      bg: 'rgba(56, 189, 248, 0.14)',
      border: 'rgba(56, 189, 248, 0.35)',
    },
    {
      label: 'Total Free 24h Passes Granted',
      value: summary.totalPassesGranted,
      icon: Gift,
      tone: '#34D399',
      bg: 'rgba(16, 185, 129, 0.14)',
      border: 'rgba(16, 185, 129, 0.35)',
    },
    {
      label: 'Blocked (IP Limit Reached)',
      value: summary.blockedIpLimit,
      icon: ShieldAlert,
      tone: '#FB7185',
      bg: 'rgba(244, 63, 94, 0.14)',
      border: 'rgba(244, 63, 94, 0.35)',
    },
  ];

  const filterTabs: Array<{ id: FilterTab; label: string }> = [
    { id: 'all', label: `All (${events.length})` },
    { id: 'granted', label: `24h Pass Granted (${events.filter((e) => e.rewardStatus === 'granted').length})` },
    { id: 'blocked_ip_limit', label: `Blocked IP Limit (${events.filter((e) => e.rewardStatus === 'blocked_ip_limit').length})` },
    { id: 'popup', label: `Popup (${events.filter((e) => e.source === 'popup').length})` },
    { id: 'direct', label: `Direct (${events.filter((e) => e.source === 'direct').length})` },
  ];

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '96px 0', color: '#9CA3AF', gap: '10px' }}>
        <Loader2 size={20} className="spin" color="#F5C518" />
        <span>Loading App Install &amp; Reward Analytics...</span>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1160px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {/* Header */}
      <div style={{ ...adminHeaderWrapStyle, paddingBottom: '18px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div>
          <div style={{ marginBottom: '6px' }}>
            <span style={adminBadgeStyle('amber')}>APK GROWTH &amp; IP REWARD GUARD</span>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Smartphone size={24} color="#F5C518" />
            <span>App Installs &amp; Free 24h Watchpass Analytics</span>
          </h1>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Track web popup vs. direct APK downloads and monitor automatic 24-hour Watchpass grants (strictly capped at 2 free passes per IP).
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadData(true)}
          disabled={refreshing}
          style={adminSecondaryBtnStyle(false)}
        >
          <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
          <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              style={{
                ...adminInnerCardStyle(true, card.border),
                backgroundColor: card.bg,
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '12px', fontWeight: 800, color: '#D1D5DB', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  {card.label}
                </span>
                <Icon size={18} color={card.tone} />
              </div>
              <div style={{ fontSize: '30px', fontWeight: 900, color: '#FFFFFF', lineHeight: 1 }}>
                {card.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* Filter Tabs + Search + Ledger Table */}
      <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={adminHeaderWrapStyle}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {filterTabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  style={{
                    padding: '7px 13px',
                    borderRadius: '9px',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    backgroundColor: active ? '#F5C518' : 'rgba(255, 255, 255, 0.05)',
                    color: active ? '#0B0B10' : '#D1D5DB',
                    border: active ? '1px solid #FDE047' : '1px solid rgba(255, 255, 255, 0.12)',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: '340px' }}>
            <Search size={15} color="#9CA3AF" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search user name, email, phone, or IP..."
              style={{ ...adminInputStyle, paddingLeft: '36px' }}
            />
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: '720px' }}>
            <thead>
              <tr style={{ backgroundColor: 'rgba(255, 255, 255, 0.02)', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
                <th style={{ padding: '12px 14px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>User</th>
                <th style={{ padding: '12px 14px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Source</th>
                <th style={{ padding: '12px 14px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>IP Address</th>
                <th style={{ padding: '12px 14px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Reward Status</th>
                <th style={{ padding: '12px 14px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>Date / Time (IST)</th>
              </tr>
            </thead>
            <tbody>
              {filteredEvents.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ padding: '40px 14px', textAlign: 'center', fontSize: '13px', color: '#9CA3AF' }}>
                    No app install or download events match this filter yet.
                  </td>
                </tr>
              ) : (
                filteredEvents.map((row) => (
                  <tr
                    key={`${row.recordType}-${row.id}`}
                    style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.05)' }}
                  >
                    <td style={{ padding: '12px 14px' }}>
                      {row.userName || row.userEmail || row.userPhone ? (
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 800, color: '#FFFFFF' }}>
                            {row.userName || 'Registered User'}
                          </div>
                          <div style={{ fontSize: '11.5px', color: '#9CA3AF', marginTop: '2px' }}>
                            {[row.userEmail, row.userPhone].filter(Boolean).join(' • ')}
                          </div>
                        </div>
                      ) : (
                        <span style={{ fontSize: '12px', color: '#6B7280', fontStyle: 'italic' }}>
                          Guest / Pre-Login Download
                        </span>
                      )}
                    </td>
                    <td style={{ padding: '12px 14px' }}>
                      <span
                        style={adminBadgeStyle(
                          row.source === 'popup' ? 'amber' : row.source === 'direct' ? 'blue' : 'purple'
                        )}
                      >
                        {row.source === 'popup' ? 'Popup' : row.source === 'direct' ? 'Direct' : 'APK Login'}
                      </span>
                    </td>
                    <td style={{ padding: '12px 14px', fontFamily: 'monospace', fontSize: '12px', color: '#E5E7EB' }}>
                      {row.ipAddress}
                    </td>
                    <td style={{ padding: '12px 14px' }}>
                      {row.rewardStatus === 'granted' ? (
                        <span style={adminBadgeStyle('emerald')}>
                          <CheckCircle2 size={12} />
                          <span>24h Pass Granted</span>
                        </span>
                      ) : row.rewardStatus === 'blocked_ip_limit' ? (
                        <span style={adminBadgeStyle('rose')}>
                          <ShieldAlert size={12} />
                          <span>Blocked - IP Limit</span>
                        </span>
                      ) : (
                        <span style={adminBadgeStyle('neutral')}>Download Only</span>
                      )}
                    </td>
                    <td style={{ padding: '12px 14px', fontSize: '12px', color: '#D1D5DB' }}>
                      <div>{formatIstDateTime(row.createdAt)}</div>
                      {row.rewardStatus === 'granted' && row.expiresAt && (
                        <div style={{ fontSize: '11px', color: '#34D399', marginTop: '2px' }}>
                          Expires: {formatIstDateTime(row.expiresAt)}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
