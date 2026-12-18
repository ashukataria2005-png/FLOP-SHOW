import React, { useState, useRef } from 'react';
import { useApp } from '../../context/AppContext';
import { api } from '../../services/api';
import { Eye, EyeOff, Loader2, UserCheck, ShieldCheck, Film, Star, Zap } from 'lucide-react';
import { Logo } from '../common/Logo';

type SignupStep = 'details' | 'otp';

const GOLD = '#F5A623';
const GOLD_DIM = 'rgba(245,166,35,0.18)';
const SURFACE = 'rgba(255,255,255,0.04)';
const BORDER = 'rgba(255,255,255,0.10)';
const RED_ERR = 'rgba(244,63,94,0.15)';

const inputBase: React.CSSProperties = {
  width: '100%',
  padding: '13px 16px',
  borderRadius: '12px',
  backgroundColor: SURFACE,
  border: `1px solid ${BORDER}`,
  color: '#FFFFFF',
  fontSize: '14px',
  fontFamily: 'inherit',
  outline: 'none',
  boxSizing: 'border-box',
};

const labelBase: React.CSSProperties = {
  fontSize: '12px',
  fontWeight: 600,
  color: 'rgba(255,255,255,0.55)',
  display: 'block',
  marginBottom: '7px',
  letterSpacing: '0.03em',
  textTransform: 'uppercase',
};

interface AuthModalProps {
  isFullPage?: boolean;
  onSuccess?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isFullPage = false, onSuccess }) => {
  const { activeModal, closeAuthModal, login, signup, appBrandingIconUrl } = useApp();

  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [showPassword, setShowPassword] = useState(false);
  const [signupPhone, setSignupPhone] = useState('');
  const [showSignupPw, setShowSignupPw] = useState(false);
  const [signupStep, setSignupStep] = useState<SignupStep>('details');
  const [otpValue, setOtpValue] = useState('');
  const [forgotStep, setForgotStep] = useState<'lookup' | 'verify'>('lookup');
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotChallengeType, setForgotChallengeType] = useState<'confirm_phone' | 'confirm_email' | 'confirm_name'>('confirm_phone');
  const [forgotHint, setForgotHint] = useState('');
  const [forgotVerifyValue, setForgotVerifyValue] = useState('');
  const [forgotNewPw, setForgotNewPw] = useState('');
  const [forgotConfirmPw, setForgotConfirmPw] = useState('');
  const [forgotSuccessMsg, setForgotSuccessMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingUserId, setPendingUserId] = useState('');
  const [pendingName, setPendingName] = useState('');
  const [pendingEmail, setPendingEmail] = useState('');
  const [pendingBalance, setPendingBalance] = useState(0);
  const [pendingPhone, setPendingPhone] = useState<string | null>(null);
  const [pendingInstallReward, setPendingInstallReward] = useState<{
    granted?: boolean;
    message?: string;
    expiresAt?: string | null;
  } | null>(null);

  const signupNameRef = useRef<HTMLInputElement | null>(null);
  const signupEmailRef = useRef<HTMLInputElement | null>(null);
  const signupPhoneRef = useRef<HTMLInputElement | null>(null);
  const signupPasswordRef = useRef<HTMLInputElement | null>(null);
  const isSubmittingRef = useRef(false);

  // Only render when acting as a modal and that modal is active
  if (!isFullPage && activeModal !== 'auth') return null;

  const resetForm = () => {
    const emailEl = document.getElementById('signin-email') as HTMLInputElement | null;
    const pwEl = document.getElementById('signin-password') as HTMLInputElement | null;
    if (emailEl) emailEl.value = '';
    if (pwEl) pwEl.value = '';
    if (signupNameRef.current) signupNameRef.current.value = '';
    if (signupEmailRef.current) signupEmailRef.current.value = '';
    if (signupPasswordRef.current) signupPasswordRef.current.value = '';
    setSignupPhone('');
    setOtpValue('');
    setSignupStep('details');
    setForgotStep('lookup');
    setForgotIdentifier('');
    setForgotHint('');
    setForgotVerifyValue('');
    setForgotNewPw('');
    setForgotConfirmPw('');
    setForgotSuccessMsg(null);
    setPendingUserId('');
    setPendingName('');
    setPendingEmail('');
    setPendingBalance(0);
    setPendingPhone(null);
    setError(null);
  };

  const handleModeSwitch = (m: 'signin' | 'signup' | 'forgot') => {
    if (isSubmittingRef.current) return;
    setMode(m);
    resetForm();
  };

  const handleClose = () => {
    resetForm();
    closeAuthModal();
  };

  const afterAuth = () => {
    if (isFullPage) onSuccess?.();
    else handleClose();
  };

  // ── Sign In (100% uncontrolled inputs read directly from DOM on submit) ───
  const handleSignIn = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    const form = e.currentTarget;
    setError(null);

    const emailEl = document.getElementById('signin-email') as HTMLInputElement | null;
    const pwEl = document.getElementById('signin-password') as HTMLInputElement | null;
    const formData = new FormData(form);

    const rawIdentifier = (
      emailEl?.value ||
      formData.get('email') ||
      ''
    ).toString().trim();

    const rawPassword = (
      pwEl?.value ||
      formData.get('password') ||
      ''
    ).toString();

    if (!rawIdentifier) {
      setError('Please enter your email or 10-digit mobile number.');
      return;
    }
    if (!rawPassword || rawPassword.length < 4) {
      setError('Password must be at least 4 characters.');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const data = await api.auth.login(rawIdentifier, rawPassword);
      if (typeof window !== 'undefined' && 'PasswordCredential' in window && (navigator as any).credentials?.store) {
        try {
          void (navigator as any).credentials.store(new (window as any).PasswordCredential(form));
        } catch {
          // Ignore credential API errors cleanly
        }
      }
      login(data.user.id, data.user.name, data.user.email, data.user.role, data.wallet?.balanceRupees ?? 0, {
        phone: data.user.phone || null,
        is_super_admin: data.user.is_super_admin,
        permissions: data.user.permissions,
        status: data.user.status,
        last_login_at: data.user.last_login_at,
        appInstallReward: data.appInstallReward,
      });
      afterAuth();
    } catch (err: any) {
      setError(err?.message || 'Sign in failed. Please check your credentials.');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  // ── Signup Step 1 ──────────────────────────────────────────────────────────
  const handleSignupDetails = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    const form = e.currentTarget;
    const formData = new FormData(form);
    setError(null);

    const resolvedName = (signupNameRef.current?.value || formData.get('name') || '').toString().trim();
    const resolvedEmail = (signupEmailRef.current?.value || formData.get('email') || '').toString().trim().toLowerCase();
    const rawPhoneDigits = (signupPhoneRef.current?.value || formData.get('phone') || signupPhone || '').toString().replace(/\D/g, '');
    const normalizedPhone =
      rawPhoneDigits.length === 12 && rawPhoneDigits.startsWith('91')
        ? rawPhoneDigits.slice(2)
        : rawPhoneDigits.length === 11 && rawPhoneDigits.startsWith('0')
          ? rawPhoneDigits.slice(1)
          : rawPhoneDigits;
    const resolvedPw = (signupPasswordRef.current?.value || formData.get('password') || '').toString();

    if (!resolvedName) {
      setError('Please enter your full name.');
      return;
    }
    if (!resolvedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(resolvedEmail)) {
      setError('Please enter a valid Email / Gmail address.');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(normalizedPhone) || /^(\d)\1{9}$/.test(normalizedPhone)) {
      setError('Please enter a valid 10-digit mobile number (starting with 6-9).');
      return;
    }
    if (!resolvedPw.trim() || resolvedPw.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const data = await api.auth.register(resolvedName, resolvedEmail, resolvedPw.trim(), normalizedPhone);
      if (typeof window !== 'undefined' && 'PasswordCredential' in window && (navigator as any).credentials?.store) {
        try {
          void (navigator as any).credentials.store(new (window as any).PasswordCredential(form));
        } catch {
          // Ignore
        }
      }
      setPendingUserId(data.user.id);
      setPendingName(data.user.name);
      setPendingEmail(data.user.email);
      setPendingBalance(data.wallet?.balanceRupees ?? 0);
      setPendingPhone(data.user.phone || normalizedPhone);
      setPendingInstallReward(data.appInstallReward || null);
      setSignupStep('otp');
    } catch (err: any) {
      setError(err?.message || 'Account creation failed. Please try again.');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  // ── Signup Step 2 (OTP — optional) ────────────────────────────────────────
  const handleOtpVerify = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    signup(
      pendingUserId,
      pendingName,
      pendingEmail,
      pendingBalance,
      pendingPhone,
      pendingInstallReward || undefined
    );
    afterAuth();
  };

  // ── Forgot Password Step 1: Lookup by Email or Mobile ──────────────────────
  const handleForgotLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    const cleanId = forgotIdentifier.trim();
    if (!cleanId) {
      setError('Please enter your registered Email or 10-digit Mobile Number.');
      return;
    }
    setError(null);
    setForgotSuccessMsg(null);
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await api.auth.forgotPassword(cleanId);
      setForgotChallengeType(res.challengeType);
      setForgotHint(res.maskedHint);
      setForgotStep('verify');
    } catch (err: any) {
      setError(err?.message || 'Account not found.');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  // ── Forgot Password Step 2: Verify Contact & Reset Password ────────────────
  const handleForgotReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    setError(null);
    if (!forgotVerifyValue.trim()) {
      setError('Please enter the verification detail shown above.');
      return;
    }
    if (!forgotNewPw || forgotNewPw.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (forgotNewPw !== forgotConfirmPw) {
      setError('New passwords do not match.');
      return;
    }
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      const res = await api.auth.resetPassword({
        identifier: forgotIdentifier.trim(),
        verificationContact: forgotVerifyValue.trim(),
        newPassword: forgotNewPw,
      });
      setMode('signin');
      resetForm();
      setForgotSuccessMsg(res.message || 'Password updated! Sign in with your new password.');
    } catch (err: any) {
      setError(err?.message || 'Failed to reset password.');
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const PasswordToggle = ({ show, onToggle }: { show: boolean; onToggle: () => void }) => (
    <button
      type="button"
      onClick={onToggle}
      aria-label={show ? 'Hide password' : 'Show password'}
      style={{
        position: 'absolute',
        right: '14px',
        top: '12px',
        background: 'none',
        border: 'none',
        cursor: 'pointer',
        color: 'rgba(255,255,255,0.4)',
        display: 'flex',
        padding: '4px',
      }}
    >
      {show ? <EyeOff size={17} /> : <Eye size={17} />}
    </button>
  );

  const card = (
    <div
      style={{
        width: '100%',
        maxWidth: '420px',
        backgroundColor: '#0E0E14',
        borderRadius: '24px',
        border: '1px solid rgba(245,166,35,0.22)',
        boxShadow: '0 24px 70px rgba(0,0,0,0.75)',
        overflow: 'hidden',
      }}
    >
      {/* ── Gradient accent bar ── */}
      <div
        style={{
          height: '3px',
          background: `linear-gradient(90deg, transparent, ${GOLD}, transparent)`,
        }}
      />

      {/* ── Header (Centered Large Logo, zero CSS transforms) ── */}
      <div
        className="flex flex-col items-center justify-center text-center"
        style={{
          padding: '28px 32px 6px',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
        }}
      >
        <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
          <Logo size="lg" iconUrlOverride={appBrandingIconUrl} />
        </div>
        {!isFullPage && (
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close"
            style={{
              position: 'absolute',
              top: '16px',
              right: '18px',
              color: 'rgba(255,255,255,0.5)',
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: '50%',
              width: '30px',
              height: '30px',
              fontSize: '18px',
              lineHeight: 1,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            ×
          </button>
        )}
      </div>

      {/* ── Tab toggle ── */}
      {!(mode === 'signup' && signupStep === 'otp') && mode !== 'forgot' && (
        <div
          style={{
            display: 'flex',
            margin: '20px 32px 0',
            background: 'rgba(255,255,255,0.04)',
            borderRadius: '12px',
            padding: '4px',
            gap: '4px',
          }}
        >
          {(['signin', 'signup'] as const).map(m => (
            <button
              key={m}
              type="button"
              onClick={() => handleModeSwitch(m)}
              style={{
                flex: 1,
                padding: '10px 0',
                borderRadius: '9px',
                fontSize: '13px',
                fontWeight: 700,
                border: 'none',
                cursor: 'pointer',
                backgroundColor: mode === m ? GOLD : 'transparent',
                color: mode === m ? '#0E0E12' : 'rgba(255,255,255,0.5)',
              }}
            >
              {m === 'signin' ? 'Sign In' : 'Create Account'}
            </button>
          ))}
        </div>
      )}

      {/* ── Form body (Render strictly ONLY the active tab form) ── */}
      <div style={{ padding: '24px 32px 32px' }}>
        {forgotSuccessMsg && (
          <div
            style={{
              padding: '11px 14px',
              borderRadius: '10px',
              backgroundColor: 'rgba(16, 185, 129, 0.14)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              color: '#6EE7B7',
              fontSize: '13px',
              marginBottom: '18px',
              lineHeight: 1.5,
            }}
          >
            {forgotSuccessMsg}
          </div>
        )}
        {error && (
          <div
            style={{
              padding: '11px 14px',
              borderRadius: '10px',
              backgroundColor: RED_ERR,
              border: '1px solid rgba(244,63,94,0.3)',
              color: '#FCA5A5',
              fontSize: '13px',
              marginBottom: '18px',
              lineHeight: 1.5,
            }}
          >
            {error}
          </div>
        )}

        {/* ── SIGN IN (Strictly Uncontrolled Native Autofill Inputs) ── */}
        {mode === 'signin' && (
          <form
            id="flopshow-signin-form"
            method="post"
            action="/auth/login"
            autoComplete="on"
            noValidate
            onSubmit={handleSignIn}
          >
            <div style={{ marginBottom: '16px' }}>
              <label htmlFor="signin-email" style={labelBase}>
                Email or Mobile Number
              </label>
              <input
                id="signin-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="username"
                defaultValue=""
                placeholder="email@gmail.com or 9876543210"
                className="flopshow-auth-input"
                style={inputBase}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                required
              />
            </div>

            <div style={{ marginBottom: '14px' }}>
              <label htmlFor="signin-password" style={labelBase}>
                Password
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  id="signin-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  defaultValue=""
                  placeholder="••••••••"
                  className="flopshow-auth-input"
                  style={{ ...inputBase, paddingRight: '46px' }}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                  required
                />
                <PasswordToggle show={showPassword} onToggle={() => setShowPassword(p => !p)} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '18px' }}>
              <button
                type="button"
                onClick={() => handleModeSwitch('forgot')}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: GOLD,
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Forgot Password?
              </button>
            </div>

            <button
              type="submit"
              name="login"
              disabled={isSubmitting}
              style={{
                width: '100%',
                padding: '14px',
                borderRadius: '12px',
                background: isSubmitting ? 'rgba(245,166,35,0.5)' : `linear-gradient(135deg, ${GOLD} 0%, #E8940A 100%)`,
                color: '#0E0E12',
                fontSize: '15px',
                fontWeight: 800,
                border: 'none',
                cursor: isSubmitting ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '9px',
                letterSpacing: '0.01em',
              }}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={17} style={{ animation: 'spin 0.9s linear infinite' }} />
                  <span>Signing in…</span>
                </>
              ) : (
                <>
                  <UserCheck size={17} />
                  <span>Sign In to FLOPSHOW</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* ── SIGNUP STEP 1 ── */}
        {mode === 'signup' && signupStep === 'details' && (
          <form
            id="flopshow-signup-form"
            method="post"
            action="/auth/register"
            autoComplete="on"
            noValidate
            onSubmit={handleSignupDetails}
          >
            <div style={{ marginBottom: '14px' }}>
              <label htmlFor="signup-name" style={labelBase}>
                Full Name
              </label>
              <input
                ref={signupNameRef}
                id="signup-name"
                name="name"
                type="text"
                defaultValue=""
                placeholder="e.g. Maya Roy"
                className="flopshow-auth-input"
                autoComplete="name"
                required
                style={inputBase}
              />
            </div>

            <div style={{ marginBottom: '14px' }}>
              <label htmlFor="signup-email" style={labelBase}>
                Email / Gmail Address
              </label>
              <input
                ref={signupEmailRef}
                id="signup-email"
                name="email"
                type="email"
                inputMode="email"
                defaultValue=""
                placeholder="name@gmail.com"
                className="flopshow-auth-input"
                autoComplete="email"
                required
                style={inputBase}
              />
            </div>

            <div style={{ marginBottom: '14px' }}>
              <label htmlFor="signup-phone" style={labelBase}>
                Mobile Number (10-digit)
              </label>
              <input
                ref={signupPhoneRef}
                id="signup-phone"
                name="phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                placeholder="9876543210"
                value={signupPhone}
                onChange={e => setSignupPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                className="flopshow-auth-input"
                autoComplete="tel"
                required
                style={inputBase}
              />
            </div>

            <div style={{ marginBottom: '22px' }}>
              <label htmlFor="signup-password" style={labelBase}>
                Password
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  ref={signupPasswordRef}
                  id="signup-password"
                  name="password"
                  type={showSignupPw ? 'text' : 'password'}
                  defaultValue=""
                  placeholder="At least 6 characters"
                  className="flopshow-auth-input"
                  autoComplete="new-password"
                  required
                  style={{ ...inputBase, paddingRight: '46px' }}
                />
                <PasswordToggle show={showSignupPw} onToggle={() => setShowSignupPw(p => !p)} />
              </div>
            </div>

            <button
              type="submit"
              name="register"
              disabled={isSubmitting}
              style={{
                width: '100%',
                padding: '14px',
                borderRadius: '12px',
                background: isSubmitting ? 'rgba(245,166,35,0.5)' : `linear-gradient(135deg, ${GOLD} 0%, #E8940A 100%)`,
                color: '#0E0E12',
                fontSize: '15px',
                fontWeight: 800,
                border: 'none',
                cursor: isSubmitting ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '9px',
                letterSpacing: '0.01em',
              }}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={17} style={{ animation: 'spin 0.9s linear infinite' }} />
                  <span>Creating Account…</span>
                </>
              ) : (
                <>
                  <UserCheck size={17} />
                  <span>Continue to Verification</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* ── SIGNUP STEP 2 OTP ── */}
        {mode === 'signup' && signupStep === 'otp' && (
          <form onSubmit={e => handleOtpVerify(e)}>
            <div style={{ textAlign: 'center', marginBottom: '22px' }}>
              <div
                style={{
                  width: '56px',
                  height: '56px',
                  borderRadius: '16px',
                  backgroundColor: GOLD_DIM,
                  border: '1px solid rgba(245,166,35,0.3)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  margin: '0 auto 14px',
                  color: GOLD,
                }}
              >
                <ShieldCheck size={26} />
              </div>
              <p style={{ fontSize: '16px', fontWeight: 800, color: '#FFF', margin: '0 0 6px' }}>Verify Your Account</p>
              <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.45)', lineHeight: 1.6, margin: 0 }}>
                Enter the 6-digit OTP or skip — verification is optional during account setup.
              </p>
            </div>

            <div style={{ marginBottom: '20px' }}>
              <label htmlFor="otp-input" style={labelBase}>
                OTP Code (Optional)
              </label>
              <input
                id="otp-input"
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="••••••"
                value={otpValue}
                onChange={e => setOtpValue(e.target.value.replace(/\D/g, ''))}
                className="flopshow-auth-input"
                style={{
                  ...inputBase,
                  fontSize: '24px',
                  textAlign: 'center',
                  letterSpacing: '10px',
                  fontFamily: 'monospace',
                }}
              />
            </div>

            <button
              type="submit"
              style={{
                width: '100%',
                padding: '14px',
                borderRadius: '12px',
                background: `linear-gradient(135deg, ${GOLD} 0%, #E8940A 100%)`,
                color: '#0E0E12',
                fontSize: '15px',
                fontWeight: 800,
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '9px',
                marginBottom: '10px',
              }}
            >
              <ShieldCheck size={17} />
              <span>Verify &amp; Complete Signup</span>
            </button>

            <button
              type="button"
              onClick={() => handleOtpVerify()}
              style={{
                width: '100%',
                padding: '10px',
                borderRadius: '10px',
                backgroundColor: 'transparent',
                border: '1px solid rgba(255,255,255,0.1)',
                color: 'rgba(255,255,255,0.45)',
                fontSize: '13px',
                cursor: 'pointer',
              }}
            >
              Skip verification for now →
            </button>
          </form>
        )}

        {/* ── FORGOT PASSWORD (Email OR Mobile) ── */}
        {mode === 'forgot' && (
          <div>
            <h3 style={{ fontSize: '17px', fontWeight: 800, color: '#FFFFFF', margin: '0 0 6px' }}>
              Reset Password
            </h3>
            <p style={{ fontSize: '12.5px', color: 'rgba(255,255,255,0.55)', margin: '0 0 18px', lineHeight: 1.5 }}>
              {forgotStep === 'lookup'
                ? 'Enter your registered Gmail / Email or 10-digit Mobile Number.'
                : `Verify ${forgotChallengeType === 'confirm_phone' ? `Mobile (${forgotHint})` : forgotChallengeType === 'confirm_email' ? `Email (${forgotHint})` : `Name (${forgotHint})`} and choose a new password.`}
            </p>

            {forgotStep === 'lookup' ? (
              <form onSubmit={handleForgotLookup} noValidate>
                <div style={{ marginBottom: '18px' }}>
                  <label htmlFor="forgot-identifier" style={labelBase}>
                    Email or Mobile Number
                  </label>
                  <input
                    id="forgot-identifier"
                    type="text"
                    value={forgotIdentifier}
                    onChange={e => setForgotIdentifier(e.target.value)}
                    placeholder="name@gmail.com or 9876543210"
                    className="flopshow-auth-input"
                    style={inputBase}
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  style={{
                    width: '100%',
                    padding: '13px',
                    borderRadius: '12px',
                    background: `linear-gradient(135deg, ${GOLD} 0%, #E8940A 100%)`,
                    color: '#0E0E12',
                    fontSize: '14.5px',
                    fontWeight: 800,
                    border: 'none',
                    cursor: isSubmitting ? 'not-allowed' : 'pointer',
                    marginBottom: '10px',
                  }}
                >
                  {isSubmitting ? 'Finding Account…' : 'Continue'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleForgotReset} noValidate>
                <div style={{ marginBottom: '14px' }}>
                  <label htmlFor="forgot-verify" style={labelBase}>
                    {forgotChallengeType === 'confirm_phone'
                      ? `Registered Mobile (${forgotHint})`
                      : forgotChallengeType === 'confirm_email'
                        ? `Registered Email (${forgotHint})`
                        : `Registered Full Name (${forgotHint})`}
                  </label>
                  <input
                    id="forgot-verify"
                    type={forgotChallengeType === 'confirm_phone' ? 'tel' : 'text'}
                    value={forgotVerifyValue}
                    onChange={e => setForgotVerifyValue(e.target.value)}
                    placeholder={
                      forgotChallengeType === 'confirm_phone'
                        ? 'Enter full 10-digit mobile number'
                        : forgotChallengeType === 'confirm_email'
                          ? 'Enter your full registered email'
                          : 'Enter your registered full name'
                    }
                    className="flopshow-auth-input"
                    style={inputBase}
                    required
                  />
                </div>
                <div style={{ marginBottom: '14px' }}>
                  <label htmlFor="forgot-new-pw" style={labelBase}>
                    New Password
                  </label>
                  <input
                    id="forgot-new-pw"
                    type="password"
                    value={forgotNewPw}
                    onChange={e => setForgotNewPw(e.target.value)}
                    placeholder="At least 6 characters"
                    className="flopshow-auth-input"
                    style={inputBase}
                    required
                  />
                </div>
                <div style={{ marginBottom: '18px' }}>
                  <label htmlFor="forgot-confirm-pw" style={labelBase}>
                    Confirm New Password
                  </label>
                  <input
                    id="forgot-confirm-pw"
                    type="password"
                    value={forgotConfirmPw}
                    onChange={e => setForgotConfirmPw(e.target.value)}
                    placeholder="Re-enter new password"
                    className="flopshow-auth-input"
                    style={inputBase}
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  style={{
                    width: '100%',
                    padding: '13px',
                    borderRadius: '12px',
                    background: `linear-gradient(135deg, ${GOLD} 0%, #E8940A 100%)`,
                    color: '#0E0E12',
                    fontSize: '14.5px',
                    fontWeight: 800,
                    border: 'none',
                    cursor: isSubmitting ? 'not-allowed' : 'pointer',
                    marginBottom: '10px',
                  }}
                >
                  {isSubmitting ? 'Resetting Password…' : 'Set New Password'}
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={() => handleModeSwitch('signin')}
              style={{
                width: '100%',
                padding: '10px',
                borderRadius: '10px',
                backgroundColor: 'transparent',
                border: '1px solid rgba(255,255,255,0.1)',
                color: 'rgba(255,255,255,0.6)',
                fontSize: '13px',
                cursor: 'pointer',
              }}
            >
              ← Back to Sign In
            </button>
          </div>
        )}

        {/* ── Feature badges (only on initial forms) ── */}
        {!(mode === 'signup' && signupStep === 'otp') && mode !== 'forgot' && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'center',
              gap: '20px',
              marginTop: '22px',
              paddingTop: '18px',
              borderTop: '1px solid rgba(255,255,255,0.07)',
            }}
          >
            {[
              { icon: <Film size={13} />, label: 'Exclusive Films' },
              { icon: <Star size={13} />, label: 'Premium Series' },
              { icon: <Zap size={13} />, label: 'Bonus Content' },
            ].map(({ icon, label }) => (
              <div
                key={label}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  color: 'rgba(255,255,255,0.35)',
                  fontSize: '11px',
                  fontWeight: 600,
                }}
              >
                {icon}
                <span>{label}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const authStyles = (
    <style>{`
      @keyframes spin { to { transform: rotate(360deg); } }
      .flopshow-auth-input:focus {
        outline: none !important;
        border-color: ${GOLD} !important;
        box-shadow: 0 0 0 3px ${GOLD_DIM} !important;
      }
      .flopshow-auth-input:-webkit-autofill,
      .flopshow-auth-input:-webkit-autofill:hover,
      .flopshow-auth-input:-webkit-autofill:focus {
        -webkit-text-fill-color: #FFFFFF !important;
        caret-color: #FFFFFF !important;
        transition: background-color 5000s ease-in-out 0s;
      }
    `}</style>
  );

  if (isFullPage) {
    return (
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px 20px',
          backgroundColor: '#09090B',
          overflow: 'auto',
        }}
      >
        {authStyles}
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%' }}>
          {card}
        </div>
      </div>
    );
  }

  return (
    <>
      {authStyles}
      <div className="modal-backdrop-solid" onClick={handleClose}>
        <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: '420px', display: 'flex', justifyContent: 'center' }}>
          {card}
        </div>
      </div>
    </>
  );
};
