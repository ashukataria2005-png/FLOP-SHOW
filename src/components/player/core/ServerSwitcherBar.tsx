import React from 'react';
import { ShieldCheck, ShieldAlert } from 'lucide-react';
import { PlayerServerOption } from '../../../utils/mediaUrl';

interface ServerSwitcherBarProps {
  servers: PlayerServerOption[];
  activeServerId: string;
  onSelectServer: (server: PlayerServerOption) => void;
  isEmbed?: boolean;
  compatMode?: boolean;
  onToggleCompatMode?: () => void;
  compact?: boolean;
}

export const ServerSwitcherBar: React.FC<ServerSwitcherBarProps> = ({
  servers,
  activeServerId,
  onSelectServer,
  isEmbed = false,
  compatMode = false,
  onToggleCompatMode,
  compact = false,
}) => {
  if (servers.length === 0 && !isEmbed) return null;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: compact ? '3px' : '4px',
        borderRadius: '9999px',
        backgroundColor: 'rgba(12, 12, 18, 0.78)',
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
      {servers.map((srv) => {
        const isActive = srv.id === activeServerId;
        return (
          <button
            key={srv.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectServer(srv);
            }}
            style={{
              padding: compact ? '4px 10px' : '5px 12px',
              borderRadius: '9999px',
              border: 'none',
              backgroundColor: isActive ? '#E50914' : 'transparent',
              color: isActive ? '#FFFFFF' : 'rgba(255, 255, 255, 0.78)',
              fontSize: compact ? '11px' : '12px',
              fontWeight: isActive ? 800 : 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease',
              flexShrink: 0,
            }}
            title={`Switch to ${srv.label} (${srv.provider})`}
          >
            {srv.label}
          </button>
        );
      })}

      {isEmbed && onToggleCompatMode && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCompatMode();
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: compact ? '4px 9px' : '5px 10px',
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
              ? 'Compat Mode ON (Un-sandboxed). Tap to re-enable strict popup blocker.'
              : 'Popup Blocker Sandbox ON. Tap ONLY if embed server refuses playback.'
          }
        >
          {compatMode ? <ShieldAlert size={12} /> : <ShieldCheck size={12} />}
          <span>{compatMode ? 'Compat' : 'Shield'}</span>
        </button>
      )}
    </div>
  );
};
