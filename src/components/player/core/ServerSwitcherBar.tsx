import React from 'react';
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

/**
 * Intentionally hidden to keep the player top bar completely uncluttered
 * (minimalist top-right close button only, locked exclusively to vidsrc.mov).
 */
export const ServerSwitcherBar: React.FC<ServerSwitcherBarProps> = () => null;
