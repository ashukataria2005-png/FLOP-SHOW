export type ContentType = 'movie' | 'series';

export interface Episode {
  id: string;
  seriesId: string;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  duration: string; // e.g. "45m" or "52m"
  durationSeconds: number;
  thumbnailUrl: string;
  videoUrl: string;
  synopsis: string;
  overview?: string;
  description?: string;
  stillUrl?: string;
  streamUrl?: string;
}

export interface Season {
  seasonNumber: number;
  title: string;
  episodes: Episode[];
}

export interface ContentItem {
  id: string;
  title: string;
  type: ContentType;
  backdropUrl: string;
  bannerUrl?: string;
  posterUrl: string;
  tagline?: string;
  description: string;
  about: string;
  rating: number; // e.g. 8.7
  releaseYear: number; // e.g. 2025
  runtime?: string; // e.g. "2h 08m" (movies)
  seasonsCount?: number; // e.g. 2 (series)
  episodesCount?: number; // total episodes across seasons (series)
  language: string; // e.g. "Hindi"
  originalLanguage?: string | null;
  originCountries?: string[];
  genres: string[]; // e.g. ["Drama", "Thriller"]
  categories?: string[];
  tags?: string[];
  collections?: string[];
  network?: string | null;
  networks?: string[];
  studio?: string | null;
  studios?: string[];
  platform?: string | null;
  ottPlatform?: string | null;
  productionCompanies?: string[];
  price: number; // in INR e.g. 30 or 35, 0 = free
  customPrice?: number | null; // custom individual price override in INR, null if using default
  isNow?: boolean; // displays "NOW" badge
  isFree?: boolean; // displays "FREE" badge
  isFeatured?: boolean; // featured spotlight
  isHero?: boolean; // designated Home Hero
  categoryLabel?: string; // e.g. "FEATURED PREMIERE", "SERIES • MYSTERY"
  director?: string; // e.g. "S. Banerjee"
  cast?: string[]; // e.g. ["Actor 1", "Actor 2"]
  trailerUrl?: string;
  videoUrl?: string; // sample video for movie
  tmdbId?: string;
  tmdb_id?: string;
  trendingPosition?: number; // 1 = Trending #1
  displayPriority?: number;
  freeEpisodesLimit?: number;
  seasons?: Season[]; // present if series
  status?: 'PUBLISHED' | 'UNPUBLISHED' | 'ARCHIVED';
  ageRating?: string;
  extendedDetails?: {
    genres?: string[];
    countries?: string[];
    studios?: string[];
    writers?: string[];
    castDetailed?: Array<{ name: string; character?: string; profileUrl?: string }>;
    imdbId?: string | null;
    releaseDate?: string | null;
    runtimeMinutes?: number | null;
    seasonCount?: number;
    episodeCount?: number;
    status?: string | null;
    certification?: string | null;
    originalTitle?: string | null;
    voteCount?: number | null;
  } | null;
}
