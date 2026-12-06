import React from 'react';
import { ShieldCheck, ShieldAlert, Volume2, SkipForward } from 'lucide-react';
import { PlayerServerOption } from '../../../utils/mediaUrl';
import { AudioBoostLevel } from '../hooks/useAudioBooster';

interface ServerSwitcherBarProps {
  servers: PlayerServerOption[];
  activeServerId: string;
  onSelectServer: (server: PlayerServerOption) => void;
  onNextServer?: () => void;
  isEmbed?: boolean;
  compatMode?: boolean;
  onToggleCompatMode?: () => void;
  boostLevel?: AudioBoostLevel;
  onCycleBoost?: () => void;
  compact?: boolean;
}

export const ServerSwitcherBar: React.FC<ServerSwitcherBarProps> = ({
  servers,
  activeServerId,
  onSelectServer,
  onNextServer,
  isEmbed = false,
  compatMode = false,
  onToggleCompatMode,
  boostLevel = 100,
  onCycleBoost,
  compact = false,
}) => {
  const activeServer = servers.find(s => s.id === activeServerId) || servers[0];
  if (servers.length === 0 && !isEmbed && !onCycleBoost) return null;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: compact ? '4px' : '6px',
        padding: compact ? '3px 6px' : '4px 8px',
        borderRadius: '9999px',
        backgroundColor: 'rgba(12, 12, 18, 0.82)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        border: '1px solid rgba(255, 255, 255, 0.16)',
        boxShadow: '0 4px 18px rgba(0, 0, 0, 0.55)',
        pointerEvents: 'auto',
        flexWrap: 'nowrap',
        maxWidth: '100%',
        overflowX: 'auto',
      }}
      className="no-scrollbar"
    >
      {/* Active Server Badge with Live Status Dot */}
      {activeServer && !compact && (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '3px 8px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(255, 255, 255, 0.08)',
            color: '#E5E7EB',
            fontSize: '11px',
            fontWeight: 700,
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <span
            style={{
              width: '7px',
              height: '7px',
              borderRadius: '50%',
              backgroundColor: '#10B981',
              boxShadow: '0 0 8px #10B981',
              flexShrink: 0,
            }}
          />
          <span>
            {activeServer.label} ({activeServer.provider})
          </span>
        </span>
      )}

      {/* Quick Server Switcher Pills (Direct, S1, S2, S3, S4, S5) */}
      {servers.map((srv, idx) => {
        const isActive = srv.id === activeServerId;
        const pillText = srv.shortLabel || (srv.id === 'direct' ? 'Direct' : `S${idx + 1}`);
        return (
          <button
            key={srv.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectServer(srv);
            }}
            onTouchStart={(e) => e.stopPropagation()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: compact ? '4px 8px' : '4px 10px',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: isActive ? '#E50914' : 'transparent',
              color: isActive ? '#FFFFFF' : 'rgba(255, 255, 255, 0.78)',
              fontSize: compact ? '11px' : '11.5px',
              fontWeight: isActive ? 800 : 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease',
              flexShrink: 0,
            }}
            title={`Switch to ${srv.label} (${srv.provider})${srv.sandbox === false ? ' [Auto-Compat]' : ''}`}
          >
            {compact && isActive && (
              <span
                style={{
                  width: '5px',
                  height: '5px',
                  borderRadius: '50%',
                  backgroundColor: '#34D399',
                }}
              />
            )}
            <span>{pillText}</span>
          </button>
        );
      })}

      {/* Next Server Quick Failover Pill */}
      {servers.length > 1 && onNextServer && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onNextServer();
          }}
          onTouchStart={(e) => e.stopPropagation()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '3px',
            padding: compact ? '4px 7px' : '4px 9px',
            borderRadius: '9999px',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            backgroundColor: 'rgba(255, 255, 255, 0.08)',
            color: '#FFFFFF',
            fontSize: compact ? '10.5px' : '11px',
            fontWeight: 700,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
          title="Switch to Next Server"
        >
          <SkipForward size={11} />
          {!compact && <span>Next</span>}
        </button>
      )}

      {/* Boost Audio Toggle (100% -> 200% -> 300%) */}
      {onCycleBoost && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCycleBoost();
          }}
          onTouchStart={(e) => e.stopPropagation()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: compact ? '4px 8px' : '4px 10px',
            borderRadius: '9999px',
            border:
              boostLevel > 100
                ? '1px solid rgba(245, 197, 24, 0.65)'
                : '1px solid rgba(255, 255, 255, 0.16)',
            backgroundColor:
              boostLevel === 300
                ? 'rgba(229, 9, 20, 0.25)'
                : boostLevel === 200
                ? 'rgba(245, 197, 24, 0.2)'
                : 'rgba(255, 255, 255, 0.08)',
            color: boostLevel > 100 ? '#FDE047' : '#E5E7EB',
            fontSize: compact ? '10.5px' : '11px',
            fontWeight: 800,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
          title={`Boost Audio Gain (Current: ${boostLevel}%. Tap to cycle 100% → 200% → 300%)`}
        >
          <Volume2 size={12} />
          <span>{boostLevel}%</span>
        </button>
      )}

      {/* Compat / Sandbox Guard Toggle */}
      {isEmbed && onToggleCompatMode && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCompatMode();
          }}
          onTouchStart={(e) => e.stopPropagation()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: compact ? '4px 8px' : '4px 10px',
            borderRadius: '9999px',
            border: compatMode
              ? '1px solid rgba(245, 158, 11, 0.6)'
              : '1px solid rgba(16, 185, 129, 0.45)',
            backgroundColor: compatMode
              ? 'rgba(245, 158, 11, 0.18)'
              : 'rgba(16, 185, 129, 0.15)',
            color: compatMode ? '#FBBF24' : '#34D399',
            fontSize: compact ? '10.5px' : '11px',
            fontWeight: 700,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
          title={
            compatMode
              ? 'Compat Mode ON (Un-sandboxed + window.open blocker). Tap to enable Sandbox.'
              : 'Strict Sandbox ON (Ad-free). Tap to switch to Compat Mode.'
          }
        >
          {compatMode ? <ShieldAlert size={12} /> : <ShieldCheck size={12} />}
          <span>{compatMode ? 'Compat' : 'Shield'}</span>
        </button>
      )}
    </div>
  );
};
