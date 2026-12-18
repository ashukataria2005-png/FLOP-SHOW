import React, { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { api } from '../services/api';
import {
  User,
  Bookmark,
  Film,
  LogOut,
  Edit2,
  Check,
  ChevronRight,
  ShieldCheck,
  Clock,
  CheckCircle2,
  Settings,
  Lock,
  Key,
  Shield,
  Eye,
  EyeOff,
  Moon,
  Globe,
  Bell,
  Trash2,
  AlertCircle,
  RefreshCw,
  Sliders,
  Crown,
  Sparkles,
  Calendar,
  Zap,
  Ticket,
  MessageSquarePlus
} from 'lucide-react';



import { ContentItem } from '../types/content';
import { formatPassPlanName } from './LibraryPage';
import { Compass } from 'lucide-react';

interface ProfilePageProps {
  onNavigate: (tab: string, param?: string) => void;
  initialSection?: 'profile' | 'wallet' | 'subscription' | 'settings' | 'watchpasses' | 'watchlist';
  onSelectItem?: (item: ContentItem) => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ onNavigate, initialSection = 'profile', onSelectItem }) => {
  const {
    user,
    walletBalance,
    logout,
    logoutAllDevices,
    openAuthModal,
    updateProfile,
    isAuthenticated,
    subscriptionPlans,
    activeSubscription,
    pendingSubscription,
    hasActiveSubscription,
    plansEnabled,
    openSubscriptionModal,
    openWatchPassModal,
    openPlanSelector,
    refreshSubscriptionStatus,
    purchases,
    catalog,
    clearSearchHistory,
    myList,
    toggleMyList,
    upgradeOfferStatus,
    openUpgradeOffer,
    openRequestModal,
    showToast
  } = useApp();

  const [activeSection, setActiveSection] = useState<'profile' | 'watchlist' | 'subscription' | 'settings' | 'watchpasses'>(() => {
    if (initialSection === 'wallet') {
      return 'profile';
    }
    if (initialSection === 'watchpasses') {
      return 'subscription';
    }
    return (initialSection as any) || 'profile';
  });

  const savedItems = (myList || [])
    .map(id => (catalog || []).find(c => c.id === id))
    .filter((c): c is ContentItem => c !== undefined);
  const [planCategoryFilter, setPlanCategoryFilter] = useState<'all' | 'watch_pass' | 'vip'>('all');
  const [clearSearchSuccess, setClearSearchSuccess] = useState(false);

  const handleClearSearchHistory = () => {
    try {
      clearSearchHistory();
      setClearSearchSuccess(true);
      setTimeout(() => setClearSearchSuccess(false), 3000);
    } catch {
      // Ignore
    }
  };
  const [userWatchPasses, setUserWatchPasses] = useState<{ activePasses: any[]; expiredPasses: any[]; pendingPasses: any[] }>({
    activePasses: [],
    expiredPasses: [],
    pendingPasses: []
  });

  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(user.name);
  const [editEmail, setEditEmail] = useState(user.email);
  const [editPhone, setEditPhone] = useState(user.phone || '');

  // 2-Step OTP Contact Change Wizard State
  const [otpWizardOpen, setOtpWizardOpen] = useState(false);
  const [otpField, setOtpField] = useState<'email' | 'phone'>('email');
  const [otpStep, setOtpStep] = useState<1 | 2>(1);
  const [step1Channel, setStep1Channel] = useState<'email' | 'sms'>(() =>
    user.email && !user.email.endsWith('@flopshow.user') ? 'email' : 'sms'
  );
  const [step1ChallengeId, setStep1ChallengeId] = useState('');
  const [step1MaskedTarget, setStep1MaskedTarget] = useState('');
  const [step1OtpInput, setStep1OtpInput] = useState('');
  const [step1Token, setStep1Token] = useState('');
  const [step2NewValue, setStep2NewValue] = useState('');
  const [step2ChallengeId, setStep2ChallengeId] = useState('');
  const [step2MaskedTarget, setStep2MaskedTarget] = useState('');
  const [step2OtpInput, setStep2OtpInput] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);

  const openContactOtpWizard = (targetField: 'email' | 'phone', prefillNewValue?: string) => {
    const hasEmail = Boolean(user.email && !user.email.endsWith('@flopshow.user'));
    const hasPhone = Boolean(user.phone && /^[6-9]\d{9}$/.test(user.phone));
    setOtpField(targetField);
    setOtpStep(1);
    setStep1Channel(hasEmail ? 'email' : hasPhone ? 'sms' : 'email');
    setStep1ChallengeId('');
    setStep1MaskedTarget('');
    setStep1OtpInput('');
    setStep1Token('');
    setStep2NewValue(prefillNewValue || '');
    setStep2ChallengeId('');
    setStep2MaskedTarget('');
    setStep2OtpInput('');
    setOtpError(null);
    setOtpWizardOpen(true);
  };

  const handleSendStep1Otp = async () => {
    setOtpError(null);
    setOtpLoading(true);
    try {
      const res = await api.auth.sendCurrentContactOtp(step1Channel);
      setStep1ChallengeId(res.challengeId);
      setStep1MaskedTarget(res.maskedTarget);
      showToast(`Step 1 OTP sent to ${res.maskedTarget}`, 'success');
    } catch (err: any) {
      setOtpError(err?.message || 'Failed to send Step 1 OTP.');
    } finally {
      setOtpLoading(false);
    }
  };

  const handleVerifyStep1Otp = async () => {
    if (!step1ChallengeId) {
      setOtpError('Send OTP to your current contact first.');
      return;
    }
    if (step1OtpInput.trim().length < 4) {
      setOtpError('Enter the OTP sent to your current contact.');
      return;
    }
    setOtpError(null);
    setOtpLoading(true);
    try {
      const res = await api.auth.verifyCurrentContactOtp(step1ChallengeId, step1OtpInput.trim());
      setStep1Token(res.step1Token);
      setOtpStep(2);
      showToast('Current contact verified! Now enter and verify your new contact.', 'success');
    } catch (err: any) {
      setOtpError(err?.message || 'Step 1 OTP verification failed.');
    } finally {
      setOtpLoading(false);
    }
  };

  const handleSendStep2Otp = async () => {
    const cleanVal = step2NewValue.trim();
    if (!cleanVal) {
      setOtpError(otpField === 'phone' ? 'Enter new 10-digit mobile number.' : 'Enter new email address.');
      return;
    }
    setOtpError(null);
    setOtpLoading(true);
    try {
      const res = await api.auth.sendNewContactOtp(step1Token, otpField, cleanVal);
      setStep2ChallengeId(res.challengeId);
      setStep2MaskedTarget(res.maskedTarget);
      showToast(`Step 2 OTP sent to ${res.maskedTarget}`, 'success');
    } catch (err: any) {
      setOtpError(err?.message || 'Failed to send Step 2 OTP.');
    } finally {
      setOtpLoading(false);
    }
  };

  const handleCompleteStep2Update = async () => {
    if (!step2ChallengeId) {
      setOtpError('Send OTP to your new contact first.');
      return;
    }
    if (step2OtpInput.trim().length < 4) {
      setOtpError('Enter the Step 2 OTP received on your new contact.');
      return;
    }
    setOtpError(null);
    setOtpLoading(true);
    try {
      const res = await api.auth.completeContactUpdate(step2ChallengeId, step1Token, step2OtpInput.trim());
      updateProfile(
        res.user?.name || user.name,
        res.user?.email || (otpField === 'email' ? res.target : user.email),
        res.user?.phone ?? (otpField === 'phone' ? res.target : user.phone)
      );
      setOtpWizardOpen(false);
      setIsEditing(false);
      showToast(res.message || 'Account contact verified and updated!', 'success');
    } catch (err: any) {
      setOtpError(err?.message || 'Step 2 OTP verification failed.');
    } finally {
      setOtpLoading(false);
    }
  };

  useEffect(() => {
    setEditName(user.name);
    setEditEmail(user.email);
    setEditPhone(user.phone || '');
  }, [user.name, user.email, user.phone]);

  // Settings tab states
  const [qualityPref, setQualityPref] = useState(() => {
    return localStorage.getItem('flopshow_quality') || '1080p Full HD';
  });
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordStatus, setPasswordStatus] = useState<{ type: 'idle' | 'loading' | 'success' | 'error'; message: string }>({
    type: 'idle',
    message: ''
  });

  const [themePref, setThemePref] = useState<'dark' | 'oled'>(() => {
    return (localStorage.getItem('flopshow_theme') as 'dark' | 'oled') || 'dark';
  });
  const [langPref, setLangPref] = useState(() => {
    return localStorage.getItem('flopshow_lang_pref') || 'Hindi & English';
  });
  const [subsPref, setSubsPref] = useState(() => {
    return localStorage.getItem('flopshow_subs_pref') || 'English & Hindi (Auto)';
  });
  const [autoplayNext, setAutoplayNext] = useState(() => {
    return localStorage.getItem('flopshow_autoplay') !== 'false';
  });
  const [previewHover, setPreviewHover] = useState(() => {
    return localStorage.getItem('flopshow_preview_hover') !== 'false';
  });
  const [notifyReleases, setNotifyReleases] = useState(() => {
    return localStorage.getItem('flopshow_notify_releases') !== 'false';
  });
  const [notifyWallet, setNotifyWallet] = useState(() => {
    return localStorage.getItem('flopshow_notify_wallet') !== 'false';
  });
  const [clearDataSuccess, setClearDataSuccess] = useState(false);

  useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection === 'wallet' ? 'profile' : (initialSection as any));
    }
  }, [initialSection]);


  const fetchUserPasses = async () => {
    if (!isAuthenticated) return;
    try {
      const res = await api.watchPasses.getMyPasses();
      if (res) {
        setUserWatchPasses({
          activePasses: res.activePasses || [],
          expiredPasses: res.expiredPasses || [],
          pendingPasses: res.pendingPasses || []
        });
      }
    } catch {
      // Graceful fallback
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      fetchUserPasses();
      refreshSubscriptionStatus();
    }
  }, [isAuthenticated, walletBalance, activeSection]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim() || !editEmail.trim()) {
      showToast('Name and Email are required.', 'error');
      return;
    }
    const rawDigits = editPhone.replace(/\D/g, '');
    const normalizedPhone =
      rawDigits.length === 12 && rawDigits.startsWith('91')
        ? rawDigits.slice(2)
        : rawDigits.length === 11 && rawDigits.startsWith('0')
          ? rawDigits.slice(1)
          : rawDigits;
    if (normalizedPhone && (!/^[6-9]\d{9}$/.test(normalizedPhone) || /^(\d)\1{9}$/.test(normalizedPhone))) {
      showToast('Please enter a valid 10-digit Indian mobile number.', 'error');
      return;
    }
    const emailChanged = editEmail.trim().toLowerCase() !== (user.email || '').trim().toLowerCase();
    const phoneChanged = (normalizedPhone || '') !== (user.phone || '');

    if (isAuthenticated && (emailChanged || phoneChanged)) {
      if (editName.trim() !== user.name) {
        try {
          await api.auth.updateProfile(editName.trim(), user.email, undefined);
          updateProfile(editName.trim(), user.email, user.phone || null);
        } catch {
          // continue cleanly to OTP wizard
        }
      }
      if (emailChanged) {
        openContactOtpWizard('email', editEmail.trim());
      } else {
        openContactOtpWizard('phone', normalizedPhone);
      }
      return;
    }

    try {
      if (isAuthenticated) {
        const res = await api.auth.updateProfile(
          editName.trim(),
          user.email,
          undefined
        );
        updateProfile(
          res?.user?.name || editName.trim(),
          res?.user?.email || user.email,
          res?.user?.phone ?? (user.phone || null)
        );
      } else {
        updateProfile(editName.trim(), editEmail.trim(), normalizedPhone || null);
      }
      setIsEditing(false);
    } catch (err: any) {
      showToast(err?.message || 'Failed to update profile.', 'error');
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      setPasswordStatus({ type: 'error', message: 'Please enter your current password.' });
      return;
    }
    if (newPassword.length < 6) {
      setPasswordStatus({ type: 'error', message: 'New password must be at least 6 characters long.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordStatus({ type: 'error', message: 'New passwords do not match.' });
      return;
    }

    try {
      setPasswordStatus({ type: 'loading', message: 'Updating password securely...' });
      const res = await api.auth.changePassword(currentPassword, newPassword);
      if (res && res.success) {
        setPasswordStatus({
          type: 'success',
          message: 'Password updated successfully! Encrypted with secure server bcrypt hashing.'
        });
        setCurrentPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        setPasswordStatus({ type: 'error', message: (res as any)?.message || 'Failed to update password.' });
      }
    } catch (err: any) {
      setPasswordStatus({
        type: 'error',
        message: err?.message || 'Failed to update password. Verify your current password.'
      });
    }
  };

  const handleThemeChange = (newTheme: 'dark' | 'oled') => {
    setThemePref(newTheme);
    localStorage.setItem('flopshow_theme', newTheme);
    if (newTheme === 'oled') {
      document.documentElement.style.setProperty('--bg-base', '#000000');
      document.documentElement.style.setProperty('--bg-surface', '#050508');
    } else {
      document.documentElement.style.removeProperty('--bg-base');
      document.documentElement.style.removeProperty('--bg-surface');
    }
  };

  const handleClearWatchHistory = () => {
    try {
      localStorage.removeItem('watch_progress');
      setClearDataSuccess(true);
      setTimeout(() => setClearDataSuccess(false), 3000);
    } catch {
      // Ignore
    }
  };

  const activePurchases = purchases.filter(p => !p.isExpired);
  const hasAnyActivePlan = hasActiveSubscription || userWatchPasses.activePasses.length > 0 || activePurchases.length > 0;

  const getPlanDisplayName = () => {
    if (hasActiveSubscription && activeSubscription) {
      const planId = (activeSubscription as any).plan || (activeSubscription as any).plan_id || (activeSubscription as any).planId;
      if (planId === 'MONTHLY') return 'VIP Standard - 1 Month';
      if (planId === '3_MONTHS') return 'VIP Standard - 3 Months';
      if (planId === 'YEARLY') return 'VIP Annual Pass';
      if (planId === 'WEEKLY') return 'VIP Weekly Pass';
      return (activeSubscription as any).name || (planId ? `VIP ${planId}` : 'VIP Subscription');
    }
    if (userWatchPasses.activePasses.length > 0) {
      const p = userWatchPasses.activePasses[0];
      return formatPassPlanName(p);
    }
    if (activePurchases.length > 0) {
      const p = activePurchases[0];
      const match = catalog.find(
        c =>
          c.id === p.contentId ||
          c.id === p.canonicalContentId ||
          (p.slug && (c as any).slug === p.slug) ||
          (p.tmdbId && String(c.tmdbId || (c as any).tmdb_id || '') === String(p.tmdbId))
      );
      const displayTitle = match?.title || p.title;
      return displayTitle ? `${displayTitle} (30-Day Pass)` : 'Single Title Pass';
    }
    if (pendingSubscription) {
      return 'VIP Subscription (Pending Approval)';
    }
    if (userWatchPasses.pendingPasses.length > 0) {
      return 'Watch Pass (Pending Approval)';
    }
    return 'Free Tier';
  };

  const currentPlanName = getPlanDisplayName();

  const formatCountdown = (dateStr?: string) => {
    if (!dateStr) return '';
    const diffMs = new Date(dateStr).getTime() - Date.now();
    if (diffMs <= 0) return 'Expired';
    const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    if (days > 0) return `${days}d ${hours}h remaining`;
    const minutes = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
    return `${hours}h ${minutes}m remaining`;
  };

  return (
    <div style={{ padding: '24px 20px', maxWidth: '840px', margin: '0 auto' }}>
      {/* Top Section Tabs */}
      <div
        style={{
          display: 'flex',
          gap: '10px',
          marginBottom: '28px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          paddingBottom: '14px',
          overflowX: 'auto'
        }}
      >
        <button
          onClick={() => setActiveSection('profile')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            borderRadius: '12px',
            border: activeSection === 'profile' ? '1px solid rgba(245, 166, 35, 0.4)' : '1px solid transparent',
            backgroundColor: activeSection === 'profile' ? 'rgba(245, 166, 35, 0.12)' : 'rgba(255, 255, 255, 0.04)',
            color: activeSection === 'profile' ? 'var(--brand-gold, #F5C518)' : 'var(--text-secondary)',
            fontWeight: activeSection === 'profile' ? 700 : 500,
            fontSize: '14px',
            cursor: 'pointer',
            transition: 'all var(--transition-fast)'
          }}
        >
          <User size={16} />
          <span>Account Profile</span>
        </button>

        <button
          onClick={() => setActiveSection('settings')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 18px',
            borderRadius: '12px',
            border: activeSection === 'settings' ? '1px solid rgba(245, 166, 35, 0.4)' : '1px solid transparent',
            backgroundColor: activeSection === 'settings' ? 'rgba(245, 166, 35, 0.12)' : 'rgba(255, 255, 255, 0.04)',
            color: activeSection === 'settings' ? 'var(--brand-gold, #F5C518)' : 'var(--text-secondary)',
            fontWeight: activeSection === 'settings' ? 700 : 500,
            fontSize: '14px',
            cursor: 'pointer',
            transition: 'all var(--transition-fast)'
          }}
        >
          <Settings size={16} />
          <span>Settings</span>
        </button>
      </div>

      {/* SECTION 1: ACCOUNT PROFILE */}
      {activeSection === 'profile' && (
        <>
          {/* Profile Header Card */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '16px',
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              marginBottom: '14px',
              boxShadow: '0 8px 20px rgba(0, 0, 0, 0.35)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <div
                style={{
                  width: '54px',
                  height: '54px',
                  borderRadius: '50%',
                  backgroundColor: '#161624',
                  border: '2px solid var(--brand-gold)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--brand-gold)',
                  fontSize: '20px',
                  fontWeight: 800,
                  boxShadow: '0 4px 12px rgba(245, 166, 35, 0.25)',
                  flexShrink: 0
                }}
              >
                {user.avatarInitials}
              </div>

              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <h2 style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF', margin: 0 }}>{user.name}</h2>
                  {isAuthenticated && (
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: '9999px',
                        backgroundColor: 'rgba(245, 166, 35, 0.15)',
                        color: 'var(--brand-gold)',
                        fontSize: '11px',
                        fontWeight: 700
                      }}
                    >
                      {user.role || 'MEMBER'}
                    </span>
                  )}
                </div>
                <p style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '2px', marginBottom: 0 }}>
                  {user.email}
                  {user.phone ? ` · +91 ${user.phone}` : ' · No mobile linked'}
                </p>
                {plansEnabled && (
                <div style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-secondary)' }}>Plan:</span>
                  <span style={{
                    fontSize: '12px',
                    fontWeight: 800,
                    color: hasActiveSubscription || userWatchPasses.activePasses.length > 0 ? '#10B981' : 'var(--brand-gold, #F5C518)'
                  }}>
                    {currentPlanName}
                  </span>
                </div>
                )}
              </div>

              {isAuthenticated && (
                <button
                  onClick={() => setIsEditing(!isEditing)}
                  className="btn btn-ghost btn-sm"
                  style={{ gap: '6px' }}
                >
                  <Edit2 size={14} />
                  <span>{isEditing ? 'Close' : 'Edit Info'}</span>
                </button>
              )}
            </div>

            {/* In-place Profile Edit Form */}
            {isEditing && (
              <form
                onSubmit={handleSaveProfile}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  paddingTop: '16px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.08)'
                }}
              >
                <h4 style={{ fontSize: '14px', fontWeight: 700, color: 'var(--brand-gold)' }}>Edit Account Info</h4>
                <div>
                  <label style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      fontSize: '14px',
                      color: '#FFFFFF'
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                    Email
                  </label>
                  <input
                    type="email"
                    value={editEmail}
                    onChange={e => setEditEmail(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      fontSize: '14px',
                      color: '#FFFFFF'
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                    Mobile Number (10-digit)
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="9876543210"
                    value={editPhone}
                    onChange={e => setEditPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      fontSize: '14px',
                      color: '#FFFFFF'
                    }}
                  />
                </div>
                <div style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                  <button type="submit" className="btn btn-primary btn-sm">
                    <Check size={14} />
                    <span>Save Changes</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    className="btn btn-ghost btn-sm"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Navigation Shortcuts List */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '14px',
              overflow: 'hidden',
              marginBottom: '14px'
            }}
          >
            <button
              onClick={() => onNavigate('bonus')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                padding: '11px 14px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
                color: '#FFFFFF'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Sparkles size={17} color="var(--brand-gold)" />
                <span style={{ fontSize: '14px', fontWeight: 600 }}>Bonus &amp; Social Rewards</span>
              </div>
              <ChevronRight size={17} color="var(--text-muted)" />
            </button>

            <button
              onClick={() => onNavigate('library')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                padding: '11px 14px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
                color: '#FFFFFF'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Film size={17} color="var(--brand-gold)" />
                <span style={{ fontSize: '14px', fontWeight: 600 }}>Purchased Films & Series</span>
              </div>
              <ChevronRight size={17} color="var(--text-muted)" />
            </button>

            <button
              onClick={() => setActiveSection('watchlist')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                padding: '11px 14px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
                color: '#FFFFFF'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Bookmark size={17} color="var(--brand-gold)" />
                <span style={{ fontSize: '14px', fontWeight: 600 }}>My Saved List</span>
              </div>
              <ChevronRight size={17} color="var(--text-muted)" />
            </button>

            {plansEnabled && (
            <button
              onClick={() => setActiveSection('subscription')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                padding: '11px 14px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
                color: '#FFFFFF'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Crown size={17} color="var(--brand-gold)" />
                <span style={{ fontSize: '14px', fontWeight: 600 }}>My Subscription & OTT Plans</span>
              </div>
              <ChevronRight size={17} color="var(--text-muted)" />
            </button>
            )}

            <button
              onClick={() => onNavigate('bonus')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                padding: '11px 14px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
                color: '#FFFFFF'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Ticket size={17} color="var(--brand-gold)" />
                <span style={{ fontSize: '14px', fontWeight: 600 }}>Promo Codes</span>
              </div>
              <ChevronRight size={17} color="var(--text-muted)" />
            </button>

            <button
              onClick={openRequestModal}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                padding: '11px 14px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
                color: '#FFFFFF'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <MessageSquarePlus size={17} color="#34D399" />
                <span style={{ fontSize: '14px', fontWeight: 600 }}>Request Movie / Series</span>
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    padding: '2px 7px',
                    borderRadius: '999px',
                    backgroundColor: 'rgba(16, 185, 129, 0.16)',
                    color: '#34D399',
                    border: '1px solid rgba(16, 185, 129, 0.35)'
                  }}
                >
                  ~1 Hr Add
                </span>
              </div>
              <ChevronRight size={17} color="var(--text-muted)" />
            </button>

            {upgradeOfferStatus?.eligible && (
              <button
                onClick={openUpgradeOffer}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  width: '100%',
                  padding: '11px 14px',
                  borderBottom: '1px solid rgba(255, 255, 255, 0.06)',
                  backgroundColor: 'rgba(16, 185, 129, 0.08)',
                  color: '#FFFFFF'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Sparkles size={17} color="#34D399" />
                  <span style={{ fontSize: '14px', fontWeight: 700, color: '#34D399' }}>
                    VIP Upgrade Discount (₹{upgradeOfferStatus.finalVipPriceRupees})
                  </span>
                </div>
                <ChevronRight size={17} color="#34D399" />
              </button>
            )}

            <button
              onClick={() => setActiveSection('settings')}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                padding: '11px 14px',
                color: '#FFFFFF'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Settings size={17} color="var(--brand-gold)" />
                <span style={{ fontSize: '14px', fontWeight: 600 }}>Settings & Security Preferences</span>
              </div>
              <ChevronRight size={17} color="var(--text-muted)" />
            </button>
          </div>

          {/* Account Switcher / Sign Out */}
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            {isAuthenticated ? (
              <>
                <button
                  onClick={logout}
                  className="btn btn-secondary btn-block"
                  style={{ flex: '1 1 180px', color: '#F87171', borderColor: 'rgba(244, 63, 94, 0.3)' }}
                >
                  <LogOut size={16} />
                  <span>Sign Out</span>
                </button>
                <button
                  onClick={() => { void logoutAllDevices(); }}
                  className="btn btn-secondary btn-block"
                  style={{ flex: '1 1 200px', color: '#FCA5A5', borderColor: 'rgba(239, 68, 68, 0.35)' }}
                >
                  <Shield size={16} />
                  <span>Log Out From All Devices</span>
                </button>
              </>
            ) : (
              <button onClick={openAuthModal} className="btn btn-primary btn-block">
                <User size={16} />
                <span>Sign In / Create Account</span>
              </button>
            )}
          </div>
        </>
      )}

      {/* SECTION: MY SAVED LIST / WATCHLIST */}
      {activeSection === 'watchlist' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h2 style={{ fontSize: '22px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 4px', letterSpacing: '-0.01em' }}>
                My Saved List / Watchlist
              </h2>
              <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', margin: 0 }}>
                {savedItems.length} titles saved to watch later.
              </p>
            </div>
            {savedItems.length > 0 && (
              <button
                onClick={() => {
                  savedItems.forEach(it => toggleMyList(it.id));
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '7px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.25)',
                  color: '#F87171',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                <Trash2 size={14} />
                <span>Clear All Saved</span>
              </button>
            )}
          </div>

          {savedItems.length > 0 ? (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              {savedItems.map(item => (
                <div
                  key={item.id}
                  style={{
                    backgroundColor: 'var(--bg-surface, #12121A)',
                    borderRadius: '12px',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    padding: '10px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    boxShadow: '0 2px 10px rgba(0,0,0,0.25)'
                  }}
                >
                  <div
                    onClick={() => onSelectItem ? onSelectItem(item) : onNavigate('search', item.title)}
                    style={{
                      position: 'relative',
                      width: '108px',
                      height: '64px',
                      borderRadius: '8px',
                      overflow: 'hidden',
                      flexShrink: 0,
                      cursor: 'pointer',
                      backgroundColor: '#14141E'
                    }}
                  >
                    <img
                      src={item.backdropUrl || item.posterUrl}
                      alt={item.title}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        bottom: '4px',
                        left: '4px',
                        padding: '1px 5px',
                        borderRadius: '4px',
                        backgroundColor: 'rgba(10, 10, 15, 0.85)',
                        fontSize: '10px',
                        fontWeight: 800,
                        color: 'var(--brand-gold, #F5C518)'
                      }}
                    >
                      ★ {item.rating.toFixed(1)}
                    </div>
                  </div>

                  <div
                    onClick={() => onSelectItem ? onSelectItem(item) : onNavigate('search', item.title)}
                    style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
                  >
                    <h4
                      style={{
                        fontSize: '14.5px',
                        fontWeight: 700,
                        color: '#FFFFFF',
                        margin: '0 0 4px',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis'
                      }}
                    >
                      {item.title}
                    </h4>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#9CA3AF' }}>
                      <span>{item.releaseYear}</span>
                      <span>•</span>
                      <span style={{ textTransform: 'uppercase', fontSize: '10.5px', fontWeight: 700, color: '#D1D5DB' }}>
                        {item.type === 'series' ? 'Web Series' : 'Movie'}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    <button
                      onClick={() => onSelectItem ? onSelectItem(item) : onNavigate('search', item.title)}
                      style={{
                        padding: '7px 14px',
                        borderRadius: '8px',
                        backgroundColor: 'var(--brand-gold, #F5C518)',
                        color: '#0E0E12',
                        border: 'none',
                        fontWeight: 800,
                        fontSize: '12px',
                        cursor: 'pointer',
                        touchAction: 'manipulation'
                      }}
                    >
                      Watch
                    </button>
                    <button
                      onClick={() => toggleMyList(item.id)}
                      title="Remove from saved list"
                      aria-label={`Remove ${item.title} from saved list`}
                      style={{
                        padding: '7px 9px',
                        borderRadius: '8px',
                        backgroundColor: 'rgba(255, 255, 255, 0.06)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        color: '#9CA3AF',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        touchAction: 'manipulation'
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div
              style={{
                textAlign: 'center',
                padding: '70px 20px',
                backgroundColor: 'rgba(22, 22, 34, 0.35)',
                borderRadius: '20px',
                border: '1px dashed rgba(255, 255, 255, 0.12)',
                maxWidth: '520px',
                margin: '20px auto'
              }}
            >
              <div
                style={{
                  width: '60px',
                  height: '60px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(245, 197, 24, 0.12)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 16px',
                  color: 'var(--brand-gold)'
                }}
              >
                <Bookmark size={28} />
              </div>
              <h3 style={{ fontSize: '20px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 8px' }}>
                Your Saved List is Empty
              </h3>
              <p style={{ fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.6, margin: '0 0 24px' }}>
                Tap the "+ My list" button on any movie or series across the platform to save titles you want to watch later.
              </p>
              <button onClick={() => onNavigate('discover')} className="btn btn-primary btn-md">
                <Compass size={16} />
                <span>Explore Titles on Discover</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* SECTION: UNIFIED ACTIVE PASSES & SUBSCRIPTIONS */}
      {(activeSection === 'subscription' || activeSection === 'watchpasses') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '32px' }}>
          {/* Main Status Hero Card */}
          <div
            style={{
              background: hasAnyActivePlan
                ? 'linear-gradient(135deg, #2A1F0D 0%, #17141D 50%, #0E0E14 100%)'
                : 'linear-gradient(135deg, #1C1914 0%, #151318 50%, #0E0E14 100%)',
              border: hasAnyActivePlan
                ? '1.5px solid rgba(245, 197, 24, 0.5)'
                : '1.5px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '24px',
              padding: 'clamp(24px, 4vw, 36px)',
              position: 'relative',
              overflow: 'hidden',
              boxShadow: hasAnyActivePlan
                ? '0 16px 40px rgba(0, 0, 0, 0.6), 0 0 24px rgba(245, 197, 24, 0.15)'
                : '0 16px 40px rgba(0, 0, 0, 0.5)'
            }}
          >
            {/* Glow backdrop */}
            <div
              style={{
                position: 'absolute',
                top: '-60px',
                right: '-60px',
                width: '220px',
                height: '220px',
                borderRadius: '50%',
                background: hasAnyActivePlan
                  ? 'radial-gradient(circle, rgba(245, 197, 24, 0.28) 0%, transparent 70%)'
                  : 'radial-gradient(circle, rgba(168, 85, 247, 0.2) 0%, transparent 70%)',
                pointerEvents: 'none'
              }}
            />

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--brand-gold, #F5C518)' }}>
                <Crown size={20} />
                <span style={{ fontSize: '13px', fontWeight: 800, letterSpacing: '0.12em', textTransform: 'uppercase' }}>
                  Active Passes &amp; Subscriptions
                </span>
              </div>
              {hasAnyActivePlan ? (
                <span
                  style={{
                    backgroundColor: 'rgba(34, 197, 94, 0.15)',
                    color: '#4ADE80',
                    border: '1px solid rgba(34, 197, 94, 0.3)',
                    padding: '4px 10px',
                    borderRadius: '20px',
                    fontSize: '11px',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}
                >
                  <CheckCircle2 size={12} />
                  ACTIVE
                </span>
              ) : (pendingSubscription || userWatchPasses.pendingPasses.length > 0) ? (
                <span
                  style={{
                    backgroundColor: 'rgba(234, 179, 8, 0.15)',
                    color: '#FACC15',
                    border: '1px solid rgba(234, 179, 8, 0.3)',
                    padding: '4px 10px',
                    borderRadius: '20px',
                    fontSize: '11px',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px'
                  }}
                >
                  <Clock size={12} />
                  APPROVAL PENDING
                </span>
              ) : (
                <span
                  style={{
                    backgroundColor: 'rgba(255, 255, 255, 0.08)',
                    color: 'var(--text-secondary)',
                    padding: '4px 10px',
                    borderRadius: '20px',
                    fontSize: '11px',
                    fontWeight: 700
                  }}
                >
                  NO ACTIVE PLAN
                </span>
              )}
            </div>

            {hasAnyActivePlan ? (
              <div>
                <h1 style={{ fontSize: 'clamp(24px, 4vw, 32px)', fontWeight: 900, color: '#FFFFFF', marginBottom: '16px' }}>
                  Your Active Access Plans
                </h1>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '24px' }}>
                  {/* VIP Subscription if active */}
                  {hasActiveSubscription && activeSubscription && (
                    <div
                      style={{
                        backgroundColor: 'rgba(245, 197, 24, 0.08)',
                        border: '1px solid rgba(245, 197, 24, 0.3)',
                        borderRadius: '16px',
                        padding: '18px 20px'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <Crown size={20} color="var(--brand-gold)" />
                          <span style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF' }}>
                            {activeSubscription.plan === 'MONTHLY' ? 'VIP Standard - 1 Month' : activeSubscription.plan === '3_MONTHS' ? 'VIP Standard - 3 Months' : activeSubscription.plan === 'YEARLY' ? 'VIP Annual Pass' : `${activeSubscription.plan} Pass`}
                          </span>
                        </div>
                        <span
                          style={{
                            padding: '3px 10px',
                            borderRadius: '9999px',
                            backgroundColor: 'rgba(16, 185, 129, 0.2)',
                            color: '#10B981',
                            fontSize: '12px',
                            fontWeight: 800
                          }}
                        >
                          ACTIVE VIP
                        </span>
                      </div>
                      <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                        Unlimited streaming of all movies and web series unlocked. Full HD &amp; 4K streaming.
                      </p>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '18px', fontSize: '13px', color: '#D1D5DB' }}>
                        {activeSubscription.start_date && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <Calendar size={15} color="var(--brand-gold)" />
                            <span>Started: <strong>{new Date(activeSubscription.start_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</strong></span>
                          </div>
                        )}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Calendar size={15} color="var(--brand-gold)" />
                          <span>Valid until: <strong>{new Date(activeSubscription.end_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</strong></span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Clock size={15} color="var(--brand-gold)" />
                          <span>Countdown: <strong style={{ color: '#10B981' }}>{formatCountdown(activeSubscription.end_date)}</strong></span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Active Watch Passes */}
                  {userWatchPasses.activePasses.map((p: any, idx: number) => {
                    const passTitle = formatPassPlanName(p);
                    const expStr = p.expires_at || p.expiresAt;
                    const startStr = p.created_at || p.createdAt || p.start_date || p.startsAt;
                    return (
                      <div
                        key={p.id || idx}
                        style={{
                          backgroundColor: 'rgba(16, 185, 129, 0.08)',
                          border: '1px solid rgba(16, 185, 129, 0.3)',
                          borderRadius: '16px',
                          padding: '18px 20px'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <Zap size={20} color="#10B981" />
                            <span style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF' }}>
                              {passTitle}
                            </span>
                          </div>
                          <span
                            style={{
                              padding: '3px 10px',
                              borderRadius: '9999px',
                              backgroundColor: 'rgba(16, 185, 129, 0.2)',
                              color: '#10B981',
                              fontSize: '12px',
                              fontWeight: 800
                            }}
                          >
                            ACTIVE PASS
                          </span>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '18px', fontSize: '13px', color: '#D1D5DB' }}>
                          {startStr && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Calendar size={15} color="#10B981" />
                              <span>Started: <strong>{new Date(startStr).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</strong></span>
                            </div>
                          )}
                          {expStr && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Calendar size={15} color="#10B981" />
                              <span>Valid until: <strong>{new Date(expStr).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</strong></span>
                            </div>
                          )}
                          {expStr && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Clock size={15} color="#10B981" />
                              <span>Countdown: <strong style={{ color: '#10B981' }}>{formatCountdown(expStr)}</strong></span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Active Single Movie Passes */}
                  {activePurchases.map((p, idx) => {
                    const item = catalog.find(c => c.id === p.contentId);
                    return (
                      <div
                        key={p.id || idx}
                        style={{
                          backgroundColor: 'rgba(168, 85, 247, 0.08)',
                          border: '1px solid rgba(168, 85, 247, 0.3)',
                          borderRadius: '16px',
                          padding: '18px 20px'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', marginBottom: '10px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <Film size={20} color="#C084FC" />
                            <span style={{ fontSize: '18px', fontWeight: 800, color: '#FFFFFF' }}>
                              {item?.title || 'Single Title Pass'}
                            </span>
                          </div>
                          <span
                            style={{
                              padding: '3px 10px',
                              borderRadius: '9999px',
                              backgroundColor: 'rgba(168, 85, 247, 0.2)',
                              color: '#C084FC',
                              fontSize: '12px',
                              fontWeight: 800
                            }}
                          >
                            ACTIVE MOVIE PASS
                          </span>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '18px', fontSize: '13px', color: '#D1D5DB' }}>
                          {p.purchasedAt && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Calendar size={15} color="#C084FC" />
                              <span>Purchased: <strong>{new Date(p.purchasedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</strong></span>
                            </div>
                          )}
                          {p.expiresAt && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Calendar size={15} color="#C084FC" />
                              <span>Valid until: <strong>{new Date(p.expiresAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</strong></span>
                            </div>
                          )}
                          {p.expiresAt && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Clock size={15} color="#C084FC" />
                              <span>Countdown: <strong style={{ color: '#C084FC' }}>{formatCountdown(p.expiresAt)}</strong></span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                  <button
                    onClick={() => openPlanSelector()}
                    className="btn btn-primary"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 20px', fontWeight: 700 }}
                  >
                    <Sparkles size={16} />
                    <span>Renew or Explore Other Plans</span>
                  </button>
                </div>
              </div>
            ) : pendingSubscription || userWatchPasses.pendingPasses.length > 0 ? (
              <div>
                <h1 style={{ fontSize: 'clamp(22px, 3.5vw, 30px)', fontWeight: 900, color: '#FACC15', marginBottom: '8px' }}>
                  Payment Verification Underway
                </h1>
                <p style={{ fontSize: '14px', color: 'var(--text-secondary)', lineHeight: '1.6', marginBottom: '18px', maxWidth: '600px' }}>
                  {pendingSubscription ? (
                    <>Your request for the <strong>{pendingSubscription.plan.toUpperCase()}</strong> plan (₹{pendingSubscription.amount_paid}) with UTR reference <code style={{ color: '#FFFFFF', backgroundColor: 'rgba(255,255,255,0.1)', padding: '2px 6px', borderRadius: '4px' }}>{pendingSubscription.payment_reference}</code> has been submitted. Our administrators are verifying your transaction.</>
                  ) : (
                    <>Your watch pass payment request is currently being verified by our administrators. Access will activate automatically once approved.</>
                  )}
                </p>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#FACC15', backgroundColor: 'rgba(234, 179, 8, 0.1)', border: '1px solid rgba(234, 179, 8, 0.25)', padding: '8px 14px', borderRadius: '10px', fontSize: '13px', fontWeight: 600 }}>
                  <Clock size={15} />
                  <span>Typically verified within 10 to 30 minutes</span>
                </div>
              </div>
            ) : (
              <div>
                <h1 style={{ fontSize: 'clamp(24px, 4vw, 34px)', fontWeight: 900, color: '#FFFFFF', marginBottom: '8px' }}>
                  No active plans currently. Explore passes &amp; subscriptions.
                </h1>
                <p style={{ fontSize: '14px', color: 'var(--text-secondary)', lineHeight: '1.6', marginBottom: '20px', maxWidth: '600px' }}>
                  Unlock all 300+ blockbuster movies, exclusive web series originals, and full seasons with an all-inclusive VIP pass or single-event watch passes.
                </p>
                <button
                  onClick={() => openPlanSelector()}
                  className="btn btn-primary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '12px 24px', fontWeight: 700, fontSize: '15px' }}
                >
                  <Crown size={18} />
                  <span>View Plans</span>
                </button>
              </div>
            )}
          </div>

          {/* All Available Plans Section (Watch Passes + VIP Subscriptions) */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '14px', marginBottom: '20px' }}>
              <div>
                <h2 style={{ fontSize: '22px', fontWeight: 800, color: '#FFFFFF', marginBottom: '4px' }}>
                  Available Passes &amp; Subscriptions
                </h2>
                <p style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  Choose flexible event-based Watch Passes or upgrade to full VIP subscriptions. Pay via any UPI app with instant or manual verification.
                </p>
              </div>

              {/* Plan Category Filter */}
              <div style={{ display: 'flex', gap: '8px', backgroundColor: 'rgba(255, 255, 255, 0.05)', padding: '4px', borderRadius: '12px' }}>
                <button
                  onClick={() => setPlanCategoryFilter('all')}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    backgroundColor: planCategoryFilter === 'all' ? 'var(--brand-gold)' : 'transparent',
                    color: planCategoryFilter === 'all' ? '#000000' : '#E5E7EB'
                  }}
                >
                  All Plans (7)
                </button>
                <button
                  onClick={() => setPlanCategoryFilter('watch_pass')}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    backgroundColor: planCategoryFilter === 'watch_pass' ? 'var(--brand-gold)' : 'transparent',
                    color: planCategoryFilter === 'watch_pass' ? '#000000' : '#E5E7EB'
                  }}
                >
                  Watch Passes (4)
                </button>
                <button
                  onClick={() => setPlanCategoryFilter('vip')}
                  style={{
                    padding: '6px 14px',
                    borderRadius: '8px',
                    border: 'none',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    backgroundColor: planCategoryFilter === 'vip' ? 'var(--brand-gold)' : 'transparent',
                    color: planCategoryFilter === 'vip' ? '#000000' : '#E5E7EB'
                  }}
                >
                  VIP Subscriptions (3)
                </button>
              </div>
            </div>

            {/* Combined Plans Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                gap: '20px'
              }}
            >
              {/* 1. Watch Pass Tiers */}
              {(planCategoryFilter === 'all' || planCategoryFilter === 'watch_pass') && [
                {
                  id: 'PASS_24H' as const,
                  name: '24 Hours Pass',
                  durationLabel: '24 Hours',
                  price: 19,
                  badge: 'Quick Pass',
                  features: ['24 Hours Full Catalog Access', 'HD 720p Streaming', '1 Device Supported', 'Instant Activation']
                },
                {
                  id: 'PASS_3D' as const,
                  name: '3 Days Pass',
                  durationLabel: '3 Days',
                  price: 29,
                  badge: 'Weekend Pass',
                  features: ['3 Days Full Catalog Access', 'HD 720p Streaming', '1 Device + 1 Tablet', 'Binge Weekend Access']
                },
                {
                  id: 'PASS_7D' as const,
                  name: '7 Days Pass',
                  durationLabel: '7 Days',
                  price: 44,
                  badge: 'Recommended',
                  features: ['7 Days Full Catalog Access', 'Full HD 1080p Streaming', 'Download Available', '2 Devices + TV Cast']
                },
                {
                  id: 'PASS_15D' as const,
                  name: '15 Days Pass',
                  durationLabel: '15 Days',
                  price: 69,
                  badge: 'Best Value Pass',
                  features: ['15 Days Full Catalog Access', 'Full HD 1080p Streaming', 'Ad-Free Playback', '3 Devices + TV Cast']
                }
              ].map(pass => {
                const isRecommended = pass.id === 'PASS_7D';
                const hasThisActive = userWatchPasses.activePasses.some((p: any) => (p.plan_type || p.planType) === pass.id.replace('PASS_', ''));

                return (
                  <div
                    key={pass.id}
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderRadius: '20px',
                      border: isRecommended
                        ? '2px solid #10B981'
                        : hasThisActive
                        ? '1.5px solid rgba(16, 185, 129, 0.4)'
                        : '1px solid rgba(255, 255, 255, 0.08)',
                      padding: '24px',
                      position: 'relative',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      boxShadow: isRecommended ? '0 12px 30px rgba(16, 185, 129, 0.15)' : 'none'
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        top: '-12px',
                        left: '50%',
                        transform: 'translateX(-50%)',
                        backgroundColor: '#10B981',
                        color: '#000000',
                        fontSize: '11px',
                        fontWeight: 900,
                        padding: '3px 12px',
                        borderRadius: '12px',
                        textTransform: 'uppercase',
                        letterSpacing: '0.08em'
                      }}
                    >
                      {pass.badge}
                    </div>

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', marginTop: '4px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 800, color: '#10B981', textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Zap size={14} />
                          {pass.name}
                        </span>
                        {hasThisActive && (
                          <span style={{ fontSize: '11px', fontWeight: 700, color: '#4ADE80', backgroundColor: 'rgba(34, 197, 94, 0.15)', padding: '2px 8px', borderRadius: '10px' }}>
                            Active
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginBottom: '16px' }}>
                        <span style={{ fontSize: '32px', fontWeight: 900, color: '#FFFFFF' }}>
                          ₹{pass.price}
                        </span>
                        <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                          / {pass.durationLabel}
                        </span>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '24px' }}>
                        {pass.features.map((f, i) => (
                          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#D1D5DB' }}>
                            <CheckCircle2 size={15} color="#10B981" />
                            <span>{f}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <button
                      onClick={() => openWatchPassModal(null, pass.id, 'pay')}
                      className="btn btn-secondary btn-block"
                      style={{
                        fontWeight: 700,
                        borderColor: 'rgba(16, 185, 129, 0.4)',
                        color: '#FFFFFF'
                      }}
                    >
                      Get {pass.name}
                    </button>
                  </div>
                );
              })}

              {/* 2. VIP Subscription Tiers */}
              {(planCategoryFilter === 'all' || planCategoryFilter === 'vip') && subscriptionPlans.map((plan) => {
                const isCurrentActive = activeSubscription?.plan === plan.id;
                const isPendingForThis = pendingSubscription?.plan === plan.id;
                const isPopular = plan.id === 'MONTHLY';

                return (
                  <div
                    key={plan.id}
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderRadius: '20px',
                      border: isPopular
                        ? '2px solid var(--brand-gold, #F5C518)'
                        : isCurrentActive
                        ? '1.5px solid rgba(34, 197, 94, 0.4)'
                        : '1px solid rgba(255, 255, 255, 0.08)',
                      padding: '24px',
                      position: 'relative',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      boxShadow: isPopular ? '0 12px 30px rgba(245, 197, 24, 0.15)' : 'none'
                    }}
                  >
                    {isPopular && (
                      <div
                        style={{
                          position: 'absolute',
                          top: '-12px',
                          left: '50%',
                          transform: 'translateX(-50%)',
                          backgroundColor: 'var(--brand-gold, #F5C518)',
                          color: '#000000',
                          fontSize: '11px',
                          fontWeight: 900,
                          padding: '3px 12px',
                          borderRadius: '12px',
                          textTransform: 'uppercase',
                          letterSpacing: '0.08em'
                        }}
                      >
                        Most Popular
                      </div>
                    )}

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', marginTop: '4px' }}>
                        <span style={{ fontSize: '13px', fontWeight: 800, color: 'var(--brand-gold, #F5C518)', textTransform: 'uppercase', letterSpacing: '0.08em', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Crown size={14} />
                          {plan.name}
                        </span>
                        {isCurrentActive && (
                          <span style={{ fontSize: '11px', fontWeight: 700, color: '#4ADE80', backgroundColor: 'rgba(34, 197, 94, 0.15)', padding: '2px 8px', borderRadius: '10px' }}>
                            Current Plan
                          </span>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginBottom: '16px' }}>
                        <span style={{ fontSize: '32px', fontWeight: 900, color: '#FFFFFF' }}>
                          ₹{plan.priceRupees}
                        </span>
                        <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                          / {plan.durationDays === 7 ? 'week' : plan.durationDays === 30 ? 'month' : plan.durationDays === 90 ? '3 months' : 'year'}
                        </span>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '24px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#D1D5DB' }}>
                          <CheckCircle2 size={15} color="var(--brand-gold, #F5C518)" />
                          <span>Full HD &amp; 4K Ultra HD</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#D1D5DB' }}>
                          <CheckCircle2 size={15} color="var(--brand-gold, #F5C518)" />
                          <span>Unlimited movies &amp; web series</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#D1D5DB' }}>
                          <CheckCircle2 size={15} color="var(--brand-gold, #F5C518)" />
                          <span>Ad-free cinema experience</span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#D1D5DB' }}>
                          <CheckCircle2 size={15} color="var(--brand-gold, #F5C518)" />
                          <span>Zero per-content charges</span>
                        </div>
                      </div>
                    </div>

                    <button
                      onClick={() => openSubscriptionModal(plan.id, 'pay')}
                      className={isPopular ? 'btn btn-primary btn-block' : 'btn btn-secondary btn-block'}
                      disabled={isPendingForThis}
                      style={{
                        fontWeight: 700,
                        opacity: isPendingForThis ? 0.7 : 1,
                        cursor: isPendingForThis ? 'not-allowed' : 'pointer'
                      }}
                    >
                      {isPendingForThis
                        ? 'Verification In Progress'
                        : isCurrentActive
                        ? 'Extend This Pass'
                        : `Get ${plan.name}`}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Compare All Modal Trigger */}
            <div style={{ textAlign: 'center', marginTop: '24px' }}>
              <button
                onClick={() => openPlanSelector()}
                style={{
                  background: 'transparent',
                  border: '1px solid rgba(245, 197, 24, 0.3)',
                  color: 'var(--brand-gold, #F5C518)',
                  padding: '10px 24px',
                  borderRadius: '12px',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px'
                }}
              >
                <Sparkles size={16} />
                <span>Open Plan Selector &amp; Promo Code Checkout</span>
              </button>
            </div>
          </div>

          {/* Past / Expired Passes History (if any) */}
          {userWatchPasses.expiredPasses.length > 0 && (
            <div style={{ marginTop: '8px' }}>
              <h4 style={{ fontSize: '15px', fontWeight: 800, color: '#9CA3AF', marginBottom: '12px' }}>
                Past / Expired Passes ({userWatchPasses.expiredPasses.length})
              </h4>
              <div style={{ backgroundColor: 'var(--bg-surface)', borderRadius: '16px', border: '1px solid rgba(255, 255, 255, 0.08)', overflow: 'hidden' }}>
                {userWatchPasses.expiredPasses.map((p: any) => (
                  <div
                    key={p.id}
                    style={{
                      padding: '14px 18px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                      fontSize: '13px'
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, color: '#FFFFFF' }}>{p.content_title || 'Catalog Pass'}</div>
                      <div style={{ fontSize: '11px', color: '#9CA3AF' }}>Expired on {new Date(p.expires_at || p.updated_at).toLocaleDateString('en-IN')}</div>
                    </div>
                    <span style={{ fontSize: '11px', fontWeight: 700, color: '#9CA3AF', padding: '2px 8px', borderRadius: '6px', backgroundColor: 'rgba(255, 255, 255, 0.05)' }}>
                      EXPIRED
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Secure Guarantee Note */}
          <div
            style={{
              backgroundColor: 'rgba(255, 255, 255, 0.03)',
              borderRadius: '16px',
              border: '1px solid rgba(255, 255, 255, 0.06)',
              padding: '16px 20px',
              display: 'flex',
              alignItems: 'center',
              gap: '14px'
            }}
          >
            <ShieldCheck size={24} color="var(--brand-gold, #F5C518)" style={{ flexShrink: 0 }} />
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
              All subscription &amp; watch pass transactions are protected by FLOPSHOW's secure manual verification. After paying via UPI QR or VPA, simply paste your 12-digit UTR reference. Our team activates your pass upon receipt.
            </p>
          </div>
        </div>
      )}

      {/* SECTION 3: USER SETTINGS */}
      {activeSection === 'settings' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Header Banner */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '24px',
              padding: '24px 28px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '16px',
              flexWrap: 'wrap'
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Settings size={22} color="var(--brand-gold)" />
                <h2 style={{ fontSize: '20px', fontWeight: 800, color: '#FFFFFF' }}>Preferences & Account Settings</h2>
              </div>
            </div>
          </div>

          {/* 1. Account Information */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '20px',
              padding: '24px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <User size={18} color="var(--brand-gold)" />
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#FFFFFF' }}>Account Information</h3>
              </div>
              {isAuthenticated && !isEditing && (
                <button onClick={() => setIsEditing(true)} className="btn btn-ghost btn-sm" style={{ gap: '6px' }}>
                  <Edit2 size={13} />
                  <span>Edit Info</span>
                </button>
              )}
            </div>

            {isEditing ? (
              <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div>
                  <label style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                    Display Name
                  </label>
                  <input
                    type="text"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      fontSize: '14px',
                      color: '#FFFFFF'
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={editEmail}
                    onChange={e => setEditEmail(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      fontSize: '14px',
                      color: '#FFFFFF'
                    }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '4px' }}>
                    Mobile Number (10-digit)
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="9876543210"
                    value={editPhone}
                    onChange={e => setEditPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    style={{
                      width: '100%',
                      padding: '10px 14px',
                      borderRadius: '10px',
                      backgroundColor: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.12)',
                      fontSize: '14px',
                      color: '#FFFFFF'
                    }}
                  />
                </div>
                <div style={{ display: 'flex', gap: '10px' }}>
                  <button type="submit" className="btn btn-primary btn-sm">
                    <Check size={14} />
                    <span>Save Changes</span>
                  </button>
                  <button type="button" onClick={() => setIsEditing(false)} className="btn btn-ghost btn-sm">
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
                <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)', padding: '12px 16px', borderRadius: '12px' }}>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
                    Name
                  </span>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF', marginTop: '2px' }}>
                    {user.name}
                  </div>
                </div>
                <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)', padding: '12px 16px', borderRadius: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
                      Email
                    </span>
                    {isAuthenticated && (
                      <button
                        type="button"
                        onClick={() => openContactOtpWizard('email')}
                        style={{ background: 'none', border: 'none', color: '#F5C518', fontSize: '11px', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                      >
                        Change (2-Step OTP)
                      </button>
                    )}
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF', marginTop: '2px' }}>
                    {user.email}
                  </div>
                </div>
                <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)', padding: '12px 16px', borderRadius: '12px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
                      Mobile Number
                    </span>
                    {isAuthenticated && (
                      <button
                        type="button"
                        onClick={() => openContactOtpWizard('phone')}
                        style={{ background: 'none', border: 'none', color: '#F5C518', fontSize: '11px', fontWeight: 700, cursor: 'pointer', padding: 0 }}
                      >
                        Change (2-Step OTP)
                      </button>
                    )}
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: user.phone ? '#FFFFFF' : 'var(--text-secondary)', marginTop: '2px', fontFamily: user.phone ? 'monospace' : 'inherit' }}>
                    {user.phone ? `+91 ${user.phone}` : 'Not added (click Change OTP)'}
                  </div>
                </div>
                <div style={{ backgroundColor: 'rgba(255, 255, 255, 0.03)', padding: '12px 16px', borderRadius: '12px' }}>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>
                    Role & Status
                  </span>
                  <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--brand-gold)', marginTop: '2px' }}>
                    {user.role || 'MEMBER'} · ACTIVE
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Security & Password Change */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '20px',
              padding: '24px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
              <Lock size={18} color="var(--brand-gold)" />
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#FFFFFF' }}>Security & Password Change</h3>
            </div>

            {isAuthenticated ? (
              <form onSubmit={handlePasswordChange} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {passwordStatus.message && (
                  <div
                    style={{
                      padding: '12px 16px',
                      borderRadius: '10px',
                      fontSize: '13px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      backgroundColor:
                        passwordStatus.type === 'success'
                          ? 'rgba(34, 197, 94, 0.15)'
                          : passwordStatus.type === 'error'
                          ? 'rgba(239, 68, 68, 0.15)'
                          : 'rgba(245, 166, 35, 0.15)',
                      color:
                        passwordStatus.type === 'success'
                          ? '#4ADE80'
                          : passwordStatus.type === 'error'
                          ? '#F87171'
                          : 'var(--brand-gold)',
                      border:
                        passwordStatus.type === 'success'
                          ? '1px solid rgba(34, 197, 94, 0.3)'
                          : passwordStatus.type === 'error'
                          ? '1px solid rgba(239, 68, 68, 0.3)'
                          : '1px solid rgba(245, 166, 35, 0.3)'
                    }}
                  >
                    {passwordStatus.type === 'success' && <CheckCircle2 size={16} />}
                    {passwordStatus.type === 'error' && <AlertCircle size={16} />}
                    {passwordStatus.type === 'loading' && <RefreshCw size={16} className="animate-spin" />}
                    <span>{passwordStatus.message}</span>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
                  <div>
                    <label style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                      Current Password
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={currentPassword}
                      onChange={e => setCurrentPassword(e.target.value)}
                      placeholder="••••••••"
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        borderRadius: '10px',
                        backgroundColor: 'rgba(255, 255, 255, 0.05)',
                        border: '1px solid rgba(255, 255, 255, 0.12)',
                        fontSize: '14px',
                        color: '#FFFFFF'
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                      New Password (min 6 chars)
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={e => setNewPassword(e.target.value)}
                      placeholder="••••••••"
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        borderRadius: '10px',
                        backgroundColor: 'rgba(255, 255, 255, 0.05)',
                        border: '1px solid rgba(255, 255, 255, 0.12)',
                        fontSize: '14px',
                        color: '#FFFFFF'
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                      Confirm New Password
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={e => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      style={{
                        width: '100%',
                        padding: '10px 14px',
                        borderRadius: '10px',
                        backgroundColor: 'rgba(255, 255, 255, 0.05)',
                        border: '1px solid rgba(255, 255, 255, 0.12)',
                        fontSize: '14px',
                        color: '#FFFFFF'
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '4px' }}>
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-secondary)',
                      fontSize: '12px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      cursor: 'pointer'
                    }}
                  >
                    {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                    <span>{showPassword ? 'Hide Passwords' : 'Show Passwords'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={passwordStatus.type === 'loading'}
                    className="btn btn-primary btn-sm"
                    style={{ gap: '6px' }}
                  >
                    <Key size={14} />
                    <span>Update Password</span>
                  </button>
                </div>
              </form>
            ) : (
              <div
                style={{
                  padding: '16px',
                  backgroundColor: 'rgba(255, 255, 255, 0.03)',
                  borderRadius: '12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between'
                }}
              >
                <span style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                  Sign in to manage your account password and security credentials.
                </span>
                <button onClick={openAuthModal} className="btn btn-primary btn-sm">
                  Sign In
                </button>
              </div>
            )}
          </div>

          {/* 3. Streaming Quality & Autoplay */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '20px',
              padding: '24px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
              <Sliders size={18} color="var(--brand-gold)" />
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#FFFFFF' }}>Streaming & Playback</h3>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#FFFFFF' }}>Default Streaming Quality</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Preferred resolution for movies, studio releases, and series
                  </div>
                </div>
                <select
                  value={qualityPref}
                  onChange={e => {
                    setQualityPref(e.target.value);
                    localStorage.setItem('flopshow_quality', e.target.value);
                  }}
                  style={{
                    padding: '8px 14px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(255, 255, 255, 0.06)',
                    color: '#FFFFFF',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    fontSize: '13px'
                  }}
                >
                  <option value="Auto (Adaptive)">Auto (Adaptive)</option>
                  <option value="1080p Full HD">1080p Full HD</option>
                  <option value="4K Ultra HD">4K Ultra HD</option>
                  <option value="720p HD (Data Saver)">720p HD (Data Saver)</option>
                </select>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                  paddingTop: '14px'
                }}
              >
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#FFFFFF' }}>Autoplay Next Episode</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Automatically queue and start the next episode when watching a series
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !autoplayNext;
                    setAutoplayNext(next);
                    localStorage.setItem('flopshow_autoplay', String(next));
                  }}
                  style={{
                    width: '46px',
                    height: '26px',
                    borderRadius: '9999px',
                    backgroundColor: autoplayNext ? 'var(--brand-gold)' : 'rgba(255, 255, 255, 0.15)',
                    position: 'relative',
                    border: 'none',
                    cursor: 'pointer',
                    transition: 'background-color 0.2s'
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      top: '3px',
                      left: autoplayNext ? '23px' : '3px',
                      width: '20px',
                      height: '20px',
                      borderRadius: '50%',
                      backgroundColor: '#0E0E14',
                      transition: 'left 0.2s'
                    }}
                  />
                </button>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                  paddingTop: '14px'
                }}
              >
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#FFFFFF' }}>Video Previews on Browse</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Show motion previews when hovering over movie and series cards
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !previewHover;
                    setPreviewHover(next);
                    localStorage.setItem('flopshow_preview_hover', String(next));
                  }}
                  style={{
                    width: '46px',
                    height: '26px',
                    borderRadius: '9999px',
                    backgroundColor: previewHover ? 'var(--brand-gold)' : 'rgba(255, 255, 255, 0.15)',
                    position: 'relative',
                    border: 'none',
                    cursor: 'pointer',
                    transition: 'background-color 0.2s'
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      top: '3px',
                      left: previewHover ? '23px' : '3px',
                      width: '20px',
                      height: '20px',
                      borderRadius: '50%',
                      backgroundColor: '#0E0E14',
                      transition: 'left 0.2s'
                    }}
                  />
                </button>
              </div>
            </div>
          </div>

          {/* 4. Language & Subtitles */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '20px',
              padding: '24px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
              <Globe size={18} color="var(--brand-gold)" />
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#FFFFFF' }}>Language & Subtitles</h3>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
              <div>
                <label style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                  Preferred Audio Language
                </label>
                <select
                  value={langPref}
                  onChange={e => {
                    setLangPref(e.target.value);
                    localStorage.setItem('flopshow_lang_pref', e.target.value);
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 14px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(255, 255, 255, 0.06)',
                    color: '#FFFFFF',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    fontSize: '13px'
                  }}
                >
                  <option value="Hindi & English">Hindi & English (Dual Audio)</option>
                  <option value="Hindi">Hindi (Original & Dubbed)</option>
                  <option value="English">English (Original)</option>
                  <option value="Multi-Language">All Available Regional Tracks</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                  Default Subtitles
                </label>
                <select
                  value={subsPref}
                  onChange={e => {
                    setSubsPref(e.target.value);
                    localStorage.setItem('flopshow_subs_pref', e.target.value);
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 14px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(255, 255, 255, 0.06)',
                    color: '#FFFFFF',
                    border: '1px solid rgba(255, 255, 255, 0.15)',
                    fontSize: '13px'
                  }}
                >
                  <option value="English & Hindi (Auto)">English & Hindi (Auto)</option>
                  <option value="English">English Only</option>
                  <option value="Hindi">Hindi Only</option>
                  <option value="Off">Turn Off Subtitles</option>
                </select>
              </div>
            </div>
          </div>

          {/* 5. Appearance / Theme */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '20px',
              padding: '24px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
              <Moon size={18} color="var(--brand-gold)" />
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#FFFFFF' }}>Appearance & Theme</h3>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
              <div
                onClick={() => handleThemeChange('dark')}
                style={{
                  padding: '16px',
                  borderRadius: '14px',
                  backgroundColor: themePref === 'dark' ? 'rgba(245, 166, 35, 0.12)' : 'rgba(255, 255, 255, 0.03)',
                  border: themePref === 'dark' ? '1.5px solid var(--brand-gold)' : '1px solid rgba(255, 255, 255, 0.08)',
                  cursor: 'pointer',
                  transition: 'all 0.2s'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF' }}>Cinematic Dark</span>
                  {themePref === 'dark' && <Check size={16} color="var(--brand-gold)" />}
                </div>
                <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  Deep charcoal with signature golden highlights (Recommended).
                </p>
              </div>

              <div
                onClick={() => handleThemeChange('oled')}
                style={{
                  padding: '16px',
                  borderRadius: '14px',
                  backgroundColor: themePref === 'oled' ? 'rgba(245, 166, 35, 0.12)' : 'rgba(255, 255, 255, 0.03)',
                  border: themePref === 'oled' ? '1.5px solid var(--brand-gold)' : '1px solid rgba(255, 255, 255, 0.08)',
                  cursor: 'pointer',
                  transition: 'all 0.2s'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF' }}>OLED Pure Black</span>
                  {themePref === 'oled' && <Check size={16} color="var(--brand-gold)" />}
                </div>
                <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  True 100% black levels optimized for OLED and AMOLED displays.
                </p>
              </div>
            </div>
          </div>

          {/* 6. Notification Preferences */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '20px',
              padding: '24px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
              <Bell size={18} color="var(--brand-gold)" />
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#FFFFFF' }}>Notification Preferences</h3>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#FFFFFF' }}>Studio & Spider-Man Premieres</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Get alerted when new Marvel, Disney, Warner Bros., or Spider-Man films drop
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !notifyReleases;
                    setNotifyReleases(next);
                    localStorage.setItem('flopshow_notify_releases', String(next));
                  }}
                  style={{
                    width: '46px',
                    height: '26px',
                    borderRadius: '9999px',
                    backgroundColor: notifyReleases ? 'var(--brand-gold)' : 'rgba(255, 255, 255, 0.15)',
                    position: 'relative',
                    border: 'none',
                    cursor: 'pointer',
                    transition: 'background-color 0.2s'
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      top: '3px',
                      left: notifyReleases ? '23px' : '3px',
                      width: '20px',
                      height: '20px',
                      borderRadius: '50%',
                      backgroundColor: '#0E0E14',
                      transition: 'left 0.2s'
                    }}
                  />
                </button>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                  paddingTop: '14px'
                }}
              >
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#FFFFFF' }}>Wallet & UPI Alerts</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Receive instant confirmation when admin approves your balance recharge
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !notifyWallet;
                    setNotifyWallet(next);
                    localStorage.setItem('flopshow_notify_wallet', String(next));
                  }}
                  style={{
                    width: '46px',
                    height: '26px',
                    borderRadius: '9999px',
                    backgroundColor: notifyWallet ? 'var(--brand-gold)' : 'rgba(255, 255, 255, 0.15)',
                    position: 'relative',
                    border: 'none',
                    cursor: 'pointer',
                    transition: 'background-color 0.2s'
                  }}
                >
                  <span
                    style={{
                      position: 'absolute',
                      top: '3px',
                      left: notifyWallet ? '23px' : '3px',
                      width: '20px',
                      height: '20px',
                      borderRadius: '50%',
                      backgroundColor: '#0E0E14',
                      transition: 'left 0.2s'
                    }}
                  />
                </button>
              </div>
            </div>
          </div>

          {/* 7. Privacy, Data & Sign Out */}
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '20px',
              padding: '24px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
              <Shield size={18} color="var(--brand-gold)" />
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: '#FFFFFF' }}>Privacy & Account Control</h3>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#FFFFFF' }}>Clear Local Watch History</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Reset your locally cached 'Continue Watching' resume points
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  {clearDataSuccess && (
                    <span style={{ fontSize: '12px', color: '#4ADE80', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <CheckCircle2 size={14} /> Cleared!
                    </span>
                  )}
                  <button
                    onClick={handleClearWatchHistory}
                    className="btn btn-ghost btn-sm"
                    style={{ color: '#F87171', border: '1px solid rgba(248, 113, 113, 0.2)' }}
                  >
                    <Trash2 size={14} />
                    <span>Clear History</span>
                  </button>
                </div>
              </div>

              {/* Clear Search History Option */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                  paddingTop: '16px',
                  flexWrap: 'wrap'
                }}
              >
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#FFFFFF' }}>Clear Search History</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    Purge all saved search queries and terms from local cache
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  {clearSearchSuccess && (
                    <span style={{ fontSize: '12px', color: '#4ADE80', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <CheckCircle2 size={14} /> Purged!
                    </span>
                  )}
                  <button
                    onClick={handleClearSearchHistory}
                    className="btn btn-ghost btn-sm"
                    style={{ color: '#F87171', border: '1px solid rgba(248, 113, 113, 0.2)' }}
                  >
                    <Trash2 size={14} />
                    <span>Clear Search History</span>
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '16px',
                  borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                  paddingTop: '16px',
                  flexWrap: 'wrap'
                }}
              >
                <div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#FFFFFF' }}>Active Session</div>
                  <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                    {isAuthenticated ? `Logged in as ${user.email}` : 'Browsing as Guest'}
                  </div>
                </div>
                {isAuthenticated ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      onClick={logout}
                      className="btn btn-secondary btn-sm"
                      style={{ color: '#F87171', borderColor: 'rgba(244, 63, 94, 0.3)' }}
                    >
                      <LogOut size={14} />
                      <span>Sign Out</span>
                    </button>
                    <button
                      onClick={() => { void logoutAllDevices(); }}
                      className="btn btn-secondary btn-sm"
                      style={{ color: '#FCA5A5', borderColor: 'rgba(239, 68, 68, 0.35)' }}
                    >
                      <Shield size={14} />
                      <span>Log Out From All Devices</span>
                    </button>
                  </div>
                ) : (
                  <button onClick={openAuthModal} className="btn btn-primary btn-sm">
                    <User size={14} />
                    <span>Sign In</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}


      {/* 2-Step OTP Contact Update Wizard Modal */}
      {otpWizardOpen && (
        <div
          onClick={() => setOtpWizardOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9600,
            backgroundColor: 'rgba(5, 5, 10, 0.86)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '420px',
              borderRadius: '18px',
              backgroundColor: '#12121A',
              border: '1px solid rgba(245, 197, 24, 0.35)',
              padding: '22px',
              color: '#FFFFFF',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.9)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 800, color: '#F5C518', textTransform: 'uppercase' }}>
                  Step {otpStep} of 2 • 2-Step OTP Verification
                </div>
                <h3 style={{ fontSize: '17px', fontWeight: 900, margin: '4px 0 0', color: '#FFFFFF' }}>
                  Change {otpField === 'phone' ? 'Mobile Number' : 'Email Address'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOtpWizardOpen(false)}
                style={{
                  background: 'rgba(255,255,255,0.08)',
                  border: 'none',
                  color: '#D1D5DB',
                  borderRadius: '8px',
                  padding: '6px 10px',
                  cursor: 'pointer',
                  fontWeight: 700,
                }}
              >
                Close
              </button>
            </div>

            {otpError && (
              <div style={{ marginBottom: '12px', padding: '10px 12px', borderRadius: '10px', backgroundColor: 'rgba(239, 68, 68, 0.14)', border: '1px solid rgba(239, 68, 68, 0.35)', color: '#FCA5A5', fontSize: '12.5px' }}>
                {otpError}
              </div>
            )}

            {otpStep === 1 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: 0, lineHeight: 1.45 }}>
                  Step 1: Verify ownership by sending an OTP to your <strong style={{ color: '#FFFFFF' }}>current</strong> email or mobile number.
                </p>

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    onClick={() => setStep1Channel('email')}
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      borderRadius: '9px',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      backgroundColor: step1Channel === 'email' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255,255,255,0.05)',
                      border: step1Channel === 'email' ? '1px solid #F5C518' : '1px solid rgba(255,255,255,0.12)',
                      color: '#FFFFFF',
                    }}
                  >
                    Current Email
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep1Channel('sms')}
                    style={{
                      flex: 1,
                      padding: '8px 10px',
                      borderRadius: '9px',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      backgroundColor: step1Channel === 'sms' ? 'rgba(245, 197, 24, 0.2)' : 'rgba(255,255,255,0.05)',
                      border: step1Channel === 'sms' ? '1px solid #F5C518' : '1px solid rgba(255,255,255,0.12)',
                      color: '#FFFFFF',
                    }}
                  >
                    Current Mobile
                  </button>
                </div>

                <button
                  type="button"
                  disabled={otpLoading}
                  onClick={() => void handleSendStep1Otp()}
                  className="btn btn-secondary btn-sm"
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  {otpLoading ? 'Sending OTP...' : step1ChallengeId ? 'Resend Current Contact OTP' : 'Send OTP to Current Contact'}
                </button>

                {step1ChallengeId && (
                  <>
                    <div style={{ fontSize: '12px', color: '#34D399' }}>
                      OTP sent to <strong>{step1MaskedTarget}</strong>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={step1OtpInput}
                      onChange={(e) => setStep1OtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Enter 6-digit Step 1 OTP"
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        backgroundColor: 'rgba(255,255,255,0.06)',
                        border: '1px solid rgba(255,255,255,0.15)',
                        color: '#FFFFFF',
                        fontSize: '15px',
                        letterSpacing: '0.2em',
                        textAlign: 'center',
                      }}
                    />
                    <button
                      type="button"
                      disabled={otpLoading}
                      onClick={() => void handleVerifyStep1Otp()}
                      className="btn btn-primary btn-sm"
                      style={{ width: '100%', justifyContent: 'center' }}
                    >
                      Verify Current OTP &amp; Continue to Step 2
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <p style={{ fontSize: '12.5px', color: '#9CA3AF', margin: 0, lineHeight: 1.45 }}>
                  Step 2: Enter your <strong style={{ color: '#FFFFFF' }}>new {otpField === 'phone' ? '10-digit mobile number' : 'email address'}</strong> and verify its OTP to apply the update.
                </p>

                <input
                  type={otpField === 'phone' ? 'tel' : 'email'}
                  inputMode={otpField === 'phone' ? 'numeric' : 'email'}
                  maxLength={otpField === 'phone' ? 10 : 160}
                  value={step2NewValue}
                  onChange={(e) =>
                    setStep2NewValue(
                      otpField === 'phone'
                        ? e.target.value.replace(/\D/g, '').slice(0, 10)
                        : e.target.value
                    )
                  }
                  placeholder={otpField === 'phone' ? 'Enter new 10-digit mobile' : 'Enter new email address'}
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: '10px',
                    backgroundColor: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.15)',
                    color: '#FFFFFF',
                    fontSize: '14px',
                  }}
                />

                <button
                  type="button"
                  disabled={otpLoading}
                  onClick={() => void handleSendStep2Otp()}
                  className="btn btn-secondary btn-sm"
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  {otpLoading ? 'Sending OTP...' : step2ChallengeId ? 'Resend New Contact OTP' : 'Send OTP to New Contact'}
                </button>

                {step2ChallengeId && (
                  <>
                    <div style={{ fontSize: '12px', color: '#34D399' }}>
                      Step 2 OTP sent to <strong>{step2MaskedTarget}</strong>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={step2OtpInput}
                      onChange={(e) => setStep2OtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="Enter 6-digit Step 2 OTP"
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        backgroundColor: 'rgba(255,255,255,0.06)',
                        border: '1px solid rgba(255,255,255,0.15)',
                        color: '#FFFFFF',
                        fontSize: '15px',
                        letterSpacing: '0.2em',
                        textAlign: 'center',
                      }}
                    />
                    <button
                      type="button"
                      disabled={otpLoading}
                      onClick={() => void handleCompleteStep2Update()}
                      className="btn btn-primary btn-sm"
                      style={{ width: '100%', justifyContent: 'center' }}
                    >
                      Verify Step 2 OTP &amp; Save Change
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
};
