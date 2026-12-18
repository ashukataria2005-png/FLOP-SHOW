import React, { useEffect, useState } from 'react';
import { Send, Star, ArrowUpRight, Zap } from 'lucide-react';
import { getSavedSocials, normalizeSocialUrl, openExternalSocialUrl } from '../../utils/socials';

interface TelegramPromoCardProps {
  channelUrl?: string;
}

export const TelegramPromoCard: React.FC<TelegramPromoCardProps> = ({
  channelUrl
}) => {
  const [savedTg, setSavedTg] = useState<string>(() => getSavedSocials().telegram);

  useEffect(() => {
    const sync = () => {
      setSavedTg(getSavedSocials().telegram);
    };
    window.addEventListener('flopshow_socials_updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('flopshow_socials_updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const targetUrl = normalizeSocialUrl(channelUrl || savedTg, 'telegram') || 'https://t.me/flopshow_official';

  return (
    <div
      style={{
        width: '100%',
        maxWidth: 'var(--max-width, 1400px)',
        margin: '14px auto',
        padding: '0 16px',
        boxSizing: 'border-box',
        position: 'relative'
      }}
    >
      {/* Subtle ambient blue glow behind the card */}
      <div
        style={{
          position: 'absolute',
          inset: '0 16px',
          background: 'radial-gradient(ellipse at 50% 50%, rgba(37, 99, 235, 0.18) 0%, rgba(14, 165, 233, 0.06) 50%, transparent 75%)',
          filter: 'blur(24px)',
          borderRadius: '16px',
          pointerEvents: 'none',
          zIndex: 0
        }}
      />

      {/* Compact Glassmorphic Card */}
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.85) 0%, rgba(24, 24, 27, 0.9) 45%, rgba(30, 58, 138, 0.35) 100%)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          border: '1px solid rgba(59, 130, 246, 0.35)',
          borderRadius: '14px',
          padding: '12px 16px',
          boxShadow: '0 12px 30px -10px rgba(0, 0, 0, 0.65), 0 0 20px rgba(37, 99, 235, 0.12)',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          overflow: 'hidden'
        }}
      >
        {/* Decorative corner light accent */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            width: '240px',
            height: '240px',
            background: 'radial-gradient(circle, rgba(56, 189, 248, 0.15) 0%, transparent 70%)',
            pointerEvents: 'none'
          }}
        />

        {/* Left Side: Icon, Header & Value Points */}
        <div style={{ flex: '1 1 360px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {/* Header with Circular Telegram Icon */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #0088cc 0%, #29b6f6 100%)',
                boxShadow: '0 4px 12px rgba(0, 136, 204, 0.4)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#FFFFFF',
                flexShrink: 0
              }}
            >
              <Send size={17} style={{ transform: 'translate(-1px, 1px)' }} />
            </div>

            <div>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '10px',
                  fontWeight: 800,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: '#38BDF8',
                  marginBottom: '1px'
                }}
              >
                <Zap size={11} fill="#38BDF8" />
                <span>OFFICIAL COMMUNITY</span>
              </div>
              <h3
                style={{
                  fontSize: 'clamp(16px, 2.5vw, 20px)',
                  fontWeight: 800,
                  color: '#FFFFFF',
                  margin: 0,
                  letterSpacing: '-0.02em',
                  lineHeight: 1.2
                }}
              >
                Join Our Telegram Channel Now
              </h3>
            </div>
          </div>

          {/* Value Points with Glowing Bullet Stars */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: '6px 14px',
              marginTop: '2px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Star
                size={13}
                fill="#38BDF8"
                color="#38BDF8"
                style={{ filter: 'drop-shadow(0 0 6px rgba(56, 189, 248, 0.8))', flexShrink: 0 }}
              />
              <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'rgba(255, 255, 255, 0.9)' }}>
                Request Any Movies &amp; Web Series
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Star
                size={13}
                fill="#38BDF8"
                color="#38BDF8"
                style={{ filter: 'drop-shadow(0 0 6px rgba(56, 189, 248, 0.8))', flexShrink: 0 }}
              />
              <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'rgba(255, 255, 255, 0.9)' }}>
                Daily Updates &amp; Direct Releases
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Star
                size={13}
                fill="#38BDF8"
                color="#38BDF8"
                style={{ filter: 'drop-shadow(0 0 6px rgba(56, 189, 248, 0.8))', flexShrink: 0 }}
              />
              <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'rgba(255, 255, 255, 0.9)' }}>
                Instant Bug Reports &amp; Requests
              </span>
            </div>
          </div>
        </div>

        {/* Right Side: Compact Glowing CTA Button */}
        <div style={{ flex: '0 0 auto', display: 'flex', alignItems: 'center' }}>
          <a
            href={targetUrl}
            data-social-link="true"
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              openExternalSocialUrl(targetUrl, e);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '9px 16px',
              borderRadius: '10px',
              background: 'linear-gradient(135deg, #0088cc 0%, #0284c7 50%, #0369a1 100%)',
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: '13.5px',
              letterSpacing: '0.01em',
              textDecoration: 'none',
              boxShadow: '0 6px 16px rgba(2, 132, 199, 0.45), 0 0 10px rgba(56, 189, 248, 0.35)',
              border: '1px solid rgba(255, 255, 255, 0.25)',
              transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              cursor: 'pointer'
            }}
            onMouseEnter={e => {
              e.currentTarget.style.transform = 'translateY(-2px) scale(1.03)';
              e.currentTarget.style.boxShadow = '0 12px 30px rgba(2, 132, 199, 0.7), 0 0 25px rgba(56, 189, 248, 0.6)';
            }}
            onMouseLeave={e => {
              e.currentTarget.style.transform = 'translateY(0) scale(1)';
              e.currentTarget.style.boxShadow = '0 8px 24px rgba(2, 132, 199, 0.5), 0 0 15px rgba(56, 189, 248, 0.4)';
            }}
          >
            <Send size={18} />
            <span>Join Telegram</span>
            <ArrowUpRight size={16} />
          </a>
        </div>
      </div>
    </div>
  );
};
