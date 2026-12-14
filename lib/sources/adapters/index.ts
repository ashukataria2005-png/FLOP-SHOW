import { ProviderId, StreamSource } from '../StreamSource.js';
import { BingeApiAdapter } from './BingeApiAdapter.js';
import { EmbedWaveAdapter } from './EmbedWaveAdapter.js';
import { VidPrimeAdapter } from './VidPrimeAdapter.js';

const BINGE_ADAPTER = new BingeApiAdapter();
const EMBEDWAVE_ADAPTER = new EmbedWaveAdapter();
const VIDPRIME_ADAPTER = new VidPrimeAdapter();

const ADAPTER_MAP: Record<ProviderId, StreamSource> = {
  bingeapi: BINGE_ADAPTER,
  embedwave: EMBEDWAVE_ADAPTER,
  vidprime: VIDPRIME_ADAPTER,
};

export function getStreamAdapter(providerId: ProviderId): StreamSource {
  return ADAPTER_MAP[providerId] ?? BINGE_ADAPTER;
}

export function getAllStreamAdapters(): StreamSource[] {
  return [BINGE_ADAPTER, EMBEDWAVE_ADAPTER, VIDPRIME_ADAPTER];
}

export { BingeApiAdapter, EmbedWaveAdapter, VidPrimeAdapter };
export type { EmbedWaveSubServer } from './EmbedWaveAdapter.js';
export { EMBEDWAVE_SUB_SERVERS } from './EmbedWaveAdapter.js';
