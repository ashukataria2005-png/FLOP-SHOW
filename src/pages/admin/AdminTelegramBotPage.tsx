import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import {
  Send,
  CheckCircle2,
  XCircle,
  Loader2,
  Eye,
  EyeOff,
  Trash2,
  RefreshCw,
  Bell,
  Link2,
  AlertTriangle
} from 'lucide-react';

interface AdminTelegramBotPageProps {
  onNavigateTab: (tab: string, param?: string) => void;
}

export const AdminTelegramBotPage: React.FC<AdminTelegramBotPageProps> = () => {
  const { showToast } = useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [showDisconnectConfirm, setShowDisconnectConfirm] = useState(false);

  const [connected, setConnected] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const [source, setSource] = useState<'database' | 'env' | 'disabled' | 'none'>('none');
  const [maskedToken, setMaskedToken] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookInfo, setWebhookInfo] = useState<any>(null);

  const [botToken, setBotToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [chatId, setChatId] = useState('');

  const applyStatus = (data: any) => {
    setConnected(Boolean(data?.connected));
    setDisabled(Boolean(data?.disabled));
    setSource(data?.source || 'none');
    setMaskedToken(data?.maskedToken || '');
    setWebhookUrl(data?.webhookUrl || '');
    setWebhookInfo(data?.telegramWebhookInfo || null);
    if (typeof data?.chatId === 'string') {
      setChatId(data.chatId);
    }
  };

  const fetchConfig = async () => {
    try {
      setLoading(true);
      const res = await api.admin.telegram.getConfig();
      applyStatus(res);
    } catch (err: any) {
      showToast(err?.message || 'Failed to load Telegram bot configuration.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConfig();
  }, []);

  const handleSaveAndConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatId.trim()) {
      showToast('Admin Chat ID is required.', 'error');
      return;
    }
    if (!botToken.trim() && !maskedToken) {
      showToast('Bot Token is required to connect a new bot.', 'error');
      return;
    }

    try {
      setSaving(true);
      const res = await api.admin.telegram.saveConfig({
        botToken: botToken.trim() || undefined,
        chatId: chatId.trim(),
      });
      applyStatus(res);
      setBotToken('');
      showToast(res.message || 'Telegram Bot connected & webhook bound!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to connect Telegram Bot.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async () => {
    try {
      setTesting(true);
      const res = await api.admin.telegram.sendTest();
      if (res.ok) {
        showToast(res.message || 'Test alert sent to Telegram!', 'success');
      } else {
        showToast(res.error || 'Failed to send test alert.', 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to send test alert.', 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleDisconnect = async () => {
    try {
      setDisconnecting(true);
      const res = await api.admin.telegram.disconnect();
      applyStatus(res);
      setBotToken('');
      setChatId('');
      setShowDisconnectConfirm(false);
      showToast(res.message || 'Telegram Bot disconnected.', 'info');
    } catch (err: any) {
      showToast(err?.message || 'Failed to disconnect Telegram Bot.', 'error');
    } finally {
      setDisconnecting(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '50vh', gap: '10px', color: '#9CA3AF' }}>
        <Loader2 size={24} className="animate-spin" style={{ color: 'var(--brand-gold, #F5C518)' }} />
        <span>Loading Telegram Bot Manager...</span>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '820px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
        <div>
          <h1 style={{ fontSize: '22px', fontWeight: 800, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Send size={22} style={{ color: '#38BDF8' }} />
            <span>Telegram Bot Manager</span>
          </h1>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Manage payment, subscription &amp; watch-pass instant alerts and 1-click Approve/Reject webhooks directly from the database.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchConfig}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            padding: '8px 14px',
            borderRadius: '8px',
            backgroundColor: 'rgba(255,255,255,0.06)',
            border: '1px solid rgba(255,255,255,0.12)',
            color: '#E5E7EB',
            fontSize: '12px',
            fontWeight: 700,
            cursor: 'pointer'
          }}
        >
          <RefreshCw size={14} />
          <span>Refresh Status</span>
        </button>
      </div>

      {/* Live Status Card */}
      <div
        style={{
          backgroundColor: 'var(--bg-surface, #12121A)',
          borderRadius: '14px',
          border: connected ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(239, 68, 68, 0.3)',
          padding: '16px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {connected ? (
              <CheckCircle2 size={18} color="#10B981" />
            ) : (
              <XCircle size={18} color="#F87171" />
            )}
            <span style={{ fontSize: '15px', fontWeight: 800, color: connected ? '#34D399' : '#F87171' }}>
              {connected ? 'Connected & Webhook Active' : disabled ? 'Disconnected (Disabled by Admin)' : 'Disconnected / Needs Setup'}
            </span>
          </div>
          <span
            style={{
              fontSize: '11px',
              fontWeight: 700,
              padding: '3px 9px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(255,255,255,0.08)',
              color: '#D1D5DB',
              textTransform: 'uppercase'
            }}
          >
            Source: {source}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', fontSize: '12.5px', color: '#D1D5DB' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Link2 size={14} color="#38BDF8" />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <strong>Webhook:</strong> {webhookUrl || 'Not registered'}
            </span>
          </div>
          <div>
            <strong>Pending Updates:</strong> {webhookInfo?.pending_update_count ?? 0}
          </div>
        </div>

        {webhookInfo?.last_error_message && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: '#FBBF24', backgroundColor: 'rgba(245, 158, 11, 0.1)', padding: '8px 10px', borderRadius: '8px' }}>
            <AlertTriangle size={14} />
            <span>Last Telegram Webhook Error: {webhookInfo.last_error_message}</span>
          </div>
        )}
      </div>

      {/* Credentials Form */}
      <form
        onSubmit={handleSaveAndConnect}
        style={{
          backgroundColor: 'var(--bg-surface, #12121A)',
          borderRadius: '14px',
          border: '1px solid rgba(255,255,255,0.08)',
          padding: '18px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px'
        }}
      >
        <div>
          <label style={{ fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase', display: 'block', marginBottom: '6px' }}>
            Telegram Bot Token {maskedToken ? `(Current: ${maskedToken})` : ''}
          </label>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <input
              type={showToken ? 'text' : 'password'}
              value={botToken}
              onChange={e => setBotToken(e.target.value)}
              placeholder={maskedToken ? 'Leave blank to keep current token, or paste new Bot Token' : '123456789:ABCdef...'}
              style={{
                width: '100%',
                padding: '10px 40px 10px 12px',
                borderRadius: '8px',
                backgroundColor: 'rgba(255,255,255,0.05)',
                border: '1px solid rgba(255,255,255,0.12)',
                color: '#FFFFFF',
                fontSize: '13.5px',
                boxSizing: 'border-box'
              }}
            />
            <button
              type="button"
              onClick={() => setShowToken(prev => !prev)}
              style={{
                position: 'absolute',
                right: '10px',
                background: 'none',
                border: 'none',
                color: '#9CA3AF',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center'
              }}
              aria-label={showToken ? 'Hide Bot Token' : 'Show Bot Token'}
            >
              {showToken ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>

        <div>
          <label style={{ fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase', display: 'block', marginBottom: '6px' }}>
            Admin Chat ID
          </label>
          <input
            type="text"
            value={chatId}
            onChange={e => setChatId(e.target.value)}
            placeholder="e.g. 8275947901"
            required
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: '8px',
              backgroundColor: 'rgba(255,255,255,0.05)',
              border: '1px solid rgba(255,255,255,0.12)',
              color: '#FFFFFF',
              fontSize: '13.5px',
              boxSizing: 'border-box'
            }}
          />
          <span style={{ fontSize: '11.5px', color: '#9CA3AF', display: 'block', marginTop: '5px' }}>
            Tip: Send <code style={{ color: '#38BDF8' }}>/start</code> to your bot in Telegram and it will reply with your exact Chat ID.
          </span>
        </div>

        {/* One-Click Action Buttons */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', paddingTop: '4px' }}>
          <button
            type="submit"
            disabled={saving}
            className="btn btn-primary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '10px 18px', fontWeight: 700 }}
          >
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} />}
            <span>{saving ? 'Connecting...' : 'Save & Connect Webhook'}</span>
          </button>

          <button
            type="button"
            onClick={handleSendTest}
            disabled={testing || (!connected && !maskedToken)}
            className="btn btn-secondary"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', padding: '10px 16px', fontWeight: 700 }}
          >
            {testing ? <Loader2 size={16} className="animate-spin" /> : <Bell size={15} />}
            <span>{testing ? 'Sending...' : 'Send Test Alert'}</span>
          </button>

          {!showDisconnectConfirm ? (
            <button
              type="button"
              onClick={() => setShowDisconnectConfirm(true)}
              disabled={disconnecting || disabled}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                padding: '10px 16px',
                borderRadius: '10px',
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#F87171',
                fontSize: '13px',
                fontWeight: 700,
                cursor: disabled ? 'not-allowed' : 'pointer',
                opacity: disabled ? 0.5 : 1
              }}
            >
              <Trash2 size={15} />
              <span>Remove / Disconnect Bot</span>
            </button>
          ) : (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', backgroundColor: 'rgba(239,68,68,0.12)', padding: '6px 10px', borderRadius: '10px', border: '1px solid rgba(239,68,68,0.35)' }}>
              <span style={{ fontSize: '12px', color: '#FCA5A5', fontWeight: 600 }}>Confirm disconnect?</span>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={disconnecting}
                style={{ padding: '5px 10px', borderRadius: '6px', backgroundColor: '#EF4444', color: '#FFF', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
              >
                {disconnecting ? 'Removing...' : 'Yes, Remove'}
              </button>
              <button
                type="button"
                onClick={() => setShowDisconnectConfirm(false)}
                style={{ padding: '5px 8px', borderRadius: '6px', backgroundColor: 'rgba(255,255,255,0.1)', color: '#FFF', border: 'none', fontSize: '12px', cursor: 'pointer' }}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </form>
    </div>
  );
};
