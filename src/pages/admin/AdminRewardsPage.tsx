import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Edit2,
  Gift,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  UserCheck,
  X,
} from 'lucide-react';
import {
  api,
  DEFAULT_REWARD_POPUP_CONFIG,
  RewardPopupConfig,
  UnifiedRewardRuleDto,
  UnifiedRewardRulesV2Dto,
} from '../../services/api';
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

type RewardType = 'watch_pass' | 'vip_plan' | 'single_title';
type DurationUnit = 'hours' | 'days' | 'months' | 'years';
type SourceKey = 'app_login' | 'instagram' | 'youtube' | 'telegram' | 'facebook';
type MainTab = 'downloads_apk' | 'social_claims' | 'settings';
type DownloadsSubFilter = 'all' | 'granted' | 'guest' | 'blocked_ip_limit';

interface DownloadApkRow {
  id: string;
  recordType: 'app_install' | 'download';
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  userPhone: string | null;
  ipAddress: string;
  userAgent: string;
  downloadCount: number;
  rewardStatus: 'granted' | 'blocked_ip_limit' | 'revoked' | 'download_only';
  rewardType: RewardType;
  planId: string | null;
  rewardLabel: string | null;
  durationValue: number | null;
  durationUnit: DurationUnit | null;
  hasActivePlan: boolean;
  createdAt: string;
  expiresAt: string | null;
}

interface SocialClaimRow {
  id: string;
  recordType: 'social_claim';
  userId: string | null;
  userName: string | null;
  userEmail: string | null;
  userPhone: string | null;
  platform: 'instagram' | 'youtube' | 'telegram' | 'facebook';
  platformLabel: string;
  handleOrId: string;
  ipAddress: string;
  rewardStatus: 'granted' | 'revoked';
  rewardType: RewardType;
  planId: string;
  rewardLabel: string;
  durationValue: number;
  durationUnit: DurationUnit;
  hasActivePlan: boolean;
  createdAt: string;
  expiresAt: string | null;
}

const DEFAULT_RULE: UnifiedRewardRuleDto = {
  enabled: true,
  rewardType: 'watch_pass',
  planId: 'PASS_24H',
  durationValue: 24,
  durationUnit: 'hours',
  maxPerIp: 2,
  actionUrl: '',
};

const DEFAULT_RULES_V2: UnifiedRewardRulesV2Dto = {
  app_login: { ...DEFAULT_RULE },
  instagram: { ...DEFAULT_RULE },
  youtube: { ...DEFAULT_RULE },
  telegram: { ...DEFAULT_RULE },
  facebook: { ...DEFAULT_RULE },
  popupConfig: { ...DEFAULT_REWARD_POPUP_CONFIG },
};

const WATCH_PASS_PLAN_OPTIONS = [
  { value: 'PASS_24H', label: '24-Hour Watchpass (PASS_24H)' },
  { value: 'PASS_3D', label: '3-Day Watchpass (PASS_3D)' },
  { value: 'PASS_7D', label: '7-Day Watchpass (PASS_7D)' },
  { value: 'PASS_15D', label: '15-Day Watchpass (PASS_15D)' },
  { value: 'PASS_30D', label: '30-Day Watchpass (PASS_30D)' },
];

const VIP_PLAN_OPTIONS = [
  { value: 'WEEKLY', label: 'Weekly VIP Plan (WEEKLY)' },
  { value: 'MONTHLY', label: 'Monthly VIP Plan (MONTHLY)' },
  { value: '3_MONTHS', label: '3-Month VIP Plan (3_MONTHS)' },
  { value: 'YEARLY', label: 'Yearly VIP Plan (YEARLY)' },
];

const SOURCE_META: Array<{
  key: SourceKey;
  title: string;
  subtitle: string;
  hasUrl?: boolean;
  urlPlaceholder?: string;
}> = [
  {
    key: 'app_login',
    title: 'App Download + APK Login Reward',
    subtitle: 'Activated automatically only when a user opens the Android APK and signs in.',
  },
  {
    key: 'instagram',
    title: 'Instagram Follow Reward',
    subtitle: 'Locked permanently per Instagram handle in social_reward_claims.',
    hasUrl: true,
    urlPlaceholder: 'https://instagram.com/yourhandle',
  },
  {
    key: 'youtube',
    title: 'YouTube Subscribe Reward',
    subtitle: 'Locked permanently per YouTube handle/channel in social_reward_claims.',
    hasUrl: true,
    urlPlaceholder: 'https://youtube.com/@yourchannel',
  },
  {
    key: 'telegram',
    title: 'Telegram Join Reward',
    subtitle: 'Locked permanently per Telegram username/ID in social_reward_claims.',
    hasUrl: true,
    urlPlaceholder: 'https://t.me/yourchannel',
  },
  {
    key: 'facebook',
    title: 'Facebook Follow Reward',
    subtitle: 'Locked permanently per Facebook username/ID in social_reward_claims.',
    hasUrl: true,
    urlPlaceholder: 'https://facebook.com/yourpage',
  },
];

function defaultPlanForType(t: RewardType): string {
  if (t === 'vip_plan') return 'MONTHLY';
  if (t === 'single_title') return 'SINGLE_TITLE';
  return 'PASS_24H';
}

function defaultDurationForType(t: RewardType): { val: number; unit: DurationUnit } {
  if (t === 'vip_plan') return { val: 1, unit: 'months' };
  if (t === 'single_title') return { val: 30, unit: 'days' };
  return { val: 24, unit: 'hours' };
}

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
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<MainTab>('downloads_apk');
  const [subFilter, setSubFilter] = useState<DownloadsSubFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [summary, setSummary] = useState({
    totalDownloads: 0,
    apkPassesGranted: 0,
    socialPassesGranted: 0,
    blockedIpLimit: 0,
  });
  const [rules, setRules] = useState<UnifiedRewardRulesV2Dto>(DEFAULT_RULES_V2);
  const [downloadAndApkRecords, setDownloadAndApkRecords] = useState<DownloadApkRow[]>([]);
  const [socialClaimRecords, setSocialClaimRecords] = useState<SocialClaimRow[]>([]);

  // Modal State for Add / Grant OR Edit Active Plan
  const [planModal, setPlanModal] = useState<{
    mode: 'add' | 'edit';
    recordType?: 'app_install' | 'social_claim' | 'download';
    recordId?: string;
    userId?: string;
    userLabel?: string;
    userEmail?: string | null;
    userPhone?: string | null;
    ipAddress?: string;
    handleOrId?: string;
    downloadCount?: number;
  } | null>(null);
  const [modalUserIdentifier, setModalUserIdentifier] = useState('');
  const [modalRewardType, setModalRewardType] = useState<RewardType>('watch_pass');
  const [modalPlanId, setModalPlanId] = useState('PASS_24H');
  const [modalDurationValue, setModalDurationValue] = useState(24);
  const [modalDurationUnit, setModalDurationUnit] = useState<DurationUnit>('hours');
  const [modalContentId, setModalContentId] = useState('');
  const [modalNote, setModalNote] = useState('');
  const [submittingModal, setSubmittingModal] = useState(false);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const res = await api.admin.getRewardsAnalytics();
      if (res?.summary) setSummary(res.summary);
      if (res?.rules) setRules({ ...DEFAULT_RULES_V2, ...res.rules });
      setDownloadAndApkRecords(Array.isArray(res?.downloadAndApkRecords) ? res.downloadAndApkRecords : []);
      setSocialClaimRecords(Array.isArray(res?.socialClaimRecords) ? res.socialClaimRecords : []);
    } catch (err: any) {
      showToast(err?.message || 'Failed to load App Download & Social Rewards analytics.', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void loadData(false);
  }, []);

  const handleRuleChange = (key: SourceKey, patch: Partial<UnifiedRewardRuleDto>) => {
    setRules((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  };

  const handlePopupConfigChange = (patch: Partial<RewardPopupConfig>) => {
    setRules((prev) => ({
      ...prev,
      popupConfig: {
        ...(prev.popupConfig || DEFAULT_REWARD_POPUP_CONFIG),
        ...patch,
      },
    }));
  };

  const handleSaveRules = async () => {
    setSavingRules(true);
    try {
      const res = await api.admin.updateRewardRules(rules);
      if (res?.rules) setRules(res.rules);
      showToast(res?.message || 'All reward rules saved live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save reward rules.', 'error');
    } finally {
      setSavingRules(false);
    }
  };

  const openAddPlanModal = (row?: {
    userId?: string | null;
    userEmail?: string | null;
    userPhone?: string | null;
    userName?: string | null;
    recordType?: 'app_install' | 'social_claim' | 'download';
    id?: string;
  }) => {
    const prefillId = row?.userEmail || row?.userPhone || row?.userId || '';
    setPlanModal({
      mode: 'add',
      recordType: row?.recordType,
      recordId: row?.id,
      userId: row?.userId || undefined,
      userLabel: row?.userName || row?.userEmail || row?.userPhone || undefined,
    });
    setModalUserIdentifier(prefillId);
    setModalRewardType('watch_pass');
    setModalPlanId('PASS_24H');
    setModalDurationValue(24);
    setModalDurationUnit('hours');
    setModalContentId('');
    setModalNote('');
  };

  const openEditPlanModal = (row: DownloadApkRow | SocialClaimRow) => {
    if (!row.userId) return;
    const rType = row.rewardType || 'watch_pass';
    setPlanModal({
      mode: 'edit',
      recordType: row.recordType,
      recordId: row.id,
      userId: row.userId,
      userLabel: row.userName || row.userEmail || row.userPhone || row.userId,
      userEmail: row.userEmail,
      userPhone: row.userPhone,
      ipAddress: row.ipAddress,
      handleOrId: 'handleOrId' in row ? row.handleOrId : undefined,
      downloadCount: 'downloadCount' in row ? row.downloadCount : undefined,
    });
    setModalUserIdentifier(row.userEmail || row.userPhone || row.userId);
    setModalRewardType(rType);
    setModalPlanId(row.planId || defaultPlanForType(rType));
    setModalDurationValue(row.durationValue || 24);
    setModalDurationUnit(row.durationUnit || 'hours');
    setModalContentId('');
    setModalNote('');
  };

  const handleSubmitPlanModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planModal) return;
    setSubmittingModal(true);
    try {
      if (planModal.mode === 'add') {
        const res = await api.admin.manualGrantReward({
          userIdentifier: modalUserIdentifier.trim(),
          rewardType: modalRewardType,
          planId: modalPlanId,
          durationValue: Number(modalDurationValue) || 1,
          durationUnit: modalDurationUnit,
          contentId: modalContentId.trim() || undefined,
          note: modalNote.trim() || undefined,
        });
        showToast(res.message || 'Reward plan granted successfully!', 'success');
      } else {
        const res = await api.admin.editUserRewardPlan({
          recordType: planModal.recordType,
          recordId: planModal.recordId,
          userId: planModal.userId!,
          rewardType: modalRewardType,
          planId: modalPlanId,
          durationValue: Number(modalDurationValue) || 1,
          durationUnit: modalDurationUnit,
          contentId: modalContentId.trim() || undefined,
        });
        showToast(res.message || 'Active reward plan updated!', 'success');
      }
      setPlanModal(null);
      await loadData(true);
    } catch (err: any) {
      showToast(err?.message || 'Failed to save reward plan.', 'error');
    } finally {
      setSubmittingModal(false);
    }
  };

  const handleRevokeRow = async (row: DownloadApkRow | SocialClaimRow) => {
    if (!row.userId) {
      showToast('Guest download rows have no user account to revoke.', 'info');
      return;
    }
    setBusyRowId(row.id);
    try {
      const res = await api.admin.revokeReward({
        recordType: row.recordType,
        recordId: row.id,
        userId: row.userId,
      });
      showToast(res.message || 'Active reward plan deactivated cleanly (record retained).', 'info');
      await loadData(true);
    } catch (err: any) {
      showToast(err?.message || 'Failed to revoke plan.', 'error');
    } finally {
      setBusyRowId(null);
    }
  };

  const filteredDownloadsAndApk = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return downloadAndApkRecords.filter((row) => {
      if (subFilter === 'granted' && row.rewardStatus !== 'granted') return false;
      if (subFilter === 'guest' && row.userId !== null) return false;
      if (subFilter === 'blocked_ip_limit' && row.rewardStatus !== 'blocked_ip_limit') return false;

      if (!q) return true;
      return (
        (row.userName || '').toLowerCase().includes(q) ||
        (row.userEmail || '').toLowerCase().includes(q) ||
        (row.userPhone || '').toLowerCase().includes(q) ||
        (row.ipAddress || '').toLowerCase().includes(q) ||
        (row.rewardLabel || '').toLowerCase().includes(q)
      );
    });
  }, [downloadAndApkRecords, subFilter, searchQuery]);

  const filteredSocialClaims = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return socialClaimRecords.filter((row) => {
      if (!q) return true;
      return (
        row.platformLabel.toLowerCase().includes(q) ||
        row.handleOrId.toLowerCase().includes(q) ||
        (row.userName || '').toLowerCase().includes(q) ||
        (row.userEmail || '').toLowerCase().includes(q) ||
        (row.userPhone || '').toLowerCase().includes(q) ||
        row.ipAddress.toLowerCase().includes(q)
      );
    });
  }, [socialClaimRecords, searchQuery]);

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
      label: 'APK Login Rewards Activated',
      value: summary.apkPassesGranted,
      icon: Smartphone,
      tone: '#34D399',
      bg: 'rgba(16, 185, 129, 0.14)',
      border: 'rgba(16, 185, 129, 0.35)',
    },
    {
      label: 'Social Media Claims',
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

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '96px 0', color: '#9CA3AF', gap: '10px' }}>
        <Loader2 size={20} className="spin" color="#F5C518" />
        <span>Loading App Download &amp; Social Rewards...</span>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1240px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header */}
      <div style={{ ...adminHeaderWrapStyle, paddingBottom: '18px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div>
          <div style={{ marginBottom: '6px' }}>
            <span style={adminBadgeStyle('amber')}>APP DOWNLOAD &amp; SOCIAL MEDIA REWARDS</span>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Gift size={24} color="#F5C518" />
            <span>App Download &amp; Social Media Rewards</span>
          </h1>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Unified download telemetry (guest &amp; logged-in IPs), login-only APK rewards, customizable Watchpass/VIP/Single-Title rules, and permanent social anti-abuse claims.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button type="button" onClick={() => openAddPlanModal()} style={adminPrimaryBtnStyle(false)}>
            <Plus size={15} />
            <span>Add / Grant Plan</span>
          </button>
          <button type="button" onClick={() => void loadData(true)} disabled={refreshing} style={adminSecondaryBtnStyle(false)}>
            <RefreshCw size={15} className={refreshing ? 'spin' : ''} />
            <span>{refreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Unified KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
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
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#D1D5DB', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  {card.label}
                </span>
                <Icon size={18} color={card.tone} />
              </div>
              <div style={{ fontSize: '28px', fontWeight: 900, color: '#FFFFFF', lineHeight: 1 }}>
                {card.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Navigation Tabs */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {[
            { id: 'downloads_apk' as MainTab, label: `Section A: All Downloads & APK (${downloadAndApkRecords.length})`, icon: Download },
            { id: 'social_claims' as MainTab, label: `Section B: Social Claims (${socialClaimRecords.length})`, icon: UserCheck },
            { id: 'settings' as MainTab, label: 'Settings & Reward Rules', icon: Settings },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '9px 15px',
                  borderRadius: '10px',
                  fontSize: '12.5px',
                  fontWeight: 800,
                  cursor: 'pointer',
                  backgroundColor: active ? '#F5C518' : 'rgba(255, 255, 255, 0.05)',
                  color: active ? '#0B0B10' : '#D1D5DB',
                  border: active ? '1px solid #FDE047' : '1px solid rgba(255, 255, 255, 0.12)',
                }}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {activeTab !== 'settings' && (
          <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: '340px' }}>
            <Search size={15} color="#9CA3AF" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search user, handle, email, IP..."
              style={{ ...adminInputStyle, paddingLeft: '36px' }}
            />
          </div>
        )}
      </div>

      {/* SECTION A: ALL DOWNLOADS & APK REWARDS */}
      {activeTab === 'downloads_apk' && (
        <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {[
                { id: 'all' as DownloadsSubFilter, label: `All (${downloadAndApkRecords.length})` },
                { id: 'granted' as DownloadsSubFilter, label: `Activated (${downloadAndApkRecords.filter((r) => r.rewardStatus === 'granted').length})` },
                { id: 'guest' as DownloadsSubFilter, label: `Guest Downloads (${downloadAndApkRecords.filter((r) => r.userId === null).length})` },
                { id: 'blocked_ip_limit' as DownloadsSubFilter, label: `Blocked IP (${downloadAndApkRecords.filter((r) => r.rewardStatus === 'blocked_ip_limit').length})` },
              ].map((pill) => {
                const active = subFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setSubFilter(pill.id)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      backgroundColor: active ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255, 255, 255, 0.04)',
                      border: active ? '1px solid rgba(245, 197, 24, 0.5)' : '1px solid rgba(255, 255, 255, 0.1)',
                      color: active ? '#FDE047' : '#D1D5DB',
                    }}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
            <span style={{ fontSize: '12px', color: '#9CA3AF' }}>
              Download clicks never grant passes — rewards activate strictly on Android APK Login.
            </span>
          </div>

          <div
            style={{
              ...adminInnerCardStyle(true, 'rgba(56, 189, 248, 0.28)'),
              backgroundColor: 'rgba(56, 189, 248, 0.08)',
              fontSize: '12px',
              color: '#BAE6FD',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <ShieldCheck size={16} style={{ flexShrink: 0 }} />
            <span>
              <strong>Permanent Ledger (1 User / IP = 1 Row):</strong> Entries are deduplicated automatically with a cumulative Downloads counter and are never deleted. User details remain strictly read-only; you can only grant, edit plan/expiry, or deactivate active passes.
            </span>
          </div>

          <div style={{ overflowX: 'auto', width: '100%' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.1)', color: '#9CA3AF', fontSize: '11px', textTransform: 'uppercase' }}>
                  <th style={{ padding: '10px 12px' }}>User / Visitor (Read-Only)</th>
                  <th style={{ padding: '10px 12px' }}>IP Address</th>
                  <th style={{ padding: '10px 12px' }}>Downloads</th>
                  <th style={{ padding: '10px 12px' }}>Status</th>
                  <th style={{ padding: '10px 12px' }}>Reward Plan &amp; Expiry</th>
                  <th style={{ padding: '10px 12px' }}>Last Activity (IST)</th>
                  <th style={{ padding: '10px 12px' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredDownloadsAndApk.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: '36px 12px', textAlign: 'center', color: '#6B7280' }}>
                      No download or APK reward records match your filter.
                    </td>
                  </tr>
                ) : (
                  filteredDownloadsAndApk.map((row) => {
                    const isBusy = busyRowId === row.id;
                    const canDeactivate = row.rewardStatus === 'granted' || row.hasActivePlan;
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
                            <span style={{ color: '#9CA3AF', fontStyle: 'italic' }}>Guest (Not Logged In)</span>
                          )}
                        </td>
                        <td style={{ padding: '11px 12px', fontFamily: 'monospace', fontSize: '12px', color: '#E5E7EB' }}>
                          {row.ipAddress}
                        </td>
                        <td style={{ padding: '11px 12px' }}>
                          <span style={{ ...adminBadgeStyle('amber'), fontWeight: 900 }}>
                            {row.downloadCount}
                          </span>
                        </td>
                        <td style={{ padding: '11px 12px' }}>
                          {row.rewardStatus === 'granted' ? (
                            <span style={{ ...adminBadgeStyle('emerald'), display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <CheckCircle2 size={11} />
                              <span>Activated</span>
                            </span>
                          ) : row.rewardStatus === 'blocked_ip_limit' ? (
                            <span style={{ ...adminBadgeStyle('rose'), display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                              <ShieldAlert size={11} />
                              <span>Blocked - IP Limit</span>
                            </span>
                          ) : row.rewardStatus === 'revoked' ? (
                            <span style={adminBadgeStyle('rose')}>Deactivated / Revoked</span>
                          ) : (
                            <span style={adminBadgeStyle('neutral')}>Downloaded Only</span>
                          )}
                        </td>
                        <td style={{ padding: '11px 12px' }}>
                          {row.rewardLabel ? (
                            <div>
                              <div style={{ fontWeight: 700, color: '#FDE68A' }}>{row.rewardLabel}</div>
                              <div style={{ fontSize: '11px', color: '#34D399' }}>
                                {row.expiresAt ? `Exp: ${formatIstDateTime(row.expiresAt)}` : '—'}
                              </div>
                            </div>
                          ) : (
                            <span style={{ color: '#6B7280' }}>No Reward</span>
                          )}
                        </td>
                        <td style={{ padding: '11px 12px', color: '#9CA3AF', fontSize: '12px', whiteSpace: 'nowrap' }}>
                          {formatIstDateTime(row.createdAt)}
                        </td>
                        <td style={{ padding: '11px 12px' }}>
                          {row.userId ? (
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openAddPlanModal(row)}
                                style={{
                                  padding: '5px 8px',
                                  borderRadius: '7px',
                                  backgroundColor: 'rgba(16, 185, 129, 0.16)',
                                  border: '1px solid rgba(16, 185, 129, 0.35)',
                                  color: '#34D399',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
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
                                onClick={() => openEditPlanModal(row)}
                                style={{
                                  padding: '5px 8px',
                                  borderRadius: '7px',
                                  backgroundColor: 'rgba(56, 189, 248, 0.16)',
                                  border: '1px solid rgba(56, 189, 248, 0.35)',
                                  color: '#38BDF8',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                <Edit2 size={11} />
                                <span>Edit Plan</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy || !canDeactivate}
                                onClick={() => void handleRevokeRow(row)}
                                title={canDeactivate ? 'Deactivate active reward pass without deleting this record' : 'No active reward to deactivate'}
                                style={{
                                  padding: '5px 8px',
                                  borderRadius: '7px',
                                  backgroundColor: canDeactivate ? 'rgba(244, 63, 94, 0.14)' : 'rgba(255, 255, 255, 0.04)',
                                  border: canDeactivate ? '1px solid rgba(244, 63, 94, 0.32)' : '1px solid rgba(255, 255, 255, 0.08)',
                                  color: canDeactivate ? '#FB7185' : '#6B7280',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  cursor: isBusy ? 'wait' : canDeactivate ? 'pointer' : 'not-allowed',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                <ShieldAlert size={11} />
                                <span>Deactivate Pass</span>
                              </button>
                            </div>
                          ) : (
                            <span style={{ color: '#6B7280', fontSize: '11.5px' }}>Guest Record</span>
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
      )}

      {/* SECTION B: SOCIAL MEDIA REWARD CLAIMS */}
      {activeTab === 'social_claims' && (
        <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div
            style={{
              ...adminInnerCardStyle(true, 'rgba(16, 185, 129, 0.3)'),
              backgroundColor: 'rgba(16, 185, 129, 0.08)',
              fontSize: '12px',
              color: '#A7F3D0',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <ShieldCheck size={16} style={{ flexShrink: 0 }} />
            <span>
              <strong>Permanent Unfollow Protection:</strong> Claimed social usernames/IDs are stored permanently in <code>social_reward_claims</code>. Even if you click Remove Pass, that username/ID remains blocked from claiming a second free pass.
            </span>
          </div>

          <div style={{ overflowX: 'auto', width: '100%' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.1)', color: '#9CA3AF', fontSize: '11px', textTransform: 'uppercase' }}>
                  <th style={{ padding: '10px 12px' }}>Platform</th>
                  <th style={{ padding: '10px 12px' }}>Submitted Handle / ID</th>
                  <th style={{ padding: '10px 12px' }}>User</th>
                  <th style={{ padding: '10px 12px' }}>IP Address</th>
                  <th style={{ padding: '10px 12px' }}>Granted Plan &amp; Expiry</th>
                  <th style={{ padding: '10px 12px' }}>Status</th>
                  <th style={{ padding: '10px 12px' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredSocialClaims.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: '36px 12px', textAlign: 'center', color: '#6B7280' }}>
                      No social reward claims recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredSocialClaims.map((row) => {
                    const isBusy = busyRowId === row.id;
                    return (
                      <tr key={row.id} style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
                        <td style={{ padding: '11px 12px', fontWeight: 800, color: '#FFFFFF' }}>
                          {row.platformLabel}
                        </td>
                        <td style={{ padding: '11px 12px', fontFamily: 'monospace', color: '#FDE047', fontWeight: 700 }}>
                          {row.handleOrId}
                        </td>
                        <td style={{ padding: '11px 12px', color: '#FFFFFF' }}>
                          <div style={{ fontWeight: 700 }}>{row.userName || 'Registered User'}</div>
                          <div style={{ fontSize: '11.5px', color: '#9CA3AF' }}>
                            {row.userEmail || '—'} {row.userPhone ? `• ${row.userPhone}` : ''}
                          </div>
                        </td>
                        <td style={{ padding: '11px 12px', fontFamily: 'monospace', fontSize: '12px', color: '#D1D5DB' }}>
                          {row.ipAddress}
                        </td>
                        <td style={{ padding: '11px 12px' }}>
                          <div style={{ fontWeight: 700, color: '#FDE68A' }}>{row.rewardLabel}</div>
                          <div style={{ fontSize: '11px', color: '#34D399' }}>
                            {row.expiresAt ? `Exp: ${formatIstDateTime(row.expiresAt)}` : formatIstDateTime(row.createdAt)}
                          </div>
                        </td>
                        <td style={{ padding: '11px 12px' }}>
                          {row.rewardStatus === 'granted' ? (
                            <span style={adminBadgeStyle('emerald')}>Granted</span>
                          ) : (
                            <span style={adminBadgeStyle('rose')}>Deactivated (Handle Locked)</span>
                          )}
                        </td>
                        <td style={{ padding: '11px 12px' }}>
                          {row.userId && (
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openAddPlanModal(row)}
                                style={{
                                  padding: '5px 8px',
                                  borderRadius: '7px',
                                  backgroundColor: 'rgba(16, 185, 129, 0.16)',
                                  border: '1px solid rgba(16, 185, 129, 0.35)',
                                  color: '#34D399',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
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
                                onClick={() => openEditPlanModal(row)}
                                style={{
                                  padding: '5px 8px',
                                  borderRadius: '7px',
                                  backgroundColor: 'rgba(56, 189, 248, 0.16)',
                                  border: '1px solid rgba(56, 189, 248, 0.35)',
                                  color: '#38BDF8',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                <Edit2 size={11} />
                                <span>Edit Plan</span>
                              </button>
                              <button
                                type="button"
                                disabled={isBusy || (row.rewardStatus !== 'granted' && !row.hasActivePlan)}
                                onClick={() => void handleRevokeRow(row)}
                                title="Deactivate active pass without deleting permanent claim record"
                                style={{
                                  padding: '5px 8px',
                                  borderRadius: '7px',
                                  backgroundColor:
                                    row.rewardStatus === 'granted' || row.hasActivePlan
                                      ? 'rgba(244, 63, 94, 0.14)'
                                      : 'rgba(255, 255, 255, 0.04)',
                                  border:
                                    row.rewardStatus === 'granted' || row.hasActivePlan
                                      ? '1px solid rgba(244, 63, 94, 0.32)'
                                      : '1px solid rgba(255, 255, 255, 0.08)',
                                  color:
                                    row.rewardStatus === 'granted' || row.hasActivePlan ? '#FB7185' : '#6B7280',
                                  fontSize: '11px',
                                  fontWeight: 800,
                                  cursor: isBusy
                                    ? 'wait'
                                    : row.rewardStatus === 'granted' || row.hasActivePlan
                                      ? 'pointer'
                                      : 'not-allowed',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                <ShieldAlert size={11} />
                                <span>Deactivate Pass</span>
                              </button>
                            </div>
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
      )}

      {/* TAB 3: EDITABLE REWARD SETTINGS (unified_reward_rules_v2) */}
      {activeTab === 'settings' && (
        <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={adminHeaderWrapStyle}>
            <div>
              <h2 style={{ fontSize: '17px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>
                Customize All App Download &amp; Social Media Rewards
              </h2>
              <div style={{ fontSize: '12.5px', color: '#9CA3AF', marginTop: '3px' }}>
                Configure Watchpass, VIP Plan, or Single Title Credit, exact custom validity (`Hours / Days / Months / Years`), and max rewards per IP.
              </div>
            </div>
            <button type="button" disabled={savingRules} onClick={() => void handleSaveRules()} style={adminPrimaryBtnStyle(savingRules)}>
              {savingRules ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
              <span>{savingRules ? 'Saving...' : 'Save Reward Settings'}</span>
            </button>
          </div>

          {/* Popup Display & Timing Controls */}
          <div
            style={{
              ...adminInnerCardStyle(true, 'rgba(56, 189, 248, 0.32)'),
              backgroundColor: 'rgba(56, 189, 248, 0.06)',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Clock size={17} color="#38BDF8" />
              <div>
                <div style={{ fontSize: '15px', fontWeight: 800, color: '#FFFFFF' }}>
                  Popup Display &amp; Timing
                </div>
                <div style={{ fontSize: '12px', color: '#9CA3AF' }}>
                  Control whether reward activation popups stay open until manually closed or auto-close after a set timer.
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', alignItems: 'end' }}>
              <div>
                <label style={adminLabelStyle}>Close Mode</label>
                <select
                  value={(rules.popupConfig || DEFAULT_REWARD_POPUP_CONFIG).closeMode}
                  onChange={(e) =>
                    handlePopupConfigChange({
                      closeMode: e.target.value === 'timer' ? 'timer' : 'manual',
                    })
                  }
                  style={adminInputStyle}
                >
                  <option value="manual">Manual Close Only (Recommended — Stays Open)</option>
                  <option value="timer">Auto-Close After Timer</option>
                </select>
              </div>

              <div>
                <label style={adminLabelStyle}>Auto-Close Seconds (5–60s)</label>
                <input
                  type="number"
                  min={5}
                  max={60}
                  disabled={(rules.popupConfig || DEFAULT_REWARD_POPUP_CONFIG).closeMode !== 'timer'}
                  value={(rules.popupConfig || DEFAULT_REWARD_POPUP_CONFIG).autoCloseSeconds}
                  onChange={(e) =>
                    handlePopupConfigChange({
                      autoCloseSeconds: Math.min(60, Math.max(5, parseInt(e.target.value || '15', 10) || 15)),
                    })
                  }
                  style={{
                    ...adminInputStyle,
                    opacity: (rules.popupConfig || DEFAULT_REWARD_POPUP_CONFIG).closeMode === 'timer' ? 1 : 0.45,
                    cursor: (rules.popupConfig || DEFAULT_REWARD_POPUP_CONFIG).closeMode === 'timer' ? 'text' : 'not-allowed',
                  }}
                />
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '14px' }}>
            {SOURCE_META.map((meta) => {
              const cfg = rules[meta.key];
              const planList =
                cfg.rewardType === 'vip_plan'
                  ? VIP_PLAN_OPTIONS
                  : cfg.rewardType === 'single_title'
                    ? [{ value: 'SINGLE_TITLE', label: 'Single Title Unlock Credit' }]
                    : WATCH_PASS_PLAN_OPTIONS;

              return (
                <div
                  key={meta.key}
                  style={{
                    ...adminInnerCardStyle(true, cfg.enabled ? 'rgba(245, 197, 24, 0.25)' : 'rgba(255, 255, 255, 0.08)'),
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '11px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
                    <div>
                      <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#FFFFFF' }}>{meta.title}</div>
                      <div style={{ fontSize: '11.5px', color: '#9CA3AF', marginTop: '2px' }}>{meta.subtitle}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRuleChange(meta.key, { enabled: !cfg.enabled })}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '8px',
                        fontSize: '11.5px',
                        fontWeight: 900,
                        cursor: 'pointer',
                        backgroundColor: cfg.enabled ? '#10B981' : 'rgba(255, 255, 255, 0.06)',
                        border: `1px solid ${cfg.enabled ? '#34D399' : 'rgba(255, 255, 255, 0.14)'}`,
                        color: cfg.enabled ? '#042F2E' : '#9CA3AF',
                        flexShrink: 0,
                      }}
                    >
                      {cfg.enabled ? 'ENABLED' : 'DISABLED'}
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                    <div>
                      <label style={adminLabelStyle}>Reward Type</label>
                      <select
                        value={cfg.rewardType}
                        onChange={(e) => {
                          const nextType = e.target.value as RewardType;
                          const defDur = defaultDurationForType(nextType);
                          handleRuleChange(meta.key, {
                            rewardType: nextType,
                            planId: defaultPlanForType(nextType),
                            durationValue: defDur.val,
                            durationUnit: defDur.unit,
                          });
                        }}
                        style={adminInputStyle}
                      >
                        <option value="watch_pass">Watchpass</option>
                        <option value="vip_plan">VIP Plan</option>
                        <option value="single_title">Single Title Credit</option>
                      </select>
                    </div>

                    <div>
                      <label style={adminLabelStyle}>Plan Template</label>
                      <select
                        value={cfg.planId}
                        onChange={(e) => handleRuleChange(meta.key, { planId: e.target.value })}
                        style={adminInputStyle}
                      >
                        {planList.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                    <div>
                      <label style={adminLabelStyle}>Validity</label>
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        value={cfg.durationValue}
                        onChange={(e) =>
                          handleRuleChange(meta.key, {
                            durationValue: Math.max(1, parseInt(e.target.value || '1', 10) || 1),
                          })
                        }
                        style={adminInputStyle}
                      />
                    </div>
                    <div>
                      <label style={adminLabelStyle}>Unit</label>
                      <select
                        value={cfg.durationUnit}
                        onChange={(e) =>
                          handleRuleChange(meta.key, { durationUnit: e.target.value as DurationUnit })
                        }
                        style={adminInputStyle}
                      >
                        <option value="hours">Hours</option>
                        <option value="days">Days</option>
                        <option value="months">Months</option>
                        <option value="years">Years</option>
                      </select>
                    </div>
                    <div>
                      <label style={adminLabelStyle}>Max / IP</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={cfg.maxPerIp}
                        onChange={(e) =>
                          handleRuleChange(meta.key, {
                            maxPerIp: Math.max(0, parseInt(e.target.value || '0', 10) || 0),
                          })
                        }
                        title="0 = unlimited per IP"
                        style={adminInputStyle}
                      />
                    </div>
                  </div>

                  {meta.hasUrl && (
                    <div>
                      <label style={adminLabelStyle}>Target Social Channel URL</label>
                      <input
                        type="url"
                        value={cfg.actionUrl || ''}
                        onChange={(e) => handleRuleChange(meta.key, { actionUrl: e.target.value })}
                        placeholder={meta.urlPlaceholder}
                        style={adminInputStyle}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ADD / EDIT REWARD PLAN MODAL */}
      {planModal && (
        <div
          onClick={() => setPlanModal(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9700,
            backgroundColor: 'rgba(5, 5, 10, 0.85)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <form
            onSubmit={handleSubmitPlanModal}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '460px',
              borderRadius: '18px',
              backgroundColor: '#12121A',
              border: '1px solid rgba(245, 197, 24, 0.35)',
              padding: '22px',
              color: '#FFFFFF',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.9)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 800, color: '#F5C518', textTransform: 'uppercase' }}>
                  {planModal.mode === 'add' ? 'Manual Plan Activation' : 'Edit Active Reward Plan & Expiry'}
                </div>
                <h3 style={{ fontSize: '18px', fontWeight: 900, margin: '2px 0 0', color: '#FFFFFF' }}>
                  {planModal.mode === 'add' ? 'Add / Grant Reward Plan' : `Edit Plan for ${planModal.userLabel}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPlanModal(null)}
                style={{ background: 'none', border: 'none', color: '#9CA3AF', cursor: 'pointer', padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>

            {planModal.mode === 'add' ? (
              <div>
                <label style={adminLabelStyle}>User Email / Mobile / User ID *</label>
                <input
                  type="text"
                  required
                  value={modalUserIdentifier}
                  onChange={(e) => setModalUserIdentifier(e.target.value)}
                  placeholder="user@gmail.com or 9876543210"
                  style={adminInputStyle}
                />
              </div>
            ) : (
              <div
                style={{
                  ...adminInnerCardStyle(true, 'rgba(255, 255, 255, 0.1)'),
                  backgroundColor: 'rgba(255, 255, 255, 0.03)',
                  fontSize: '12px',
                  color: '#D1D5DB',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>
                  User Details (Read-Only)
                </div>
                <div>
                  <strong>User:</strong> {planModal.userLabel || 'Registered User'}
                </div>
                {(planModal.userEmail || planModal.userPhone) && (
                  <div>
                    <strong>Contact:</strong> {planModal.userEmail || '—'}{planModal.userPhone ? ` • ${planModal.userPhone}` : ''}
                  </div>
                )}
                {planModal.ipAddress && (
                  <div>
                    <strong>IP:</strong> <code>{planModal.ipAddress}</code>
                    {planModal.downloadCount !== undefined ? ` • Downloads: ${planModal.downloadCount}` : ''}
                  </div>
                )}
                {planModal.handleOrId && (
                  <div>
                    <strong>Handle/ID:</strong> <code>{planModal.handleOrId}</code>
                  </div>
                )}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={adminLabelStyle}>Reward Type</label>
                <select
                  value={modalRewardType}
                  onChange={(e) => {
                    const nextType = e.target.value as RewardType;
                    const def = defaultDurationForType(nextType);
                    setModalRewardType(nextType);
                    setModalPlanId(defaultPlanForType(nextType));
                    setModalDurationValue(def.val);
                    setModalDurationUnit(def.unit);
                  }}
                  style={adminInputStyle}
                >
                  <option value="watch_pass">Watchpass</option>
                  <option value="vip_plan">VIP Plan</option>
                  <option value="single_title">Single Title Credit</option>
                </select>
              </div>

              <div>
                <label style={adminLabelStyle}>Plan</label>
                <select
                  value={modalPlanId}
                  onChange={(e) => setModalPlanId(e.target.value)}
                  style={adminInputStyle}
                >
                  {(modalRewardType === 'vip_plan'
                    ? VIP_PLAN_OPTIONS
                    : modalRewardType === 'single_title'
                      ? [{ value: 'SINGLE_TITLE', label: 'Single Title Credit' }]
                      : WATCH_PASS_PLAN_OPTIONS
                  ).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div>
                <label style={adminLabelStyle}>Custom Duration</label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={modalDurationValue}
                  onChange={(e) => setModalDurationValue(Math.max(1, parseInt(e.target.value || '1', 10) || 1))}
                  style={adminInputStyle}
                />
              </div>
              <div>
                <label style={adminLabelStyle}>Unit</label>
                <select
                  value={modalDurationUnit}
                  onChange={(e) => setModalDurationUnit(e.target.value as DurationUnit)}
                  style={adminInputStyle}
                >
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                  <option value="months">Months</option>
                  <option value="years">Years</option>
                </select>
              </div>
            </div>

            {modalRewardType === 'single_title' && (
              <div>
                <label style={adminLabelStyle}>Specific Movie / Series ID or Slug (Optional)</label>
                <input
                  type="text"
                  value={modalContentId}
                  onChange={(e) => setModalContentId(e.target.value)}
                  placeholder="Leave blank to issue redeemable credit"
                  style={adminInputStyle}
                />
              </div>
            )}

            {planModal.mode === 'add' && (
              <div>
                <label style={adminLabelStyle}>Admin Note (Optional)</label>
                <input
                  type="text"
                  value={modalNote}
                  onChange={(e) => setModalNote(e.target.value)}
                  placeholder="Manual bonus reward"
                  style={adminInputStyle}
                />
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '4px' }}>
              <button type="button" onClick={() => setPlanModal(null)} style={adminSecondaryBtnStyle(false)}>
                Cancel
              </button>
              <button type="submit" disabled={submittingModal} style={adminPrimaryBtnStyle(submittingModal)}>
                {submittingModal ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                <span>{submittingModal ? 'Saving...' : planModal.mode === 'add' ? 'Grant Plan Now' : 'Save Plan Changes'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
