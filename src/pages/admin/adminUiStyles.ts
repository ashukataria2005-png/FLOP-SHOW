import React from 'react';

export const adminCardStyle: React.CSSProperties = {
  backgroundColor: 'var(--bg-surface, #12121A)',
  borderRadius: '16px',
  border: '1px solid rgba(255, 255, 255, 0.09)',
  padding: '22px',
  boxSizing: 'border-box',
};

export const adminInnerCardStyle = (active = true, accentBorder?: string): React.CSSProperties => ({
  backgroundColor: active ? 'rgba(255, 255, 255, 0.03)' : 'rgba(255, 255, 255, 0.015)',
  borderRadius: '14px',
  border: `1px solid ${accentBorder || (active ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.05)')}`,
  padding: '16px',
  opacity: active ? 1 : 0.65,
  boxSizing: 'border-box',
});

export const adminHeaderWrapStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '14px',
};

export const adminLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '11px',
  fontWeight: 800,
  color: '#9CA3AF',
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  marginBottom: '6px',
};

export const adminInputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: '10px',
  backgroundColor: 'rgba(0, 0, 0, 0.45)',
  border: '1px solid rgba(255, 255, 255, 0.15)',
  color: '#FFFFFF',
  fontSize: '13px',
  fontWeight: 600,
  outline: 'none',
  boxSizing: 'border-box',
};

export const adminSelectStyle: React.CSSProperties = {
  ...adminInputStyle,
  backgroundColor: '#12121A',
  cursor: 'pointer',
};

export const adminOptionStyle: React.CSSProperties = {
  backgroundColor: '#12121A',
  color: '#FFFFFF',
};

export const adminPrimaryBtnStyle = (disabled = false): React.CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '8px',
  padding: '10px 18px',
  borderRadius: '10px',
  backgroundColor: 'var(--brand-gold, #F5C518)',
  color: '#0E0E12',
  fontSize: '13px',
  fontWeight: 800,
  border: 'none',
  cursor: disabled ? 'not-allowed' : 'pointer',
  opacity: disabled ? 0.65 : 1,
  boxShadow: '0 4px 14px rgba(245, 197, 24, 0.25)',
  flexShrink: 0,
});

export const adminSecondaryBtnStyle = (active = false, accentColor = '#F5C518'): React.CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: '6px',
  padding: '8px 14px',
  borderRadius: '10px',
  backgroundColor: active ? 'rgba(245, 197, 24, 0.16)' : 'rgba(255, 255, 255, 0.05)',
  border: `1px solid ${active ? accentColor : 'rgba(255, 255, 255, 0.14)'}`,
  color: active ? accentColor : '#D1D5DB',
  fontSize: '12px',
  fontWeight: 700,
  cursor: 'pointer',
  flexShrink: 0,
});

export const adminIconBtnStyle = (disabled = false): React.CSSProperties => ({
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '7px',
  borderRadius: '8px',
  backgroundColor: 'rgba(255, 255, 255, 0.06)',
  border: '1px solid rgba(255, 255, 255, 0.12)',
  color: '#E5E7EB',
  cursor: disabled ? 'not-allowed' : 'pointer',
  opacity: disabled ? 0.35 : 1,
});

export const adminBadgeStyle = (
  tone: 'amber' | 'emerald' | 'purple' | 'rose' | 'blue' | 'neutral' = 'neutral'
): React.CSSProperties => {
  const palette: Record<typeof tone, { bg: string; color: string; border: string }> = {
    amber: { bg: 'rgba(245, 197, 24, 0.16)', color: '#FDE047', border: 'rgba(245, 197, 24, 0.35)' },
    emerald: { bg: 'rgba(16, 185, 129, 0.16)', color: '#34D399', border: 'rgba(16, 185, 129, 0.38)' },
    purple: { bg: 'rgba(192, 132, 252, 0.16)', color: '#D8B4FE', border: 'rgba(192, 132, 252, 0.38)' },
    rose: { bg: 'rgba(244, 63, 94, 0.16)', color: '#FDA4AF', border: 'rgba(244, 63, 94, 0.38)' },
    blue: { bg: 'rgba(56, 189, 248, 0.16)', color: '#7DD3FC', border: 'rgba(56, 189, 248, 0.38)' },
    neutral: { bg: 'rgba(255, 255, 255, 0.08)', color: '#D1D5DB', border: 'rgba(255, 255, 255, 0.15)' },
  };
  const p = palette[tone];
  return {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '4px',
    padding: '3px 8px',
    borderRadius: '6px',
    backgroundColor: p.bg,
    border: `1px solid ${p.border}`,
    color: p.color,
    fontSize: '10.5px',
    fontWeight: 800,
    letterSpacing: '0.03em',
    whiteSpace: 'nowrap',
  };
};
