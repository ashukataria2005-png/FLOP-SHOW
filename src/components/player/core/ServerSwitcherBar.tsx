import React from 'react';
import { PlayerServerOption } from '../../../utils/mediaUrl';

interface ServerSwitcherBarProps {
  servers: PlayerServerOption[];
  activeServerId: string;
  onSelectServer: (server: PlayerServerOption) => void;
  compact?: boolean;
}

/**
 * Server switcher UI intentionally hidden — VidLink sole default embed + optional Direct HD.
 */
export const ServerSwitcherBar: React.FC<ServerSwitcherBarProps> = () => null;
