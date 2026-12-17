import { ProviderId, StreamSource } from '../StreamSource.js';
import { BingeApiAdapter } from './BingeApiAdapter.js';
import { EmbedWaveAdapter } from './EmbedWaveAdapter.js';
import { MoonflixAdapter } from './MoonflixAdapter.js';
import { NexStreamAdapter } from './NexStreamAdapter.js';
import { VidPrimeAdapter } from './VidPrimeAdapter.js';

const MOONFLIX_ADAPTER = new MoonflixAdapter();
const BINGE_ADAPTER = new BingeApiAdapter();
const EMBEDWAVE_ADAPTER = new EmbedWaveAdapter();
const NEXSTREAM_ADAPTER = new NexStreamAdapter();
const VIDPRIME_ADAPTER = new VidPrimeAdapter();

const ADAPTER_MAP: Record<ProviderId, StreamSource> = {
  moonflix: MOONFLIX_ADAPTER,
  bingeapi: BINGE_ADAPTER,
  embedwave: EMBEDWAVE_ADAPTER,
  nexstream: NEXSTREAM_ADAPTER,
  vidprime: VIDPRIME_ADAPTER,
};

export function getStreamAdapter(providerId: ProviderId): StreamSource {
  return ADAPTER_MAP[providerId] ?? BINGE_ADAPTER;
}

export function getAllStreamAdapters(): StreamSource[] {
  return [MOONFLIX_ADAPTER, BINGE_ADAPTER, EMBEDWAVE_ADAPTER, NEXSTREAM_ADAPTER, VIDPRIME_ADAPTER];
}

export { MoonflixAdapter, BingeApiAdapter, EmbedWaveAdapter, NexStreamAdapter, VidPrimeAdapter };
export type { EmbedWaveSubServer } from './EmbedWaveAdapter.js';
export { EMBEDWAVE_SUB_SERVERS } from './EmbedWaveAdapter.js';
export type { MoonflixSubServer } from './MoonflixAdapter.js';
export { MOONFLIX_SUB_SERVERS, MOONFLIX_DEFAULT_ALLOWED_HOSTS, buildMoonflixSubServerUrl } from './MoonflixAdapter.js';
