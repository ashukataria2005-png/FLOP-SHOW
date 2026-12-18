import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Mail,
  Save,
  Send,
  ShieldCheck,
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
  adminLabelStyle,
  adminPrimaryBtnStyle,
  adminSecondaryBtnStyle,
} from './adminUiStyles';

interface OtpAdminFormState {
  smsEnabled: boolean;
  smsProvider: '2factor' | 'msg91' | 'custom_http';
  smsApiKey: string;
  smsApiKeyMasked: string;
  hasSmsApiKey: boolean;
  smsSenderId: string;
  smsTemplateId: string;
  smsCustomUrlTemplate: string;
  emailEnabled: boolean;
  emailProvider: 'resend' | 'brevo' | 'sendgrid' | 'custom_http';
  emailApiKey: string;
  emailApiKeyMasked: string;
  hasEmailApiKey: boolean;
  emailFromAddress: string;
  emailFromName: string;
  emailCustomWebhookUrl: string;
  otpExpiryMinutes: number;
}

const DEFAULT_FORM: OtpAdminFormState = {
  smsEnabled: false,
  smsProvider: '2factor',
  smsApiKey: '',
  smsApiKeyMasked: '',
  hasSmsApiKey: false,
  smsSenderId: 'FLOPSH',
  smsTemplateId: '',
  smsCustomUrlTemplate: '',
  emailEnabled: false,
  emailProvider: 'resend',
  emailApiKey: '',
  emailApiKeyMasked: '',
  hasEmailApiKey: false,
  emailFromAddress: 'no-reply@mystakeindia.com',
  emailFromName: 'FLOPSHOW Security',
  emailCustomWebhookUrl: '',
  otpExpiryMinutes: 10,
};

export const AdminOtpSettingsPage: React.FC = () => {
  const { showToast } = useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<OtpAdminFormState>(DEFAULT_FORM);

  const [testChannel, setTestChannel] = useState<'sms' | 'email'>('email');
  const [testTarget, setTestTarget] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  const loadConfig = async () => {
    setLoading(true);
    try {
      const res = await api.admin.getOtpSettings();
      if (res?.config) {
        setForm({
          ...DEFAULT_FORM,
          ...res.config,
          smsApiKey: '',
          emailApiKey: '',
        });
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to load OTP provider settings.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.admin.updateOtpSettings({
        smsEnabled: form.smsEnabled,
        smsProvider: form.smsProvider,
        smsApiKey: form.smsApiKey.trim() || undefined,
        smsSenderId: form.smsSenderId.trim(),
        smsTemplateId: form.smsTemplateId.trim(),
        smsCustomUrlTemplate: form.smsCustomUrlTemplate.trim(),
        emailEnabled: form.emailEnabled,
        emailProvider: form.emailProvider,
        emailApiKey: form.emailApiKey.trim() || undefined,
        emailFromAddress: form.emailFromAddress.trim(),
        emailFromName: form.emailFromName.trim(),
        emailCustomWebhookUrl: form.emailCustomWebhookUrl.trim(),
        otpExpiryMinutes: Number(form.otpExpiryMinutes) || 10,
      });
      if (res?.config) {
        setForm({
          ...DEFAULT_FORM,
          ...res.config,
          smsApiKey: '',
          emailApiKey: '',
        });
      }
      showToast(res?.message || 'OTP provider settings saved securely!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save OTP settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestOtp = async () => {
    if (!testTarget.trim()) {
      showToast('Enter a target phone number or email address for the test OTP.', 'error');
      return;
    }
    setSendingTest(true);
    try {
      const res = await api.admin.sendTestOtp(testChannel, testTarget.trim());
      showToast(res.message || 'Test OTP sent!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to send test OTP.', 'error');
    } finally {
      setSendingTest(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '96px 0', color: '#9CA3AF', gap: '10px' }}>
        <Loader2 size={20} className="spin" color="#F5C518" />
        <span>Loading OTP / SMS &amp; Email Settings...</span>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} style={{ maxWidth: '1120px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '22px' }}>
      <div style={{ ...adminHeaderWrapStyle, paddingBottom: '18px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div>
          <div style={{ marginBottom: '6px' }}>
            <span style={adminBadgeStyle('amber')}>2-STEP PROFILE VERIFICATION GATEWAYS</span>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <KeyRound size={24} color="#F5C518" />
            <span>OTP / SMS &amp; Email Provider Keys</span>
          </h1>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Configure bulk SMS and Email OTP credentials stored securely in Postgres (never exposed on public endpoints).
          </p>
        </div>

        <button type="submit" disabled={saving} style={adminPrimaryBtnStyle(saving)}>
          {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
          <span>{saving ? 'Saving...' : 'Save OTP Settings'}</span>
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '18px' }}>
        {/* SMS OTP Provider Card */}
        <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={adminHeaderWrapStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Smartphone size={18} color="#34D399" />
              <span style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF' }}>SMS OTP Gateway</span>
            </div>
            <button
              type="button"
              onClick={() => setForm((p) => ({ ...p, smsEnabled: !p.smsEnabled }))}
              style={{
                padding: '6px 14px',
                borderRadius: '9px',
                fontSize: '12px',
                fontWeight: 900,
                cursor: 'pointer',
                backgroundColor: form.smsEnabled ? '#10B981' : 'rgba(255, 255, 255, 0.06)',
                border: `1px solid ${form.smsEnabled ? '#34D399' : 'rgba(255, 255, 255, 0.15)'}`,
                color: form.smsEnabled ? '#042F2E' : '#9CA3AF',
              }}
            >
              {form.smsEnabled ? 'ENABLED' : 'DISABLED'}
            </button>
          </div>

          <div>
            <label style={adminLabelStyle}>SMS Provider</label>
            <select
              value={form.smsProvider}
              onChange={(e) => setForm((p) => ({ ...p, smsProvider: e.target.value as any }))}
              style={adminInputStyle}
            >
              <option value="2factor">2Factor.in (OTP SMS)</option>
              <option value="msg91">MSG91 OTP v5</option>
              <option value="custom_http">Custom HTTP GET Endpoint</option>
            </select>
          </div>

          <div>
            <label style={adminLabelStyle}>
              SMS API Key {form.hasSmsApiKey ? `(Saved: ${form.smsApiKeyMasked})` : ''}
            </label>
            <input
              type="password"
              value={form.smsApiKey}
              onChange={(e) => setForm((p) => ({ ...p, smsApiKey: e.target.value }))}
              placeholder={form.hasSmsApiKey ? 'Leave blank to keep existing key' : 'Enter SMS Gateway API Key'}
              style={adminInputStyle}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label style={adminLabelStyle}>Sender ID</label>
              <input
                type="text"
                value={form.smsSenderId}
                onChange={(e) => setForm((p) => ({ ...p, smsSenderId: e.target.value }))}
                placeholder="FLOPSH"
                style={adminInputStyle}
              />
            </div>
            <div>
              <label style={adminLabelStyle}>Template ID (Optional)</label>
              <input
                type="text"
                value={form.smsTemplateId}
                onChange={(e) => setForm((p) => ({ ...p, smsTemplateId: e.target.value }))}
                placeholder="OTP1 or DLT Template ID"
                style={adminInputStyle}
              />
            </div>
          </div>

          {form.smsProvider === 'custom_http' && (
            <div>
              <label style={adminLabelStyle}>Custom SMS URL Template</label>
              <input
                type="url"
                value={form.smsCustomUrlTemplate}
                onChange={(e) => setForm((p) => ({ ...p, smsCustomUrlTemplate: e.target.value }))}
                placeholder="https://api.example.com/send?to={phone}&otp={otp}&key={apikey}"
                style={adminInputStyle}
              />
            </div>
          )}
        </div>

        {/* Email OTP Provider Card */}
        <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={adminHeaderWrapStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Mail size={18} color="#38BDF8" />
              <span style={{ fontSize: '16px', fontWeight: 800, color: '#FFFFFF' }}>Email OTP Gateway</span>
            </div>
            <button
              type="button"
              onClick={() => setForm((p) => ({ ...p, emailEnabled: !p.emailEnabled }))}
              style={{
                padding: '6px 14px',
                borderRadius: '9px',
                fontSize: '12px',
                fontWeight: 900,
                cursor: 'pointer',
                backgroundColor: form.emailEnabled ? '#10B981' : 'rgba(255, 255, 255, 0.06)',
                border: `1px solid ${form.emailEnabled ? '#34D399' : 'rgba(255, 255, 255, 0.15)'}`,
                color: form.emailEnabled ? '#042F2E' : '#9CA3AF',
              }}
            >
              {form.emailEnabled ? 'ENABLED' : 'DISABLED'}
            </button>
          </div>

          <div>
            <label style={adminLabelStyle}>Email Provider</label>
            <select
              value={form.emailProvider}
              onChange={(e) => setForm((p) => ({ ...p, emailProvider: e.target.value as any }))}
              style={adminInputStyle}
            >
              <option value="resend">Resend API</option>
              <option value="brevo">Brevo (Sendinblue) API</option>
              <option value="sendgrid">SendGrid Mail API</option>
              <option value="custom_http">Custom Email Relay Webhook</option>
            </select>
          </div>

          <div>
            <label style={adminLabelStyle}>
              Email API Key {form.hasEmailApiKey ? `(Saved: ${form.emailApiKeyMasked})` : ''}
            </label>
            <input
              type="password"
              value={form.emailApiKey}
              onChange={(e) => setForm((p) => ({ ...p, emailApiKey: e.target.value }))}
              placeholder={form.hasEmailApiKey ? 'Leave blank to keep existing key' : 'Enter Email API Key (e.g. re_...)'}
              style={adminInputStyle}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label style={adminLabelStyle}>From Email Address</label>
              <input
                type="email"
                value={form.emailFromAddress}
                onChange={(e) => setForm((p) => ({ ...p, emailFromAddress: e.target.value }))}
                placeholder="no-reply@mystakeindia.com"
                style={adminInputStyle}
              />
            </div>
            <div>
              <label style={adminLabelStyle}>From Display Name</label>
              <input
                type="text"
                value={form.emailFromName}
                onChange={(e) => setForm((p) => ({ ...p, emailFromName: e.target.value }))}
                placeholder="FLOPSHOW Security"
                style={adminInputStyle}
              />
            </div>
          </div>

          {form.emailProvider === 'custom_http' && (
            <div>
              <label style={adminLabelStyle}>Custom Email Webhook URL</label>
              <input
                type="url"
                value={form.emailCustomWebhookUrl}
                onChange={(e) => setForm((p) => ({ ...p, emailCustomWebhookUrl: e.target.value }))}
                placeholder="https://relay.example.com/send-email"
                style={adminInputStyle}
              />
            </div>
          )}
        </div>
      </div>

      {/* Expiry + Test Send */}
      <div style={{ ...adminCardStyle, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px', alignItems: 'end' }}>
        <div>
          <label style={adminLabelStyle}>OTP Code Validity (Minutes)</label>
          <input
            type="number"
            min={2}
            max={30}
            value={form.otpExpiryMinutes}
            onChange={(e) => setForm((p) => ({ ...p, otpExpiryMinutes: Number(e.target.value) || 10 }))}
            style={adminInputStyle}
          />
          <div style={{ fontSize: '11.5px', color: '#9CA3AF', marginTop: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <ShieldCheck size={13} color="#34D399" />
            <span>OTPs are SHA-256 hashed with per-challenge salts &amp; locked to max 5 verification attempts.</span>
          </div>
        </div>

        <div style={{ ...adminInnerCardStyle(true), display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ fontSize: '13px', fontWeight: 800, color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <CheckCircle2 size={14} color="#F5C518" />
            <span>Test Live OTP Delivery</span>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <select
              value={testChannel}
              onChange={(e) => setTestChannel(e.target.value === 'sms' ? 'sms' : 'email')}
              style={{ ...adminInputStyle, width: '110px' }}
            >
              <option value="email">Email</option>
              <option value="sms">SMS</option>
            </select>
            <input
              type="text"
              value={testTarget}
              onChange={(e) => setTestTarget(e.target.value)}
              placeholder={testChannel === 'sms' ? '10-digit mobile number' : 'test@gmail.com'}
              style={{ ...adminInputStyle, flex: 1, minWidth: '170px' }}
            />
            <button
              type="button"
              disabled={sendingTest}
              onClick={handleTestOtp}
              style={adminSecondaryBtnStyle(sendingTest)}
            >
              {sendingTest ? <Loader2 size={14} className="spin" /> : <Send size={14} />}
              <span>{sendingTest ? 'Sending...' : 'Send Test'}</span>
            </button>
          </div>
        </div>
      </div>
    </form>
  );
};
