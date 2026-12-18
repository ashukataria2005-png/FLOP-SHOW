import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Gift,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  adminBadgeStyle,
  adminCardStyle,
  adminHeaderWrapStyle,
  adminInnerCardStyle,
  adminInputStyle,
  adminLabelStyle,
  adminPrimaryBtnStyle,
  adminSecondaryBtnStyle,
} from './adminUiStyles';

interface RewardEventRow {
  id: string;
  recordType: 'app_install' | 'social_claim' | 'download';
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  userPhone: string | null;
  platform: string;
  handleOrId: string | null;
  passType: string | null;
  ipAddress: string;
  rewardStatus: 'granted' | 'blocked_ip_limit' | 'revoked' | 'download_only';
  hasActivePass: boolean;
  createdAt: string;
  expiresAt: string | null;
}

interface RewardRulesState {
  maxPerIp: number;
  app_login: { enabled: boolean; passType: string };
  instagram: { enabled: boolean; passType: string; actionUrl?: string };
  youtube: { enabled: boolean; passType: string; actionUrl?: string };
  telegram: { enabled: boolean; passType: string; actionUrl?: string };
  facebook: { enabled: boolean; passType: string; actionUrl?: string };
}

type FilterTab = 'all' | 'app_install' | 'social_claim' | 'download' | 'blocked_ip_limit';

const PASS_OPTIONS = [
  { value: 'PASS_24H', label: '24-Hour Pass (PASS_24H)' },
  { value: 'PASS_3D', label: '3-Day Pass (PASS_3D)' },
  { value: 'PASS_7D', label: '7-Day Pass (PASS_7D)' },
  { value: 'PASS_15D', label: '15-Day Pass (PASS_15D)' },
  { value: 'PASS_30D', label: '30-Day Pass (PASS_30D)' },
];

const DEFAULT_RULES: RewardRulesState = {
  maxPerIp: 2,
  app_login: { enabled: true, passType: 'PASS_24H' },
  instagram: { enabled: true, passType: 'PASS_24H', actionUrl: '' },
  youtube: { enabled: true, passType: 'PASS_24H', actionUrl: '' },
  telegram: { enabled: true, passType: 'PASS_24H', actionUrl: '' },
  facebook: { enabled: true, passType: 'PASS_24H', actionUrl: '' },
};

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

export const AdminRewardsPage: React.FC = () => {
  const { showToast } = useApp();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [grantingManual, setGrantingManual] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  const [summary, setSummary] = useState({
    totalDownloads: 0,
    apkPassesGranted: 0,
    socialPassesGranted: 0,
    blockedIpLimit: 0,
  });
  const [rules, setRules] = useState<RewardRulesState>(DEFAULT_RULES);
  const [events, setEvents] = useState<RewardEventRow[]>([]);
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Manual Grant Inputs
  const [manualUserIdentifier, setManualUserIdentifier] = useState('');
  const [manualPassType, setManualPassType] = useState('PASS_24H');
  const [manualNote, setManualNote] = useState('');

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await api.admin.getRewardsAnalytics();
      if (res?.summary) setSummary(res.summary);
      if (res?.rules) setRules({ ...DEFAULT_RULES, ...res.rules });
      setEvents(Array.isArray(res?.events) ? res.events : []);
    } catch (err: any) {
      showToast(err?.message || 'Failed to load Rewards & Social analytics.', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadData(false);
  }, []);

  const handleSaveRules = async () => {
    setSavingRules(true);
    try {
      const res = await api.admin.updateRewardRules(rules);
      if (res?.rules) setRules(res.rules);
      showToast(res?.message || 'Reward rules saved live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save reward rules.', 'error');
    } finally {
      setSavingRules(false);
    }
  };

  const handleManualGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualUserIdentifier.trim()) {
      showToast('Enter user email, mobile number, or ID.', 'error');
      return;
    }
    setGrantingManual(true);
    try {
      const res = await api.admin.manualGrantReward({
        userIdentifier: manualUserIdentifier.trim(),
        passType: manualPassType,
        note: manualNote.trim() || undefined,
      });
      showToast(res.message || 'Bonus Watchpass activated!', 'success');
      setManualUserIdentifier('');
      setManualNote('');
      await loadData(true);
    } catch (err: any) {
      showToast(err?.message || 'Failed to grant Watchpass.', 'error');
    } finally {
      setGrantingManual(false);
    }
  };

  const handleQuickAddRowPass = async (row: RewardEventRow) => {
    const identifier = row.userId || row.userEmail || row.userPhone || '';
    if (!identifier) {
      showToast('No registered user attached to this event.', 'error');
      return;
    }
    setBusyRowId(row.id);
    try {
      const res = await api.admin.manualGrantReward({
        userIdentifier: identifier,
        passType: row.passType || 'PASS_24H',
        note: `Admin re-added bonus pass from ${row.platform}`,
      });
      showToast(res.message || 'Bonus Watchpass granted.', 'success');
      await loadData(true);
    } catch (err: any) {
      showToast(err?.message || 'Failed to grant pass.', 'error');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleRevokeRowPass = async (row: RewardEventRow) => {
    if (!row.userId) {
      showToast('No user ID linked to revoke pass.', 'error');
      return;
    }
    setBusyRowId(row.id);
    try {
      const res = await api.admin.revokeReward({
        recordType: row.recordType === 'social_claim' ? 'social_claim' : row.recordType === 'app_install' ? 'app_install' : undefined,
        recordId: row.id,
        userId: row.userId,
      });
      showToast(res.message || 'Bonus Watchpass revoked.', 'info');
      await loadData(true);
    } catch (err: any) {
      showToast(err?.message || 'Failed to revoke Watchpass.', 'error');
    } finally {
      setBusyRowId(null);
    }
  };

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return events.filter((row) => {
      if (activeTab === 'app_install' && row.recordType !== 'app_install') return false;
      if (activeTab === 'social_claim' && row.recordType !== 'social_claim') return false;
      if (activeTab === 'download' && row.recordType !== 'download') return false;
      if (activeTab === 'blocked_ip_limit' && row.rewardStatus !== 'blocked_ip_limit') return false;

      if (!q) return true;
      return (
        (row.userName || '').toLowerCase().includes(q) ||
        (row.userEmail || '').toLowerCase().includes(q) ||
        (row.userPhone || '').toLowerCase().includes(q) ||
        (row.handleOrId || '').toLowerCase().includes(q) ||
        (row.ipAddress || '').toLowerCase().includes(q) ||
        row.platform.toLowerCase().includes(q)
      );
    });
  }, [events, activeTab, searchQuery]);

  const kpiCards = [
    {
      label: 'Total App Downloads',
      value: summary.totalDownloads,
      icon: Download,
      tone: '#38BDF8',
      bg: 'rgba(56, 189, 248, 0.14)',
      border: 'rgba(56, 189, 248, 0.35)',
    },
    {
      label: 'APK Login Passes Granted',
      value: summary.apkPassesGranted,
      icon: Smartphone,
      tone: '#34D399',
      bg: 'rgba(16, 185, 129, 0.14)',
      border: 'rgba(16, 185, 129, 0.35)',
    },
    {
      label: 'Social Follow Passes Granted',
      value: summary.socialPassesGranted,
      icon: Gift,
      tone: '#F5C518',
      bg: 'rgba(245, 197, 24, 0.14)',
      border: 'rgba(245, 197, 24, 0.35)',
    },
    {
      label: 'Blocked (IP Limit)',
      value: summary.blockedIpLimit,
      icon: ShieldAlert,
      tone: '#FB7185',
      bg: 'rgba(244, 63, 94, 0.14)',
      border: 'rgba(244, 63, 94, 0.35)',
    },
  ];

  const filterTabs: Array<{ id: FilterTab; label: string }> = [
    { id: 'all', label: `All Records (${events.length})` },
    { id: 'app_install', label: `APK Login (${events.filter((e) => e.recordType === 'app_install').length})` },
    { id: 'social_claim', label: `Social Claims (${events.filter((e) => e.recordType === 'social_claim').length})` },
    { id: 'download', label: `Downloads (${events.filter((e) => e.recordType === 'download').length})` },
    { id: 'blocked_ip_limit', label: `IP Blocked (${events.filter((e) => e.rewardStatus === 'blocked_ip_limit').length})` },
  ];

  const socialConfigRows: Array<{
    key: 'instagram' | 'youtube' | 'telegram' | 'facebook';
    title: string;
    placeholder: string;
  }> = [
    { key: 'instagram', title: 'Instagram Follow', placeholder: 'https://instagram.com/yourpage' },
    { key: 'youtube', title: 'YouTube Subscribe', placeholder: 'https://youtube.com/@yourchannel' },
    { key: 'telegram', title: 'Telegram Join', placeholder: 'https://t.me/yourchannel' },
    { key: 'facebook', title: 'Facebook Follow', placeholder: 'https://facebook.com/yourpage' },
  ];

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '96px 0', color: '#9CA3AF', gap: '10px' }}>
        <Loader2 size={20} className="spin" color="#F5C518" />
        <span>Loading Rewards &amp; Social Anti-Abuse Analytics...</span>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1220px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {/* Header */}
      <div style={{ ...adminHeaderWrapStyle, paddingBottom: '18px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div>
          <div style={{ marginBottom: '6px' }}>
            <span style={adminBadgeStyle('amber')}>UNIFIED REWARDS &amp; ANTI-ABUSE GUARD</span>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Gift size={24} color="#F5C518" />
            <span>Rewards &amp; Social Media Tasks</span>
          </h1>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Rewards trigger strictly on Android APK Login (never on download clicks) and permanent social handle claims prevent unfollow/re-follow abuse.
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

      {/* Unified KPI Cards */}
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

      {/* Reward Rules Config + Manual Pass Grant Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '18px' }}>
        {/* Rules Config */}
        <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={adminHeaderWrapStyle}>
            <div>
              <h2 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>Reward Rules Configuration</h2>
              <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: '2px' }}>
                Pick which Watchpass is awarded or disable any reward source.
              </div>
            </div>
            <button
              type="button"
              disabled={savingRules}
              onClick={handleSaveRules}
              style={adminPrimaryBtnStyle(savingRules)}
            >
              {savingRules ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
              <span>{savingRules ? 'Saving...' : 'Save Rules'}</span>
            </button>
          </div>

          {/* App Download + Login Rule */}
          <div style={{ ...adminInnerCardStyle(true), display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
            <div>
              <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#FFFFFF' }}>App Download + Login (APK Only)</div>
              <div style={{ fontSize: '11.5px', color: '#9CA3AF' }}>Max per IP: {rules.maxPerIp}</div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <select
                value={rules.app_login.enabled ? rules.app_login.passType : 'DISABLED'}
                onChange={(e) => {
                  const val = e.target.value;
                  setRules((prev) => ({
                    ...prev,
                    app_login: {
                      enabled: val !== 'DISABLED',
                      passType: val === 'DISABLED' ? prev.app_login.passType : val,
                    },
                  }));
                }}
                style={{ ...adminInputStyle, width: 'auto', minWidth: '175px' }}
              >
                <option value="DISABLED">Disabled</option>
                {PASS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Social Rules */}
          {socialConfigRows.map((item) => {
            const cfg = rules[item.key];
            return (
              <div key={item.key} style={{ ...adminInnerCardStyle(true), display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                  <span style={{ fontSize: '13.5px', fontWeight: 800, color: '#FFFFFF' }}>{item.title}</span>
                  <select
                    value={cfg.enabled ? cfg.passType : 'DISABLED'}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRules((prev) => ({
                        ...prev,
                        [item.key]: {
                          ...prev[item.key],
                          enabled: val !== 'DISABLED',
                          passType: val === 'DISABLED' ? prev[item.key].passType : val,
                        },
                      }));
                    }}
                    style={{ ...adminInputStyle, width: 'auto', minWidth: '175px' }}
                  >
                    <option value="DISABLED">Disabled</option>
                    {PASS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  type="url"
                  value={cfg.actionUrl || ''}
                  onChange={(e) =>
                    setRules((prev) => ({
                      ...prev,
                      [item.key]: { ...prev[item.key], actionUrl: e.target.value },
                    }))
                  }
                  placeholder={`Target URL override (${item.placeholder})`}
                  style={adminInputStyle}
                />
              </div>
            );
          })}
        </div>

        {/* Manual Grant Watchpass Card */}
        <form onSubmit={handleManualGrant} style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            <h2 style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>Manual Add / Grant Watchpass</h2>
            <div style={{ fontSize: '12px', color: '#9CA3AF', marginTop: '2px' }}>
              Immediately activate a free Watchpass for any user by email, phone, or user ID.
            </div>
          </div>

          <div>
            <label style={adminLabelStyle}>User Email / Mobile / User ID *</label>
            <input
              type="text"
              value={manualUserIdentifier}
              onChange={(e) => setManualUserIdentifier(e.target.value)}
              placeholder="e.g. user@gmail.com or 9876543210"
              style={adminInputStyle}
            />
          </div>

          <div>
            <label style={adminLabelStyle}>Select Watchpass Tier</label>
            <select
              value={manualPassType}
              onChange={(e) => setManualPassType(e.target.value)}
              style={adminInputStyle}
            >
              {PASS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={adminLabelStyle}>Admin Note (Optional)</label>
            <input
              type="text"
              value={manualNote}
              onChange={(e) => setManualNote(e.target.value)}
              placeholder="e.g. Verified Instagram follow bonus"
              style={adminInputStyle}
            />
          </div>

          <button type="submit" disabled={grantingManual} style={adminPrimaryBtnStyle(grantingManual)}>
            {grantingManual ? <Loader2 size={15} className="spin" /> : <Plus size={15} />}
            <span>{grantingManual ? 'Granting...' : 'Add Free Watchpass'}</span>
          </button>

          <div
            style={{
              ...adminInnerCardStyle(true, 'rgba(16, 185, 129, 0.25)'),
              backgroundColor: 'rgba(16, 185, 129, 0.06)',
              fontSize: '12px',
              color: '#A7F3D0',
              lineHeight: 1.5,
              display: 'flex',
              gap: '8px',
            }}
          >
            <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>
              <strong>Permanent Handle Lock:</strong> Even if Admin revokes a user&apos;s pass or the user unfollows and re-follows, their claimed handle stays permanently recorded in <code>social_reward_claims</code>.
            </span>
          </div>
        </form>
      </div>

      {/* Unified Records Table */}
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
              placeholder="Search handle, email, phone, IP..."
              style={{ ...adminInputStyle, paddingLeft: '36px' }}
            />
          </div>
        </div>

        <div style={{ overflowX: 'auto', width: '100%' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.1)', color: '#9CA3AF', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                <th style={{ padding: '10px 12px' }}>User</th>
                <th style={{ padding: '10px 12px' }}>Platform / Source</th>
                <th style={{ padding: '10px 12px' }}>Claimed Handle / ID</th>
                <th style={{ padding: '10px 12px' }}>IP Address</th>
                <th style={{ padding: '10px 12px' }}>Status</th>
                <th style={{ padding: '10px 12px' }}>Date (IST)</th>
                <th style={{ padding: '10px 12px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredEvents.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: '36px 12px', textAlign: 'center', color: '#6B7280' }}>
                    No matching reward or download records yet.
                  </td>
                </tr>
              ) : (
                filteredEvents.map((row) => {
                  const isBusy = busyRowId === row.id;
                  return (
                    <tr key={`${row.recordType}-${row.id}`} style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
                      <td style={{ padding: '11px 12px', color: '#FFFFFF' }}>
                        {row.userId ? (
                          <div>
                            <div style={{ fontWeight: 700 }}>{row.userName || 'Registered User'}</div>
                            <div style={{ fontSize: '11.5px', color: '#9CA3AF' }}>
                              {row.userEmail || '—'} {row.userPhone ? `• ${row.userPhone}` : ''}
                            </div>
                          </div>
                        ) : (
                          <span style={{ color: '#6B7280', fontStyle: 'italic' }}>Guest / Web Visitor</span>
                        )}
                      </td>
                      <td style={{ padding: '11px 12px' }}>
                        <span style={{ fontWeight: 700, color: '#E5E7EB' }}>{row.platform}</span>
                        {row.passType && (
                          <div style={{ fontSize: '11px', color: '#FDE68A' }}>{row.passType}</div>
                        )}
                      </td>
                      <td style={{ padding: '11px 12px', fontFamily: 'monospace', color: row.handleOrId ? '#FDE047' : '#6B7280', fontWeight: 700 }}>
                        {row.handleOrId || '—'}
                      </td>
                      <td style={{ padding: '11px 12px', fontFamily: 'monospace', fontSize: '12px', color: '#D1D5DB' }}>
                        {row.ipAddress}
                      </td>
                      <td style={{ padding: '11px 12px' }}>
                        {row.rewardStatus === 'granted' ? (
                          <span style={{ ...adminBadgeStyle('emerald'), display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <CheckCircle2 size={11} />
                            <span>Pass Granted</span>
                          </span>
                        ) : row.rewardStatus === 'blocked_ip_limit' ? (
                          <span style={{ ...adminBadgeStyle('rose'), display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <ShieldAlert size={11} />
                            <span>Blocked (IP Limit)</span>
                          </span>
                        ) : row.rewardStatus === 'revoked' ? (
                          <span style={adminBadgeStyle('rose')}>Revoked</span>
                        ) : (
                          <span style={adminBadgeStyle('neutral')}>Downloaded APK</span>
                        )}
                      </td>
                      <td style={{ padding: '11px 12px', color: '#9CA3AF', fontSize: '12px', whiteSpace: 'nowrap' }}>
                        <div>{formatIstDateTime(row.createdAt)}</div>
                        {row.expiresAt && (
                          <div style={{ fontSize: '11px', color: '#34D399' }}>Exp: {formatIstDateTime(row.expiresAt)}</div>
                        )}
                      </td>
                      <td style={{ padding: '11px 12px' }}>
                        {row.userId ? (
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleQuickAddRowPass(row)}
                              style={{
                                padding: '5px 9px',
                                borderRadius: '7px',
                                backgroundColor: 'rgba(16, 185, 129, 0.16)',
                                border: '1px solid rgba(16, 185, 129, 0.35)',
                                color: '#34D399',
                                fontSize: '11px',
                                fontWeight: 800,
                                cursor: isBusy ? 'wait' : 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <Plus size={11} />
                              <span>Add</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRevokeRowPass(row)}
                              style={{
                                padding: '5px 9px',
                                borderRadius: '7px',
                                backgroundColor: 'rgba(244, 63, 94, 0.14)',
                                border: '1px solid rgba(244, 63, 94, 0.32)',
                                color: '#FB7185',
                                fontSize: '11px',
                                fontWeight: 800,
                                cursor: isBusy ? 'wait' : 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <Trash2 size={11} />
                              <span>Remove</span>
                            </button>
                          </div>
                        ) : (
                          <span style={{ color: '#6B7280', fontSize: '11.5px' }}>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
