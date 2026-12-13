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
      className="no-scrollbar scrollbar-none"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: compact ? '6px' : '8px',
        overflowX: 'auto',
        whiteSpace: 'nowrap',
        maxWidth: '100%',
        padding: compact ? '2px 0' : '4px 0',
        scrollbarWidth: 'none',
        msOverflowStyle: 'none',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          fontSize: '10.5px',
          fontWeight: 700,
          color: '#9CA3AF',
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          flexShrink: 0,
          marginRight: '2px',
        }}
      >
        <Server size={12} color="#F5C518" />
        <span>Servers:</span>
      </span>

      {servers.map((srv) => {
        const isActive = srv.id === activeServerId;
        const isDirect = srv.id === 'custom-direct' || srv.id === 'direct' || srv.provider === 'direct';
        return (
          <button
            key={srv.id}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelectServer(srv);
            }}
            style={{
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
              padding: compact ? '5px 10px' : '6px 12px',
              borderRadius: '9999px',
              backgroundColor: isActive
                ? 'rgba(245, 197, 24, 0.95)'
                : isDirect
                  ? 'rgba(16, 185, 129, 0.16)'
                  : 'rgba(14, 14, 22, 0.82)',
              border: isActive
                ? '1px solid #F5C518'
                : isDirect
                  ? '1px solid rgba(16, 185, 129, 0.45)'
                  : '1px solid rgba(255, 255, 255, 0.16)',
              color: isActive ? '#0B0B10' : isDirect ? '#34D399' : '#E5E7EB',
              fontSize: compact ? '11px' : '11.5px',
              fontWeight: isActive ? 800 : 600,
              cursor: 'pointer',
              backdropFilter: 'blur(8px)',
              transition: 'all 90ms ease',
              touchAction: 'manipulation',
            }}
          >
            <span>{srv.label}</span>
          </button>
        );
      })}
    </div>
  );
};
