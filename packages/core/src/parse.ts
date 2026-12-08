/**
 * Turns messy BDIX file / folder names into clean metadata.
 *   "Death of a Unicorn (2025) 1080p BluRay x265 HEVC ESub [Dual Audio][Hindi 5.1+English 5.1] -HDHub.mkv"
 *   → { title: "Death of a Unicorn", year: 2025, quality: "1080p", tags: ["Dual Audio","Hindi","English","HEVC"] }
 */
export interface ParsedName {
  title: string;
  year?: number;
  quality?: string;
  season?: number;
  episode?: number;
  isSeries: boolean;
  tags: string[];
}

const QUALITY = /\b(2160p|4k|uhd|1080p|720p|576p|480p|360p)\b/i;
const NOISE =
  /\b(bluray|blu-ray|brrip|bdrip|web-?dl|web-?rip|webrip|hdrip|dvdrip|dvdscr|hdtv|hdcam|cam-?rip|camrip|hdts|predvd|amzn|nf|dsnp|hmax|zee5|hotstar|x264|x265|h\.?264|h\.?265|hevc|avc|10bit|8bit|aac|ac3|eac3|ddp?\d?\.?\d?|dts|atmos|esub|msub|subs?|dual[ .-]?audio|multi[ .-]?audio|hindi|english|bangla|bengali|tamil|telugu|korean|org|uncut|extended|remastered|proper|repack|completed?|tv[ .-]?series|tv[ .-]?mini[ .-]?series|web[ .-]?series)\b/gi;
const LANGS: Record<string, string> = {
  hindi: 'Hindi',
  english: 'English',
  bangla: 'Bangla',
  bengali: 'Bangla',
  tamil: 'Tamil',
  telugu: 'Telugu',
  korean: 'Korean',
  japanese: 'Japanese',
  chinese: 'Chinese',
  malayalam: 'Malayalam',
  kannada: 'Kannada',
};

export function parseName(raw: string): ParsedName {
  let s = raw.replace(/\/+$/, '');
  s = s.replace(/\.(mkv|mp4|m4v|avi|mov|wmv|webm|ts|m2ts|mpg|mpeg|flv|3gp)$/i, '');
  const tags = new Set<string>();

  if (/dual[ .-]?audio/i.test(s)) tags.add('Dual Audio');
  if (/\b(hevc|x265|h\.?265)\b/i.test(s)) tags.add('HEVC');
  if (/\b(cam-?rip|hdcam|hdts|camrip|predvd)\b/i.test(s)) tags.add('CAM');
  for (const [k, v] of Object.entries(LANGS)) if (new RegExp(`\\b${k}\\b`, 'i').test(s)) tags.add(v);

  const q = s.match(QUALITY)?.[1]?.toLowerCase();
  const quality = q ? (q === '4k' || q === 'uhd' ? '2160p' : q) : undefined;

  // Season / episode
  let season: number | undefined;
  let episode: number | undefined;
  const se = s.match(/\bS(\d{1,2})[ ._-]?E(\d{1,3})\b/i) || s.match(/\b(\d{1,2})x(\d{2,3})\b/);
  if (se) {
    season = +se[1];
    episode = +se[2];
  } else {
    const sOnly = s.match(/\bSeason[ ._-]?(\d{1,2})\b/i) || s.match(/\bS(\d{1,2})\b(?![ ._-]?E)/i);
    if (sOnly) season = +sOnly[1];
    const eOnly = s.match(/\b(?:Episode|Ep|E)[ ._-]?(\d{1,3})\b/i);
    if (eOnly) episode = +eOnly[1];
  }
  const isSeries =
    season !== undefined || /\b(tv[ .-]?series|tv[ .-]?mini[ .-]?series|web[ .-]?series|season)\b/i.test(s);

  // Year: prefer "(2025)" style, then a free-standing 19xx/20xx that isn't the whole name
  let year: number | undefined;
  const yParen = s.match(/[([]\s*(?:(?:TV|Web)[ .-]+(?:Mini[ .-]*)?Series\s*)?((?:19|20)\d{2})\s*(?:[–-]\s*(?:(?:19|20)\d{2})?\s*)?[)\]]/i);
  const yFree = [...s.matchAll(/(?:^|[\s._-])((?:19|20)\d{2})(?=$|[\s._)\]-])/g)].map((m) => m[1]);
  if (yParen) year = +yParen[1];
  else if (yFree.length) year = +yFree[yFree.length > 1 ? yFree.length - 1 : 0];
  if (year && (year < 1900 || year > new Date().getFullYear() + 2)) year = undefined;

  // Title = text before the first year / quality / SxxEyy / bracket marker
  let cut = s.length;
  const markers = [
    yParen?.index,
    year ? s.search(new RegExp(`(?:^|[\\s._-])\\(?${year}\\b`)) : -1,
    s.search(QUALITY),
    s.search(/\bS\d{1,2}[ ._-]?E\d{1,3}\b/i),
    s.search(/\bSeason[ ._-]?\d/i),
    s.search(/\[/),
    s.search(/\((?:TV|Web)\b/i),
  ];
  for (const m of markers) if (m !== undefined && m > 0 && m < cut) cut = m;
  let title = s.slice(0, cut);
  title = title
    .replace(/[._]+/g, ' ')
    .replace(NOISE, ' ')
    .replace(/[([{]\s*[)\]}]/g, ' ')
    .replace(/\s*-\s*$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  // "Avatar-Fire and Ash" → "Avatar: Fire and Ash"
  title = title.replace(/(\w)-([A-Z])/g, '$1: $2');
  if (!title) title = s.replace(/[._]+/g, ' ').trim();

  return { title, year, quality, season, episode, isSeries, tags: [...tags] };
}

/** Normalised key used to merge the same title across servers. */
export function titleKey(title: string, year: number | undefined, type: string): string {
  const t = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, 'and')
    .replace(/\b(the|a|an)\b/g, '')
    .replace(/[^a-z0-9ঀ-৿]+/g, '');
  return `${type}:${t}:${year ?? ''}`;
}

const COLLECTION_NOUN =
  /\b(movies|movie\s+(?:series|collections?)|(?:tv|web)\s*(?:&|and)?\s*(?:tv\s+|web\s+)?(?:series|shows?)|tv\s*shows?|dramas?|k-?dramas?|serials?|animes?|animations?|cartoons?|documentaries|collections?)\b/i;

const CATEGORY_TOKENS =
  /\b(all|new|recent|latest|old|classic|popular|top|best|imdb\s*top\s*\d*|dubbed|dual\s*audio|multi\s*audio|subbed|hd|uhd|fhd|4k|3d|2160p|1080p|720p|480p|part\s*[-#]?\s*(?:\d+|one|two|three|four|five)|english|hollywood|hindi|bollywood|bangla|bengali|kolkata|bangladeshi|indian|south(?:\s*indian)?|tamil|telugu|malayalam|kannada|korean|japanese|chinese|turkish|pakistani|punjabi|arabic|spanish|asian|european|foreign(?:\s*language)?|world|international|movies|movie\s+series|movie\s+collections?|tv|web|series|shows?|dramas?|k-?dramas?|serials?|animes?|animations?|animated|cartoons?|kids|kidz|documentar(?:y|ies)|collections?|awards?|before|and|(?:19|20)\d{2})\b/gi;

/** Is this folder name just a grouping folder ("2025", "(2024) 1080p", "English Movies (2016)", "Hindi Web Series (2025)", "Season 1")? */
export function isGroupingFolder(name: string): boolean {
  const n = name.trim();
  if (
    /^\(?\s*(19|20)\d{2}\s*\)?\s*(1080p|720p|480p|2160p|4k)?\s*(&\s*(before|old)|and\s*(before|old))?$/i.test(n) ||
    /^\(?\s*(19|20)\d{2}\s*[-–]\s*(19|20)\d{2}\s*\)?$/.test(n) ||
    /^(season|s)\s*\d{1,2}$/i.test(n) ||
    /^[a-z0-9]$/i.test(n) ||
    /^(#|0-9|a-z|[a-z]\s*-\s*[a-z])$/i.test(n) ||
    /^(1080p|720p|480p|2160p|4k|hd|uhd|full ?hd)$/i.test(n)
  ) {
    return true;
  }
  if (COLLECTION_NOUN.test(n)) {
    const rest = n.replace(CATEGORY_TOKENS, ' ').replace(/[\s()[\]&+,./–_-]+/g, '');
    if (rest.length === 0) return true;
  }
  return false;
}

/** Folders that never contain films/series. */
export function isJunkFolder(name: string): boolean {
  const n = name.trim();
  // whole-name / collection match only: "Blind Game (2026)" and "Squid Game" are titles, "PC Games" / "GAMES [PART TWO]" are not
  return (
    /^(pc |android |console |computer |kids |racing |strategy )?(games?|softwares?|apps?|applications?)$/i.test(n) ||
    /^games(\s|\[|-|_|$)/i.test(n) ||
    /^(e-?books?|comics?|tutorials?|tutorials? (&|and) training|training|music|audiophile music|drivers?|os|windows|linux|mac ?os|smart ?phone|z?pending|_h5ai|cgi-bin|node_modules|vendor|assets|css|js|wp-content|wp-includes|\.git|icons?|lost\+found|subtitles?|islamic content|pdf|backups?|backup_[\w-]+|emby-server-temp-file|kene backup)$/i.test(n) ||
    /\b(software|e-?books?|firmwares?|firmwear)\b/i.test(n)
  );
}

/** Map folder names / site categories to the app's canonical rows. */
const CATEGORY_RULES: [RegExp, string][] = [
  [/\b(anime)\b/i, 'Anime'],
  [/\b(animation|animated|cartoon|kids|kidz)\b/i, 'Animation'],
  [/\b(documentar(y|ies)|documentry)\b/i, 'Documentary'],
  [/\b(wwe|aew|wrestling|ufc)\b/i, 'Wrestling'],
  [/\b(award|tv shows?|reality)\b/i, 'TV Shows'],
  [/\b(kolkata|bangla|bengali|bangladeshi|indian bangla)\b/i, 'Bangla'],
  [/\b(hindi|bollywood)\b/i, 'Hindi'],
  [/\b(south|tamil|telugu|malayalam|kannada)\b/i, 'South Indian'],
  [/\b(korean|k-?drama)\b/i, 'Korean'],
  [/\b(chinese|japanese|turkish|turkey|indonesian|foreign|other|italy|pakistani|punjabi)\b/i, 'Foreign'],
  [/\b(english|hollywood)\b/i, 'English'],
  [/\b(dual audio|dubbed)\b/i, 'Dual Audio'],
  [/\b(4k|2160p|uhd)\b/i, '4K'],
  [/\b(3d)\b/i, '3D'],
  [/\b(imdb top)\b/i, 'IMDb Top'],
];

export function categorize(...texts: (string | undefined)[]): string[] {
  const out = new Set<string>();
  const joined = texts.filter(Boolean).join(' / ');
  for (const [re, cat] of CATEGORY_RULES) if (re.test(joined)) out.add(cat);
  return [...out];
}

export function looksLikeSeriesContainer(path: string): boolean {
  return path.split('/').some((raw) => {
    const seg = raw.trim();
    if (!seg || /\bmovies?\s+series\b/i.test(seg)) return false;
    return /\b(tv|web)[ &.-]*(series|shows?)\b|\bseries\b|\bserials?\b|\bseason\b|\bk?-?dramas?\b|\bmini[ -]?series\b|\btv\s*shows?\b|\banime & cartoon tv\b/i.test(
      seg,
    );
  });
}
