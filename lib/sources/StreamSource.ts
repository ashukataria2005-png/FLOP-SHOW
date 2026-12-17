export type ProviderId = 'moonflix' | 'bingeapi' | 'embedwave' | 'nexstream' | 'vidprime';

export interface ProviderRemoteConfig {
  id: ProviderId;
  name: string;
  enabled: boolean;
  priority: number;
  baseUrl: string;
  allowedHosts: string[];
  timeoutMs: number;
  maxAttempts: number;
  cooldownMs: number;
  defaultParams: Record<string, string>;
  apiKey?: string;
  configured?: boolean;
  popupShield?: boolean;
}

export interface StreamMediaRequest {
  contentId: string;
  mediaType: 'movie' | 'tv';
  tmdbId?: string | number | null;
  imdbId?: string | null;
  season?: number;
  episode?: number;
  resumeSeconds?: number;
  subLang?: string;
  themeColor?: string;
  /**
   * Optional sub-server hint:
   * - Moonflix: 'nitno' | 'ranger' | 'hexon' | 'player'
   * - EmbedWave: 'nxsha' | 'cinesrc' | 'videasy'
   * - BingeAPI: comma-separated server order override
   */
  preferredSubServer?: string;
}

export interface BuiltEmbedSource {
  providerId: ProviderId;
  providerName: string;
  url: string;
  allowedHosts: string[];
  supportsPostMessage: boolean;
  timeoutMs: number;
}

export interface StreamSource {
  readonly id: ProviderId;
  readonly name: string;
  readonly supportsPostMessage: boolean;
  canResolve(req: StreamMediaRequest): boolean;
  buildEmbedUrl(req: StreamMediaRequest, config: ProviderRemoteConfig): BuiltEmbedSource;
}
