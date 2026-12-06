export interface PlayerAudioTrack {
  id: number;
  label: string;
  language: string;
  name?: string;
  isDefault?: boolean;
}

const AUDIO_LANGUAGE_MAP: Record<string, string> = {
  hi: 'Hindi',
  hin: 'Hindi',
  hindi: 'Hindi',
  en: 'English',
  eng: 'English',
  english: 'English',
  ja: 'Japanese',
  jpn: 'Japanese',
  japanese: 'Japanese',
  ta: 'Tamil',
  tam: 'Tamil',
  tamil: 'Tamil',
  te: 'Telugu',
  tel: 'Telugu',
  telugu: 'Telugu',
  ml: 'Malayalam',
  mal: 'Malayalam',
  kn: 'Kannada',
  kan: 'Kannada',
  bn: 'Bengali',
  ben: 'Bengali',
  mr: 'Marathi',
  mar: 'Marathi',
  pa: 'Punjabi',
  pan: 'Punjabi',
  gu: 'Gujarati',
  guj: 'Gujarati',
  ur: 'Urdu',
  urd: 'Urdu',
  ko: 'Korean',
  kor: 'Korean',
  korean: 'Korean',
  zh: 'Chinese',
  chi: 'Chinese',
  zho: 'Chinese',
  es: 'Spanish',
  spa: 'Spanish',
  fr: 'French',
  fre: 'French',
  fra: 'French',
  de: 'German',
  ger: 'German',
  deu: 'German',
  it: 'Italian',
  ita: 'Italian',
  pt: 'Portuguese',
  por: 'Portuguese',
  ru: 'Russian',
  rus: 'Russian',
  ar: 'Arabic',
  ara: 'Arabic',
  tr: 'Turkish',
  tur: 'Turkish',
  th: 'Thai',
  tha: 'Thai',
  id: 'Indonesian',
  ind: 'Indonesian',
  und: 'Original',
};

/**
 * Formats an HLS or native HTML5 audio track language/name into a clean human-readable label.
 */
export function formatAudioTrackLabel(lang?: string, name?: string, index = 0): string {
  const cleanLang = (lang || '').trim().toLowerCase().split(/[-_]/)[0];
  const cleanName = (name || '').trim();

  if (cleanLang && AUDIO_LANGUAGE_MAP[cleanLang]) {
    const human = AUDIO_LANGUAGE_MAP[cleanLang];
    if (
      cleanName &&
      cleanName.toLowerCase() !== cleanLang &&
      !cleanName.toLowerCase().includes(human.toLowerCase()) &&
      !/^track\s*\d+$/i.test(cleanName)
    ) {
      return `${human} (${cleanName})`;
    }
    return human;
  }

  if (cleanName && !/^audio\s*\d*$/i.test(cleanName)) {
    return cleanName;
  }

  if (cleanLang) {
    return cleanLang.toUpperCase();
  }

  return index === 0 ? 'Original' : `Audio ${index + 1}`;
}

/**
 * Maps hls.audioTracks array into PlayerAudioTrack list.
 */
export function mapHlsAudioTracks(rawTracks?: Array<{ id?: number; name?: string; lang?: string; default?: boolean }> | null): PlayerAudioTrack[] {
  if (!Array.isArray(rawTracks) || rawTracks.length === 0) return [];
  return rawTracks.map((t, idx) => ({
    id: typeof t.id === 'number' ? t.id : idx,
    label: formatAudioTrackLabel(t.lang, t.name, idx),
    language: (t.lang || 'und').toLowerCase(),
    name: t.name,
    isDefault: Boolean(t.default),
  }));
}

/**
 * Maps native HTMLVideoElement.audioTracks (Safari/Edge) into PlayerAudioTrack list.
 */
export function mapNativeVideoAudioTracks(video?: HTMLVideoElement | null): {
  tracks: PlayerAudioTrack[];
  activeIndex: number;
} {
  const nativeList = (video as any)?.audioTracks;
  if (!nativeList || typeof nativeList.length !== 'number' || nativeList.length === 0) {
    return { tracks: [], activeIndex: 0 };
  }
  const tracks: PlayerAudioTrack[] = [];
  let activeIndex = 0;
  for (let i = 0; i < nativeList.length; i++) {
    const t = nativeList[i];
    if (t?.enabled) activeIndex = i;
    tracks.push({
      id: i,
      label: formatAudioTrackLabel(t?.language, t?.label, i),
      language: (t?.language || 'und').toLowerCase(),
      name: t?.label,
      isDefault: Boolean(t?.enabled),
    });
  }
  return { tracks, activeIndex };
}
