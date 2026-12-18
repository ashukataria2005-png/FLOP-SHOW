import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Info,
  Loader2,
  RotateCcw,
  Save,
  Smartphone,
  Upload,
} from 'lucide-react';
import { api, API_BASE_URL } from '../../services/api';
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

async function normalizeImageFileToPngOrWebp(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) {
    return file;
  }
  if (file.size <= 350 * 1024 && ['image/png', 'image/webp'].includes(file.type)) {
    return file;
  }
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onerror = () => resolve(file);
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(file);
      img.onload = () => {
        try {
          const maxDim = 512;
          const canvas = document.createElement('canvas');
          const size = Math.min(maxDim, Math.max(img.width, img.height, 192));
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(file);
            return;
          }
          ctx.clearRect(0, 0, size, size);
          // Center-crop square cover fit so launcher icons never look stretched
          const minSide = Math.min(img.width, img.height);
          const sx = Math.max(0, (img.width - minSide) / 2);
          const sy = Math.max(0, (img.height - minSide) / 2);
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          canvas.toBlob(
            (blob) => {
              if (!blob) {
                resolve(file);
                return;
              }
              const nextName = file.name.replace(/\.[^.]+$/, '') + '.png';
              resolve(new File([blob], nextName, { type: 'image/png' }));
            },
            'image/png',
            0.92
          );
        } catch {
          resolve(file);
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const AdminAppIconPage: React.FC = () => {
  const { appBrandingIconUrl, setAppBrandingIconUrl, showToast } = useApp();
  const [iconUrl, setIconUrl] = useState<string>(appBrandingIconUrl || '');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    api.admin
      .getAppIcon()
      .then((res) => {
        if (active && typeof res?.iconUrl === 'string') {
          setIconUrl(res.iconUrl);
          setAppBrandingIconUrl(res.iconUrl);
        }
      })
      .catch((err: any) => {
        showToast(err?.message || 'Failed to load App Icon settings.', 'error');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const syncGlobalIcon = (nextUrl: string) => {
    setIconUrl(nextUrl);
    setPreviewError(false);
    setAppBrandingIconUrl(nextUrl);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type.toLowerCase())) {
      showToast('Please select a PNG, JPG, or WebP icon image.', 'error');
      return;
    }

    setUploading(true);
    try {
      const processed = await normalizeImageFileToPngOrWebp(file);
      const res = await api.admin.uploadAppIcon(processed);
      const savedUrl = res?.iconUrl || res?.url || '';
      syncGlobalIcon(savedUrl);
      showToast(res?.message || 'App Icon uploaded & published live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to upload app icon.', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveUrl = async () => {
    setSaving(true);
    try {
      const res = await api.admin.updateAppIcon(iconUrl.trim());
      syncGlobalIcon(res?.iconUrl ?? iconUrl.trim());
      showToast(res?.message || 'App Icon saved live!', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to save App Icon.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    setSaving(true);
    try {
      const res = await api.admin.updateAppIcon('');
      syncGlobalIcon(res?.iconUrl ?? '');
      showToast('App Icon reset to default FLOPSHOW logo.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to reset App Icon.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '96px 0', color: '#9CA3AF', gap: '10px' }}>
        <Loader2 size={20} className="spin" color="#F5C518" />
        <span>Loading App Icon &amp; Branding...</span>
      </div>
    );
  }

  const hasCustomIcon = Boolean(iconUrl && iconUrl.trim() && !previewError);
  const liveIconEndpoint = `${API_BASE_URL.replace(/\/+$/, '')}/app/icon`;

  return (
    <div style={{ maxWidth: '1080px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {/* Header */}
      <div style={{ ...adminHeaderWrapStyle, paddingBottom: '18px', borderBottom: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <div>
          <div style={{ marginBottom: '6px' }}>
            <span style={adminBadgeStyle('amber')}>BRANDING &amp; PWA ICON</span>
          </div>
          <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#FFFFFF', margin: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
            <ImageIcon size={24} color="#F5C518" />
            <span>App Icon &amp; Branding Uploader</span>
          </h1>
          <p style={{ fontSize: '13px', color: '#9CA3AF', margin: '4px 0 0' }}>
            Upload a PNG, JPG, or WebP square icon or paste an image URL to update your website favicon, PWA manifest, download card, and logo icon.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
          <button
            type="button"
            onClick={handleResetDefault}
            disabled={saving || uploading || !iconUrl}
            style={adminSecondaryBtnStyle(false)}
          >
            <RotateCcw size={15} />
            <span>Reset Default</span>
          </button>
          <button
            type="button"
            onClick={handleSaveUrl}
            disabled={saving || uploading}
            style={adminPrimaryBtnStyle(saving || uploading)}
          >
            {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
            <span>{saving ? 'Saving...' : 'Save App Icon Live'}</span>
          </button>
        </div>
      </div>

      {/* Scope Info Callout */}
      <div
        style={{
          ...adminInnerCardStyle(true, 'rgba(56, 189, 248, 0.35)'),
          backgroundColor: 'rgba(56, 189, 248, 0.07)',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '12px',
        }}
      >
        <Info size={18} color="#38BDF8" style={{ flexShrink: 0, marginTop: '2px' }} />
        <div style={{ fontSize: '12.5px', color: '#E0F2FE', lineHeight: 1.55 }}>
          <strong style={{ color: '#FFFFFF' }}>Instant Web / PWA Sync vs. Installed Android Launcher:</strong>{' '}
          <strong style={{ color: '#FDE047' }}>Website Favicon, Apple Touch Icon, PWA Install Manifest, Header/Menu Logo Icon, and APK Download Modal update immediately</strong>{' '}
          across all browsers. However, the installed Android APK&apos;s home-screen launcher icon (<code style={{ color: '#7DD3FC' }}>res/mipmap-*</code>) is compiled into the binary — new APK builds automatically pull this uploaded icon, so rebuild/re-install the APK once after changing it.
        </div>
      </div>

      {/* Main Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '20px', alignItems: 'start' }}>
        {/* Left Upload & URL Controls */}
        <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div>
            <label style={adminLabelStyle}>Upload Square App Icon (PNG / JPG / WebP)</label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              style={{ display: 'none' }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              style={{
                width: '100%',
                padding: '24px 18px',
                borderRadius: '14px',
                border: '1.5px dashed rgba(245, 197, 24, 0.45)',
                backgroundColor: 'rgba(245, 197, 24, 0.05)',
                color: '#FFFFFF',
                cursor: uploading ? 'wait' : 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                textAlign: 'center',
              }}
            >
              {uploading ? (
                <Loader2 size={28} className="spin" color="#F5C518" />
              ) : (
                <Upload size={28} color="#F5C518" />
              )}
              <span style={{ fontSize: '14px', fontWeight: 800 }}>
                {uploading ? 'Optimizing & Uploading Icon...' : 'Click to Upload PNG / JPG / WebP Icon'}
              </span>
              <span style={{ fontSize: '11.5px', color: '#9CA3AF' }}>
                Recommended: 512x512 square image • Auto-cropped cleanly &amp; persisted in PostgreSQL
              </span>
            </button>
          </div>

          <div style={{ paddingTop: '14px', borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
            <label style={adminLabelStyle}>Or Paste External Icon URL</label>
            <input
              type="text"
              value={iconUrl}
              onChange={(e) => {
                setPreviewError(false);
                setIconUrl(e.target.value);
              }}
              placeholder="https://example.com/app-icon-512.png"
              style={adminInputStyle}
            />
            <p style={{ fontSize: '11.5px', color: '#6B7280', margin: '6px 0 0', lineHeight: 1.45 }}>
              Served publicly for browsers &amp; PWA manifests at{' '}
              <span style={{ color: '#D1D5DB', fontFamily: 'monospace', fontSize: '11px' }}>{liveIconEndpoint}</span>
            </p>
          </div>

          <div
            style={{
              ...adminInnerCardStyle(true),
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
            }}
          >
            <div>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#FFFFFF', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <CheckCircle2 size={15} color={hasCustomIcon ? '#34D399' : '#9CA3AF'} />
                <span>{hasCustomIcon ? 'Custom Brand Icon Active' : 'Using Default Film Frame Icon'}</span>
              </div>
              <div style={{ fontSize: '11.5px', color: '#9CA3AF', marginTop: '2px' }}>
                Automatically wired to tab favicon, PWA manifest, download card &amp; brand badge.
              </div>
            </div>
          </div>
        </div>

        {/* Right Live Preview Suite */}
        <div style={{ ...adminCardStyle, display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div style={adminLabelStyle}>Live Multi-Surface Icon Previews</div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px' }}>
            {/* Phone Home Screen Preview */}
            <div
              style={{
                ...adminInnerCardStyle(true),
                background: 'linear-gradient(155deg, #181826 0%, #09090F 100%)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '22px 14px',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>
                <Smartphone size={13} color="#F5C518" />
                <span>Phone Launcher</span>
              </div>
              <div
                style={{
                  width: '74px',
                  height: '74px',
                  borderRadius: '18px',
                  overflow: 'hidden',
                  border: '1px solid rgba(255, 255, 255, 0.16)',
                  background: 'linear-gradient(135deg, #FFB944 0%, #F5A623 50%, #D88914 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 10px 24px rgba(0, 0, 0, 0.65)',
                }}
              >
                {hasCustomIcon ? (
                  <img
                    src={iconUrl}
                    alt="Phone App Icon"
                    onError={() => setPreviewError(true)}
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  <span style={{ fontSize: '26px', fontWeight: 900, color: '#09090E' }}>F</span>
                )}
              </div>
              <span style={{ fontSize: '12px', fontWeight: 700, color: '#FFFFFF' }}>FLOPSHOW</span>
            </div>

            {/* Square + Favicon Preview */}
            <div
              style={{
                ...adminInnerCardStyle(true),
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '22px 14px',
                gap: '12px',
              }}
            >
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#9CA3AF', textTransform: 'uppercase' }}>
                Square &amp; Browser Tab
              </div>
              <div
                style={{
                  width: '74px',
                  height: '74px',
                  borderRadius: '8px',
                  overflow: 'hidden',
                  border: '1px solid rgba(255, 255, 255, 0.16)',
                  backgroundColor: '#12121A',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {hasCustomIcon ? (
                  <img
                    src={iconUrl}
                    alt="Square Icon Preview"
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  <span style={{ fontSize: '26px', fontWeight: 900, color: '#F5C518' }}>F</span>
                )}
              </div>
              {/* Simulated Browser Tab */}
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  padding: '6px 12px',
                  borderRadius: '8px',
                  backgroundColor: '#1F1F29',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                }}
              >
                <div style={{ width: '16px', height: '16px', borderRadius: '4px', overflow: 'hidden', backgroundColor: '#F5C518', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {hasCustomIcon ? (
                    <img src={iconUrl} alt="Favicon" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <span style={{ fontSize: '10px', fontWeight: 900, color: '#000' }}>F</span>
                  )}
                </div>
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#E5E7EB' }}>FLOPSHOW</span>
              </div>
            </div>
          </div>

          {/* APK Download Card Mock Preview */}
          <div
            style={{
              ...adminInnerCardStyle(true),
              backgroundColor: 'rgba(0, 0, 0, 0.35)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div
                style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '11px',
                  overflow: 'hidden',
                  backgroundColor: 'rgba(245, 166, 35, 0.16)',
                  border: '1px solid rgba(245, 166, 35, 0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {hasCustomIcon ? (
                  <img src={iconUrl} alt="APK Modal Icon" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <Download size={20} color="#F5C518" />
                )}
              </div>
              <div>
                <div style={{ fontSize: '13.5px', fontWeight: 800, color: '#FFFFFF' }}>Download Official App APK?</div>
                <div style={{ fontSize: '11.5px', color: '#9CA3AF' }}>Download modal &amp; Header Logo badge preview</div>
              </div>
            </div>
            <span style={adminBadgeStyle('emerald')}>LIVE SYNC</span>
          </div>
        </div>
      </div>
    </div>
  );
};
