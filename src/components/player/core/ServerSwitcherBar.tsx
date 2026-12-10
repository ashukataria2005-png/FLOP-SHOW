import React from 'react';
import { Server } from 'lucide-react';
import { PlayerServerOption } from '../../../utils/mediaUrl';

interface ServerSwitcherBarProps {
  servers: PlayerServerOption[];
  activeServerId: string;
  onSelectServer: (server: PlayerServerOption) => void;
  compact?: boolean;
}

/**
 * Single collapsed "vidsrc" label (server list removed for speed & zero-popup playback).
 */
export const ServerSwitcherBar: React.FC<ServerSwitcherBarProps> = ({
  servers,
  activeServerId,
  compact = false,
}) => {
  const active = servers.find((s) => s.id === activeServerId) || servers[0];
  return (
    <div
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '5px',
        padding: compact ? '4px 8px' : '5px 10px',
        borderRadius: '10px',
        backgroundColor: 'rgba(12, 12, 18, 0.72)',
        backdropFilter: 'blur(8px)',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        color: '#D1D5DB',
        fontSize: '11px',
        fontWeight: 700,
        letterSpacing: '0.03em',
        pointerEvents: 'none',
      }}
      aria-label={`Active source: ${active?.label || 'vidprime'}`}
    >
      <Server size={12} style={{ color: '#F5C518' }} />
      <span>{active?.label || 'vidprime'}</span>
    </div>
  );
};
