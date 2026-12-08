import React from 'react';
import { Server } from 'lucide-react';
import { PlayerServerOption } from '../../../utils/mediaUrl';

interface ServerSwitcherBarProps {
  servers: PlayerServerOption[];
  activeServerId: string;
  onSelectServer: (server: PlayerServerOption) => void;
  compact?: boolean;
}

export const ServerSwitcherBar: React.FC<ServerSwitcherBarProps> = ({
  servers,
  activeServerId,
  onSelectServer,
  compact = false,
}) => {
  if (!servers || servers.length === 0) return null;

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        flexWrap: 'wrap',
        padding: compact ? '4px 8px' : '6px 10px',
        borderRadius: '12px',
        backgroundColor: 'rgba(12, 12, 18, 0.78)',
        backdropFilter: 'blur(10px)',
        border: '1px solid rgba(255, 255, 255, 0.14)',
        maxWidth: compact ? '66vw' : '72vw',
        overflowX: 'auto',
        pointerEvents: 'auto',
      }}
      role="group"
      aria-label="Server Selector"
    >
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          fontSize: '11px',
          fontWeight: 800,
          color: '#9CA3AF',
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          marginRight: '2px',
          flexShrink: 0,
        }}
      >
        <Server size={12} />
        <span>Server</span>
      </span>

      {servers.map((srv) => {
        const isActive = srv.id === activeServerId;
        const showAdsChip = srv.kind === 'iframe' && srv.sandboxProfile !== 'strict';
        return (
          <button
            key={srv.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectServer(srv);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: compact ? '4px 8px' : '5px 10px',
              borderRadius: '8px',
              fontSize: '11.5px',
              fontWeight: 700,
              cursor: 'pointer',
              border: isActive
                ? '1px solid rgba(245, 197, 24, 0.85)'
                : '1px solid rgba(255, 255, 255, 0.14)',
              backgroundColor: isActive
                ? 'rgba(245, 197, 24, 0.22)'
                : 'rgba(255, 255, 255, 0.06)',
              color: isActive ? '#F5C518' : '#E5E7EB',
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease',
            }}
            title={`${srv.label} (${srv.quality}) — ${srv.kind.toUpperCase()}${showAdsChip ? ' (ads)' : ''}${srv.isFallback ? ' (Fallback server)' : ''}`}
          >
            <span>{srv.label}</span>
            {showAdsChip && (
              <span
                style={{
                  fontSize: '9.5px',
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: '4px',
                  backgroundColor: 'rgba(239, 68, 68, 0.18)',
                  color: '#FCA5A5',
                  textTransform: 'lowercase',
                }}
              >
                ads
              </span>
            )}
            {srv.isFallback && (
              <span
                style={{
                  fontSize: '9.5px',
                  fontWeight: 700,
                  padding: '1px 5px',
                  borderRadius: '4px',
                  backgroundColor: 'rgba(245, 158, 11, 0.22)',
                  color: '#FCD34D',
                }}
              >
                Fallback server
              </span>
            )}
            <span
              style={{
                fontSize: '10px',
                fontWeight: 800,
                padding: '1px 5px',
                borderRadius: '4px',
                backgroundColor: isActive
                  ? 'rgba(245, 197, 24, 0.25)'
                  : 'rgba(255, 255, 255, 0.1)',
                color: isActive ? '#FDE68A' : '#9CA3AF',
              }}
            >
              {srv.quality}
            </span>
          </button>
        );
      })}
    </div>
  );
};
