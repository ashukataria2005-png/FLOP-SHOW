import React from 'react';
import { PlayerServerOption } from '../../../utils/mediaUrl';

interface ServerSwitcherBarProps {
  servers: PlayerServerOption[];
  activeServerId: string;
  onSelectServer: (server: PlayerServerOption) => void;
  compact?: boolean;
}

/**
 * Hidden provider branding component — underlying stream switching stays silent.
 */
export const ServerSwitcherBar: React.FC<ServerSwitcherBarProps> = () => null;
