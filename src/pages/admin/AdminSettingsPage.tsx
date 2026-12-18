import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import { useApp } from '../../context/AppContext';
import { AppThemeSelector } from '../../components/admin/AppThemeSelector';
import {
  Sliders,
  Save,
  Loader2,
  Shield,
  HelpCircle,
  Share2,
  Send,
  Instagram,
  Facebook,
  Youtube,
  Twitter,
  Linkedin
} from 'lucide-react';
import { getSavedSocials, normalizeSocialLinks, saveSocials, SocialLinks } from '../../utils/socials';

interface AdminSettingsPageProps {
  section?: 'general' | 'socials';
  onNavigateTab?: (tab: string, param?: string) => void;
}

export const AdminSettingsPage: React.FC<AdminSettingsPageProps> = ({ section = 'general' }) => {
  const { theme, setTheme, plansEnabled, setPlansEnabled, refreshMonetizationConfig, showToast } = useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Settings State
  const [platformName, setPlatformName] = useState('FLOPSHOW');
  const [platformTagline, setPlatformTagline] = useState('Stream the Unstreamable');
  const [currencySymbol, setCurrencySymbol] = useState('₹');
  const [supportEmail, setSupportEmail] = useState('support@flopshow.tv');
  const [supportPhone, setSupportPhone] = useState('+91 98120 00000');
  const [businessAddress, setBusinessAddress] = useState('Rohtak, Haryana, India');
  const [defaultResolution, setDefaultResolution] = useState('1080p');
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [allowGuestBrowsing, setAllowGuestBrowsing] = useState(true);

  // Social Links State
  const [socials, setSocials] = useState<SocialLinks>(() => getSavedSocials());

  const fetchSettings = async () => {
    try {
      setLoading(true);
      const res = await api.admin.getSettings();
      if (res.settings) {
        if (res.settings.platform_name) setPlatformName(res.settings.platform_name);
        if (res.settings.platform_tagline) setPlatformTagline(res.settings.platform_tagline);
        if (res.settings.currency_symbol) setCurrencySymbol(res.settings.currency_symbol);
        if (res.settings.support_email) setSupportEmail(res.settings.support_email);
        if (res.settings.support_phone) setSupportPhone(res.settings.support_phone);
        if (res.settings.business_address) setBusinessAddress(res.settings.business_address);
        if (res.settings.social_links_json) {
          try {
            const parsedSocials = JSON.parse(res.settings.social_links_json);
            const normalized = normalizeSocialLinks(parsedSocials);
            setSocials(normalized);
            saveSocials(normalized);
          } catch {}
        }
        if (res.settings.default_resolution) setDefaultResolution(res.settings.default_resolution);
        if (res.settings.maintenance_mode !== undefined) setMaintenanceMode(res.settings.maintenance_mode === 'true');
        if (res.settings.allow_guest_browsing !== undefined) setAllowGuestBrowsing(res.settings.allow_guest_browsing === 'true');
        if (res.settings.plans_enabled !== undefined) setPlansEnabled(res.settings.plans_enabled !== 'false');
        if (res.settings.app_theme && (res.settings.app_theme === 'netflix-red' || res.settings.app_theme === 'flopshow-gold')) {
          setTheme(res.settings.app_theme as 'netflix-red' | 'flopshow-gold');
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to load application settings.';
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchSettings();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      if (section === 'socials') {
        const cleanedSocials = saveSocials(socials);
        setSocials(cleanedSocials);
        await api.admin.updateSettings({
          support_email: supportEmail.trim(),
          support_phone: supportPhone.trim(),
          business_address: businessAddress.trim(),
          social_links_json: JSON.stringify(cleanedSocials),
        });
        showToast('Socials & Community settings saved successfully!', 'success');
      } else {
        await api.admin.updateSettings({
          platform_name: platformName.trim(),
          platform_tagline: platformTagline.trim(),
          currency_symbol: currencySymbol.trim(),
          default_resolution: defaultResolution,
          maintenance_mode: String(maintenanceMode),
          allow_guest_browsing: String(allowGuestBrowsing),
          plans_enabled: String(plansEnabled),
          app_theme: theme,
        });
        void refreshMonetizationConfig();
        showToast('General Settings saved successfully!', 'success');
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save settings.';
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh', gap: '12px', color: '#9CA3AF' }}>
        <Loader2 className="animate-spin" size={28} style={{ color: 'var(--brand-gold, #F5C518)' }} />
        <span>Loading system configurations...</span>
      </div>
    );
  }

  return (
    <div style={{ padding: '32px 24px', maxWidth: '1000px', margin: '0 auto' }}>
      {/* Standalone Header */}
      <div style={{ marginBottom: '24px' }}>
        <h1 style={{ fontSize: '28px', fontWeight: 800, color: '#FFFFFF', letterSpacing: '-0.02em', marginBottom: '6px' }}>
          {section === 'socials' ? 'Socials & Community' : 'General Settings'}
        </h1>
        <p style={{ fontSize: '14px', color: '#9CA3AF' }}>
          {section === 'socials'
            ? 'Manage official Support Contact Email and social community channel links across the platform.'
            : 'Configure global platform branding, app theme, currency, media player access controls, and streaming source engine.'}
        </p>
      </div>

      <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
        {section === 'general' && (
          <>
            {/* App Theme Section */}
            <AppThemeSelector />

        {/* Section 1: Platform Branding */}
        <div
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '24px'
          }}
        >
          <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#FFFFFF', marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Sliders size={20} style={{ color: 'var(--brand-gold, #F5C518)' }} />
            <span>Brand & Identity</span>
          </h2>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                Platform Name
              </label>
              <input
                type="text"
                value={platformName}
                onChange={e => setPlatformName(e.target.value)}
                required
                style={{
                  width: '100%',
                  marginTop: '6px',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                Platform Tagline
              </label>
              <input
                type="text"
                value={platformTagline}
                onChange={e => setPlatformTagline(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '6px',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
              />
            </div>
          </div>
        </div>

        {/* Section 2: Financial Currency */}
        <div
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '24px'
          }}
        >
          <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#FFFFFF', marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <HelpCircle size={20} style={{ color: 'var(--brand-gold, #F5C518)' }} />
            <span>Currency Settings</span>
          </h2>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                Currency Symbol
              </label>
              <input
                type="text"
                value={currencySymbol}
                onChange={e => setCurrencySymbol(e.target.value)}
                required
                style={{
                  width: '100%',
                  marginTop: '6px',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
              />
            </div>
          </div>
        </div>

        {/* Section 3: Media & Video Player */}
        <div
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '24px'
          }}
        >
          <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#FFFFFF', marginBottom: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Shield size={20} style={{ color: 'var(--brand-gold, #F5C518)' }} />
            <span>Media Player & Access Controls</span>
          </h2>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px', marginBottom: '20px' }}>
            <div>
              <label style={{ fontSize: '12px', fontWeight: 700, color: '#9CA3AF', textTransform: 'uppercase' }}>
                Default Playback Resolution
              </label>
              <select
                value={defaultResolution}
                onChange={e => setDefaultResolution(e.target.value)}
                style={{
                  width: '100%',
                  marginTop: '6px',
                  padding: '12px 14px',
                  borderRadius: '8px',
                  backgroundColor: '#1E1E2A',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '14px',
                  boxSizing: 'border-box'
                }}
              >
                <option value="1080p">1080p Full HD (Recommended)</option>
                <option value="720p">720p HD</option>
                <option value="480p">480p Standard</option>
                <option value="auto">Adaptive Bitrate (HLS Auto)</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* Plans & Monetization System Master Toggle */}
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 16px',
                borderRadius: '10px',
                backgroundColor: plansEnabled ? 'rgba(16, 185, 129, 0.08)' : 'rgba(245, 197, 24, 0.08)',
                border: plansEnabled ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(245, 197, 24, 0.3)',
                cursor: 'pointer'
              }}
            >
              <div>
                <span style={{ fontSize: '14px', fontWeight: 700, color: plansEnabled ? '#34D399' : '#F5C518', display: 'block' }}>
                  Plans &amp; Monetization System ({plansEnabled ? 'ON — Paid Plans Active' : 'OFF — 100% Free Watching'})
                </span>
                <span style={{ fontSize: '12px', color: '#9CA3AF' }}>
                  When OFF, all movies and series are 100% free for everyone and all Plans, Pricing, Upgrade &amp; Subscribe UI is hidden.
                </span>
              </div>
              <input
                type="checkbox"
                checked={plansEnabled}
                onChange={e => setPlansEnabled(e.target.checked)}
                style={{ width: '18px', height: '18px', accentColor: '#10B981', cursor: 'pointer' }}
              />
            </label>

            {/* Maintenance Mode Toggle */}
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 16px',
                borderRadius: '10px',
                backgroundColor: maintenanceMode ? 'rgba(239, 68, 68, 0.1)' : 'rgba(255, 255, 255, 0.02)',
                border: maintenanceMode ? '1px solid rgba(239, 68, 68, 0.3)' : '1px solid rgba(255, 255, 255, 0.06)',
                cursor: 'pointer'
              }}
            >
              <div>
                <span style={{ fontSize: '14px', fontWeight: 700, color: maintenanceMode ? '#F87171' : '#FFFFFF', display: 'block' }}>
                  Maintenance Mode
                </span>
                <span style={{ fontSize: '12px', color: '#9CA3AF' }}>
                  When enabled, shows a maintenance notice to non-admin visitors.
                </span>
              </div>
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={e => setMaintenanceMode(e.target.checked)}
                style={{ width: '18px', height: '18px', accentColor: '#EF4444', cursor: 'pointer' }}
              />
            </label>

            {/* Guest Browsing Toggle */}
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 16px',
                borderRadius: '10px',
                backgroundColor: 'rgba(255, 255, 255, 0.02)',
                border: '1px solid rgba(255, 255, 255, 0.06)',
                cursor: 'pointer'
              }}
            >
              <div>
                <span style={{ fontSize: '14px', fontWeight: 700, color: '#FFFFFF', display: 'block' }}>
                  Allow Guest Browsing
                </span>
                <span style={{ fontSize: '12px', color: '#9CA3AF' }}>
                  Allow unauthenticated visitors to browse catalog and preview trailers before sign in.
                </span>
              </div>
              <input
                type="checkbox"
                checked={allowGuestBrowsing}
                onChange={e => setAllowGuestBrowsing(e.target.checked)}
                style={{ width: '18px', height: '18px', accentColor: 'var(--brand-gold, #F5C518)', cursor: 'pointer' }}
              />
            </label>
          </div>
        </div>
          </>
        )}

        {section === 'socials' && (
          /* Socials & Community Standalone View */
        <div
          id="social-links-section"
          style={{
            backgroundColor: 'var(--bg-surface, #12121A)',
            borderRadius: '16px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            padding: '24px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px', flexWrap: 'wrap', gap: '12px' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 700, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Share2 size={20} style={{ color: 'var(--brand-gold, #F5C518)' }} />
              <span>Socials &amp; Community</span>
            </h2>
          </div>

          <p style={{ fontSize: '13px', color: '#9CA3AF', marginBottom: '20px' }}>
            Manage social community links and official Support Contact Email shown across the platform.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
            {/* Support Contact Email */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(245, 197, 24, 0.06)', border: '1px solid rgba(245, 197, 24, 0.25)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#F5C518', textTransform: 'uppercase' }}>
                <HelpCircle size={15} />
                <span>Support Contact Email</span>
              </label>
              <input
                type="email"
                value={supportEmail}
                onChange={e => setSupportEmail(e.target.value)}
                required
                placeholder="support@flopshow.tv"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* Support Phone */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(245, 197, 24, 0.06)', border: '1px solid rgba(245, 197, 24, 0.25)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#F5C518', textTransform: 'uppercase' }}>
                <HelpCircle size={15} />
                <span>Support Contact Phone</span>
              </label>
              <input
                type="text"
                value={supportPhone}
                onChange={e => setSupportPhone(e.target.value)}
                placeholder="+91 98120 00000"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* Business Operating Address */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(245, 197, 24, 0.06)', border: '1px solid rgba(245, 197, 24, 0.25)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#F5C518', textTransform: 'uppercase' }}>
                <HelpCircle size={15} />
                <span>Operating Address (Contact Page)</span>
              </label>
              <input
                type="text"
                value={businessAddress}
                onChange={e => setBusinessAddress(e.target.value)}
                placeholder="Rohtak, Haryana, India"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>
            {/* Telegram Channel */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(34, 158, 217, 0.07)', border: '1px solid rgba(34, 158, 217, 0.25)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#38BDF8', textTransform: 'uppercase' }}>
                <Send size={15} />
                <span>Telegram Channel URL (Homepage Card)</span>
              </label>
              <input
                type="url"
                value={socials.telegram}
                onChange={e => setSocials(prev => ({ ...prev, telegram: e.target.value }))}
                placeholder="https://t.me/yourchannel"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(0, 0, 0, 0.4)',
                  border: '1px solid rgba(34, 158, 217, 0.4)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
              <span style={{ fontSize: '11px', color: '#7DD3FC', marginTop: '6px', display: 'block' }}>
                Powers the interactive "Join Our Official Telegram" promo banner on Discover.
              </span>
            </div>

            {/* Instagram */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#E1306C', textTransform: 'uppercase' }}>
                <Instagram size={15} />
                <span>Instagram Profile URL</span>
              </label>
              <input
                type="url"
                value={socials.instagram}
                onChange={e => setSocials(prev => ({ ...prev, instagram: e.target.value }))}
                placeholder="https://instagram.com/flopshow"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* YouTube */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#EF4444', textTransform: 'uppercase' }}>
                <Youtube size={15} />
                <span>YouTube Channel URL</span>
              </label>
              <input
                type="url"
                value={socials.youtube}
                onChange={e => setSocials(prev => ({ ...prev, youtube: e.target.value }))}
                placeholder="https://youtube.com/@flopshow"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* X / Twitter */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>
                <Twitter size={15} />
                <span>X / Twitter URL</span>
              </label>
              <input
                type="url"
                value={socials.twitter}
                onChange={e => setSocials(prev => ({ ...prev, twitter: e.target.value }))}
                placeholder="https://x.com/flopshow"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* Facebook */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#3B82F6', textTransform: 'uppercase' }}>
                <Facebook size={15} />
                <span>Facebook Page URL</span>
              </label>
              <input
                type="url"
                value={socials.facebook}
                onChange={e => setSocials(prev => ({ ...prev, facebook: e.target.value }))}
                placeholder="https://facebook.com/flopshow"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>

            {/* LinkedIn */}
            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.08)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', fontWeight: 800, color: '#0A66C2', textTransform: 'uppercase' }}>
                <Linkedin size={15} />
                <span>LinkedIn Page URL</span>
              </label>
              <input
                type="url"
                value={socials.linkedin}
                onChange={e => setSocials(prev => ({ ...prev, linkedin: e.target.value }))}
                placeholder="https://linkedin.com/company/flopshow"
                style={{
                  width: '100%',
                  marginTop: '8px',
                  padding: '10px 14px',
                  borderRadius: '8px',
                  backgroundColor: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#FFFFFF',
                  fontSize: '13.5px',
                  boxSizing: 'border-box'
                }}
              />
            </div>
          </div>
          </div>
        )}

        {/* Save Button */}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="submit"
            disabled={saving}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '14px 28px',
              borderRadius: '10px',
              backgroundColor: 'var(--brand-gold, #F5C518)',
              color: '#0E0E12',
              fontWeight: 800,
              fontSize: '15px',
              border: 'none',
              cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(245, 197, 24, 0.25)'
            }}
          >
            {saving ? (
              <>
                <Loader2 className="animate-spin" size={18} />
                <span>Saving Settings...</span>
              </>
            ) : (
              <>
                <Save size={18} />
                <span>{section === 'socials' ? 'Save Socials & Community' : 'Save General Settings'}</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
