import { getActiveCoreUnitName } from './brandRuntime';
import { resolveBcp47Locale } from './formatUtils';

// Remove Vietnamese accents for lightning-fast fuzzy & non-accent search
export function stripAccents(str: string): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd')
    .replace(/\u0110/g, 'D')
    .toLowerCase()
    .trim();
}

// Check if a string contains any Vietnamese accented characters (diacritics)
export function hasVietnameseDiacritics(str: string): boolean {
  if (!str) return false;
  return /[\u00c0-\u00c3\u00c8-\u00ca\u00cc-\u00cd\u00d2-\u00d5\u00d9-\u00da\u00dd\u00e0-\u00e3\u00e8-\u00ea\u00ec-\u00ed\u00f2-\u00f5\u00f9-\u00fa\u00fd\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01a0-\u01a1\u01af-\u01b0\u1ea0-\u1ef9]/.test(str);
}

// Normalize Vietnamese string: removes accents, converts non-alphanumeric to spaces, trims duplicate spaces
export function normalizeVietnamese(str: string): string {
  if (!str) return '';
  return stripAccents(str)
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Normalize text for search: removes accents, converts hyphens/separators/non-alphanumeric to spaces, trims duplicate spaces
export function normalizeSearchText(str: string): string {
  if (!str) return '';
  return stripAccents(str)
    .replace(/[-_]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Common gaming acronyms & abbreviations dictionary (Vietnamese & international)
export const GAME_ACRONYM_MAP: Record<string, string[]> = {
  lq: ['lien quan', 'lien quan mobile', 'arena of valor', 'aov'],
  lqmb: ['lien quan mobile', 'lien quan'],
  lqm: ['lien quan mobile', 'lien quan'],
  hsr: ['honkai star rail', 'star rail'],
  hi3: ['honkai impact 3', 'honkai impact 3rd'],
  gi: ['genshin impact', 'genshin'],
  ff: ['free fire', 'garena free fire'],
  ffmax: ['free fire max'],
  vltk: ['vo lam truyen ky'],
  vltkm: ['vo lam truyen ky mobile'],
  vltk1: ['vo lam truyen ky 1'],
  lmht: ['lien minh huyen thoai', 'league of legends', 'lol'],
  lol: ['lien minh huyen thoai', 'league of legends'],
  tft: ['dau truong chan ly', 'teamfight tactics', 'dtcl'],
  dtcl: ['dau truong chan ly', 'teamfight tactics', 'tft'],
  fo4: ['fifa online 4', 'ea sports fc online', 'fc online'],
  fc: ['ea sports fc online', 'fc online', 'fifa online 4'],
  pubg: ['pubg mobile', 'pubg'],
  pubgm: ['pubg mobile'],
  nr: ['ngoc rong online', 'chu be rong', 'ngoc rong'],
  nro: ['ngoc rong online', 'ngoc rong'],
  htd: ['hac tay du chuong cam', 'hac tay du'],
  tlbb: ['thien long bat bo'],
  kt: ['kiem the'],
  ktm: ['kiem the mobile'],
  td: ['tay du'],
  tq: ['tam quoc'],
  op: ['outerplane', 'one piece'],
  bns: ['blade and soul'],
  dnf: ['dungeon and fighter', 'dungeon fighter'],
  zzz: ['zenless zone zero'],
  doors: ['doors roblox', 'doors'],
  ww: ['wuthering waves'],
  mc: ['minecraft'],
  roblox: ['roblox', 'roblox viet nam', 'roblox vng'],
  bf: ['blox fruits', 'roblox blox fruits'],
  blox: ['blox fruits', 'roblox blox fruits', 'roblox'],
  dldl: ['dau la dai luc', 'dau la dai luc hon su doi quyet', 'dau la vng'],
  dla: ['dau la dai luc'],
  bb: ['blade ball'],
  kl: ['king legacy'],
  afk: ['afk journey', 'afk arena'],
  slg: ['chien thuat'],
  tcg: ['the bai'],
  vng: ['vnggames', 'vng'],
  gosu: ['truc tuyen gosu', 'gosu'],
  soha: ['sohagame', 'soha'],
  funtap: ['funtap'],
  gamota: ['gamota'],
  vtc: ['vtc game', 'vtc mobile'],
  garena: ['garena'],
  tg: ['tien gioi', 'tien gioi nhan kiem hop nhat'],
  tgnk: ['tien gioi nhan kiem hop nhat', 'tien gioi nhan kiem'],
  tgnkhn: ['tien gioi nhan kiem hop nhat'],
  nk: ['nhan kiem', 'tien gioi nhan kiem hop nhat'],
  tala: ['ta la hac ngo khong', 'ta la'],
  hnk: ['hac ngo khong', 'ta la hac ngo khong'],
  tlhnk: ['ta la hac ngo khong'],
  vplay: ['vplay'],
  vgp: ['vgp'],
};

export interface GameSearchScoreResult {
  score: number;
  matchType:
    | 'exact_name'
    | 'name_prefix'
    | 'name_word'
    | 'name_sub'
    | 'exact_slug'
    | 'slug_match'
    | 'acronym'
    | 'publisher'
    | 'category'
    | 'description'
    | 'none';
  matchDetail?: string;
}

/**
 * Core Shared Game Search Matcher:
 * Single Source of Truth used across:
 * 1. Autocomplete Dropdown (SearchAutocomplete)
 * 2. Main Game Catalog Grid (App.tsx / dataService.ts)
 * 3. Public API /api/games?search= and /api/games?autocomplete=1 (functions/api/games.ts)
 */
export function matchGameSearch(
  game: {
    name?: string | null;
    slug?: string | null;
    publisher?: string | null;
    category?: string | null;
    description?: string | null;
  },
  searchQuery: string
): boolean {
  if (!searchQuery || !searchQuery.trim()) return true;

  const rawQuery = searchQuery.trim().toLowerCase();
  const queryNorm = normalizeSearchText(rawQuery);
  if (!queryNorm) return true;

  const rawName = (game.name || '').trim().toLowerCase();
  const rawSlug = (game.slug || '').trim().toLowerCase();
  const rawPublisher = (game.publisher || '').trim().toLowerCase();

  // If query contains explicit Vietnamese diacritics:
  // MUST match with diacritics respected; conflicting diacritics must NOT match.
  if (hasVietnameseDiacritics(rawQuery)) {
    const cleanRawQ = rawQuery.replace(/[-_]+/g, ' ');
    const cleanRawName = rawName.replace(/[-_]+/g, ' ');
    const cleanRawSlug = rawSlug.replace(/[-_]+/g, ' ');
    const cleanRawPub = rawPublisher.replace(/[-_]+/g, ' ');

    if (
      cleanRawName.includes(cleanRawQ) ||
      cleanRawSlug.includes(cleanRawQ) ||
      cleanRawPub.includes(cleanRawQ)
    ) {
      return true;
    }

    // Also check token-by-token if all accented words match
    const qTokens = cleanRawQ.split(/\s+/).filter(Boolean);
    if (qTokens.length > 1) {
      const nameTokens = cleanRawName.split(/\s+/).filter(Boolean);
      const allTokensInName = qTokens.every(
        (qTok) => nameTokens.some((nTok) => nTok.startsWith(qTok) || nTok === qTok)
      );
      if (allTokensInName) return true;
    }

    return false;
  }

  // If query has NO diacritics (e.g. 'thuc than ky', 'ky tich tro lai', 'genshin', 'thuc-than-ky'):
  // Compare normalized versions (diacritics stripped, hyphens and spaces equivalent)
  const nameNorm = normalizeSearchText(game.name || '');
  const slugNorm = normalizeSearchText(game.slug || '');
  const pubNorm = normalizeSearchText(game.publisher || '');

  // 1. Exact match
  if (nameNorm === queryNorm || slugNorm === queryNorm) return true;

  // 2. Substring match
  if (nameNorm.includes(queryNorm) || slugNorm.includes(queryNorm) || pubNorm.includes(queryNorm)) {
    return true;
  }

  // 3. Compact text match (spaces stripped: e.g. 'thucthanky' matches 'thuc than ky')
  const qCompact = queryNorm.replace(/\s+/g, '');
  if (qCompact.length >= 3) {
    const nameCompact = nameNorm.replace(/\s+/g, '');
    const slugCompact = slugNorm.replace(/\s+/g, '');
    if (nameCompact.includes(qCompact) || slugCompact.includes(qCompact)) {
      return true;
    }
  }

  // 4. Token-by-token all-words match
  const qWords = queryNorm.split(/\s+/).filter(Boolean);
  if (qWords.length > 1) {
    const nameWords = nameNorm.split(/\s+/).filter(Boolean);
    const allWordsPresent = qWords.every(
      (qw) => nameWords.some((nw) => nw.startsWith(qw) || nw === qw)
    );
    if (allWordsPresent) return true;
  }

  // 5. Gaming Acronym / Initials match (e.g. "lq", "vltk", "hsr", "htd")
  if (qCompact.length >= 2 && qCompact.length <= 6) {
    const mapped = GAME_ACRONYM_MAP[qCompact];
    if (mapped) {
      for (const phrase of mapped) {
        const normPhrase = normalizeSearchText(phrase);
        if (nameNorm.includes(normPhrase) || slugNorm.includes(normPhrase)) {
          return true;
        }
      }
    }
    const initials = nameNorm.split(/\s+/).filter(Boolean).map((w) => w[0]).join('');
    if (initials === qCompact || initials.startsWith(qCompact)) {
      return true;
    }
  }

  return false;
}

/**
 * Intelligent game search scoring & relevance engine:
 * Ranks games so that direct name matches appear first, followed by prefixes,
 * acronyms, word-matches, publisher matches, and lastly category/description matches.
 */
export function calculateGameSearchScore(
  game: {
    name?: string | null;
    slug?: string | null;
    publisher?: string | null;
    category?: string | null;
    description?: string | null;
    is_hot?: boolean | number;
    is_featured?: boolean | number;
    codes_count?: number;
  },
  searchQuery: string
): GameSearchScoreResult {
  if (!searchQuery || !searchQuery.trim()) {
    return { score: 0, matchType: 'none' };
  }

  const rawQuery = searchQuery.trim().toLowerCase();
  const queryNorm = normalizeSearchText(rawQuery);
  const queryCompact = queryNorm.replace(/\s+/g, '');
  if (!queryNorm && !queryCompact) return { score: 0, matchType: 'none' };

  const nameRaw = (game.name || '').trim().toLowerCase();
  const nameNorm = normalizeSearchText(game.name || '');
  const nameCompact = nameNorm.replace(/\s+/g, '');

  const slugRaw = (game.slug || '').trim().toLowerCase();
  const slugNorm = normalizeSearchText(slugRaw);
  const slugCompact = slugNorm.replace(/[\s-]+/g, '');

  const publisherRaw = (game.publisher || '').trim().toLowerCase();
  const publisherNorm = normalizeSearchText(game.publisher || '');

  const categoryRaw = (game.category || '').trim().toLowerCase();
  const categoryNorm = normalizeSearchText(game.category || '');

  // Guard: If query contains explicit Vietnamese diacritics, verify accented compatibility
  // so distinct diacritics do not falsely match each other.
  if (hasVietnameseDiacritics(rawQuery)) {
    const cleanRawQ = rawQuery.replace(/[-_]+/g, ' ');
    const cleanRawName = nameRaw.replace(/[-_]+/g, ' ');
    const cleanRawSlug = slugRaw.replace(/[-_]+/g, ' ');
    const cleanRawPub = publisherRaw.replace(/[-_]+/g, ' ');

    let hasAccentedMatch = false;
    if (cleanRawName === cleanRawQ) {
      hasAccentedMatch = true;
    } else if (cleanRawName.startsWith(cleanRawQ)) {
      hasAccentedMatch = true;
    } else if (cleanRawName.includes(cleanRawQ) || cleanRawSlug.includes(cleanRawQ) || cleanRawPub.includes(cleanRawQ)) {
      hasAccentedMatch = true;
    } else {
      const qTokens = cleanRawQ.split(/\s+/).filter(Boolean);
      if (qTokens.length > 1) {
        const nameTokens = cleanRawName.split(/\s+/).filter(Boolean);
        if (qTokens.every((qTok) => nameTokens.some((nTok) => nTok.startsWith(qTok) || nTok === qTok))) {
          hasAccentedMatch = true;
        }
      }
    }

    if (!hasAccentedMatch) {
      return { score: 0, matchType: 'none' };
    }
  }

  let score = 0;
  let matchType: GameSearchScoreResult['matchType'] = 'none';
  let matchDetail = '';

  const qTokens = queryNorm.split(/\s+/).filter(Boolean);
  const wordsInName = nameNorm.split(/[\s\-:_]+/).filter(Boolean);
  const wordsInSlug = slugNorm.split(/[\s\-:_]+/).filter(Boolean);
  const allGameWords = Array.from(new Set([...wordsInName, ...wordsInSlug]));

  // Check how many query tokens match words or word prefixes in game name/slug
  let matchedTokensCount = 0;
  for (const tok of qTokens) {
    if (allGameWords.some((w) => w === tok || w.startsWith(tok))) {
      matchedTokensCount++;
    }
  }

  // 1. Exact match with game name or slug (Highest Tier 0)
  if (nameRaw === rawQuery || nameNorm === queryNorm || nameCompact === queryCompact) {
    score = 120000;
    matchType = 'exact_name';
  } else if (slugRaw === rawQuery || slugNorm === queryNorm || slugCompact === queryCompact) {
    score = 115000;
    matchType = 'exact_slug';
  }
  // 2. PRIORITY 1: Game name or slug starts with the exact typed phrase (Prefix Match)
  // Example: typing "Sword x" matches "Sword x Staff"
  else if (
    nameNorm.startsWith(queryNorm) ||
    nameRaw.startsWith(rawQuery) ||
    slugNorm.startsWith(queryNorm) ||
    (queryCompact.length >= 3 && (nameCompact.startsWith(queryCompact) || slugCompact.startsWith(queryCompact)))
  ) {
    score = 100000;
    matchType = 'name_prefix';
  }
  // 3. PRIORITY 2: Game name contains ALL typed words (order-independent, prefix-capable on final token)
  // Example: typing "Sword x" matches a title containing "Sword" and a word starting with "x"
  else if (qTokens.length > 0 && matchedTokensCount === qTokens.length) {
    score = 50000 + (nameNorm.includes(queryNorm) ? 5000 : 0);
    matchType = 'name_word';
  }
  // 4. Gaming Acronym / Abbreviation Match (e.g. "lq", "vltk", "bf", "dldl", "ff", "hsr", "htd")
  else if (queryCompact.length >= 2 && queryCompact.length <= 6) {
    const mapped = GAME_ACRONYM_MAP[queryCompact];
    if (mapped) {
      for (const phrase of mapped) {
        const normPhrase = normalizeVietnamese(phrase);
        if (nameNorm.includes(normPhrase) || slugNorm.includes(normPhrase)) {
          score = 38000;
          matchType = 'acronym';
          break;
        }
      }
    }
    if (score === 0) {
      const initials = nameNorm.split(/[\s\-:_]+/).filter(Boolean).map((w) => w[0]).join('');
      if (initials === queryCompact) {
        score = 35000;
        matchType = 'acronym';
      } else if (initials.startsWith(queryCompact)) {
        score = 30000;
        matchType = 'acronym';
      }
    }
  }
  // 5. PRIORITY 3: Game name contains AT LEAST ONE typed word
  else if (matchedTokensCount > 0) {
    score = 10000 + (matchedTokensCount * 1000);
    matchType = 'name_word';
  }
  // 6. Name contains full query substring (if not already caught above)
  else if (queryNorm.length >= 3 && (nameNorm.includes(queryNorm) || slugNorm.includes(queryNorm))) {
    score = 8000;
    matchType = 'name_sub';
  }
  // 7. Publisher match (Secondary fallback)
  else if (publisherNorm && (publisherRaw === rawQuery || publisherNorm === queryNorm || publisherNorm.startsWith(queryNorm) || publisherNorm.includes(queryNorm))) {
    score = 3000;
    matchType = 'publisher';
    matchDetail = `Publisher: ${game.publisher}`;
  }
  // 8. Category match
  else if (categoryNorm && (categoryRaw === rawQuery || categoryNorm === queryNorm || categoryNorm.includes(queryNorm))) {
    score = 1500;
    matchType = 'category';
    matchDetail = `Category: ${game.category}`;
  }

  // Quality bonuses & tie-breaking:
  // Within the same priority tier, games with more codes rank higher; HOT flag breaks ties.
  if (score > 0) {
    const codesCount = Number(
      game.codes_count ||
      (game as any).total_codes_count ||
      (game as any).active_codes_count ||
      0
    );
    const isHot = Boolean(game.is_hot);
    score += (codesCount * 10) + (isHot ? 5 : 0);
  }

  return { score, matchType, matchDetail };
}

/**
 * Split text into chunks highlighting matches for clean React rendering
 */
export function splitMatchHighlight(
  text: string,
  query: string
): Array<{ text: string; isMatch: boolean }> {
  if (!text || !query || !query.trim()) {
    return [{ text: text || '', isMatch: false }];
  }
  const cleanQ = query.trim();
  const qNorm = stripAccents(cleanQ);
  if (!qNorm) return [{ text, isMatch: false }];

  const textNorm = stripAccents(text);
  const idx = textNorm.indexOf(qNorm);
  if (idx === -1) {
    return [{ text, isMatch: false }];
  }

  const parts: Array<{ text: string; isMatch: boolean }> = [];
  let lastIdx = 0;
  let searchFrom = 0;

  while (searchFrom < text.length) {
    const curIdx = textNorm.indexOf(qNorm, searchFrom);
    if (curIdx === -1) break;

    if (curIdx > lastIdx) {
      parts.push({ text: text.slice(lastIdx, curIdx), isMatch: false });
    }
    const matchLen = Math.min(cleanQ.length, text.length - curIdx);
    parts.push({ text: text.slice(curIdx, curIdx + matchLen), isMatch: true });
    lastIdx = curIdx + matchLen;
    searchFrom = lastIdx;
  }

  if (lastIdx < text.length) {
    parts.push({ text: text.slice(lastIdx), isMatch: false });
  }

  return parts;
}


/**
 * Smart Vietnamese search matcher that handles:
 * 1. Diacritic-insensitive matching (with & without accents, e.g. matching title to slug)
 * 2. Dash/separator matching (e.g. "hac tay du" matches "hac-tay-du", "genshin impact" matches "genshin-impact")
 * 3. Multi-word search tokenization (all keyword words present in target fields)
 * 4. Acronyms & gaming abbreviations (e.g. "HSR" -> "Honkai: Star Rail", "LQ" -> "Lien Quan Mobile")
 * 5. Initials matching (leading letters of each word)
 */
export function smartVietnameseMatch(
  targets: (string | number | null | undefined) | (string | number | null | undefined)[],
  searchQuery: string
): boolean {
  if (!searchQuery || !searchQuery.trim()) return true;

  const rawQuery = searchQuery.trim();
  const queryNorm = normalizeVietnamese(rawQuery);
  if (!queryNorm) return true;

  const targetArr = Array.isArray(targets) ? targets : [targets];
  const validStrings = targetArr
    .filter((t) => t !== null && t !== undefined && t !== '')
    .map((t) => String(t));

  if (validStrings.length === 0) return false;

  // 1. Direct raw check
  const rawQueryLower = rawQuery.toLowerCase();
  for (const raw of validStrings) {
    if (raw.toLowerCase().includes(rawQueryLower)) return true;
  }

  // 2. Normalized full text check
  const targetNorm = validStrings.map((s) => normalizeVietnamese(s)).join(' ');
  if (targetNorm.includes(queryNorm)) return true;

  // 3. Compact text check (no spaces, dashes, or symbols)
  const targetCompact = targetNorm.replace(/\s+/g, '');
  const queryCompact = queryNorm.replace(/\s+/g, '');
  if (targetCompact.includes(queryCompact)) return true;

  // 4. Multi-token / All words match check (requires whole words or word prefixes to prevent false positive substrings)
  const queryTokens = queryNorm.split(/\s+/).filter(Boolean);
  if (queryTokens.length > 1) {
    const targetWords = targetNorm.split(/\s+/).filter(Boolean);
    const targetWordSet = new Set(targetWords);
    const allTokensMatch = queryTokens.every(
      (tok) => targetWordSet.has(tok) || targetWords.some((tw) => tw.startsWith(tok))
    );
    if (allTokensMatch) return true;
  }

  // 5. Gaming Acronym / Abbreviation Match check
  if (queryCompact.length >= 2 && queryCompact.length <= 6) {
    // Check known gaming acronym map
    const mappedPhrases = GAME_ACRONYM_MAP[queryCompact];
    if (mappedPhrases) {
      for (const phrase of mappedPhrases) {
        const normPhrase = normalizeVietnamese(phrase);
        const compPhrase = normPhrase.replace(/\s+/g, '');
        if (targetNorm.includes(normPhrase) || targetCompact.includes(compPhrase)) {
          return true;
        }
      }
    }

    // Check initials of target words (exact match or prefix match on whole initials)
    const targetWords = targetNorm.split(/\s+/).filter(Boolean);
    const targetInitials = targetWords.map((w) => w[0]).join('');
    if (targetInitials === queryCompact || targetInitials.startsWith(queryCompact)) return true;
  }

  return false;
}

type SupportedFormatLang = 'vi' | 'en' | 'zh' | 'lo' | 'th' | 'ru';

const SUPPORTED_FORMAT_LANGS = new Set<SupportedFormatLang>(['vi', 'en', 'zh', 'lo', 'th', 'ru']);

// Compact pure 6-locale time table (kept React/JSON-free because functions/api/games.ts imports textUtils.ts)
const rtfViSafe = (() => {
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.RelativeTimeFormat === 'function') {
      return new Intl.RelativeTimeFormat('vi', { numeric: 'auto' });
    }
  } catch {}
  return null;
})();

const COMMON_TIME_LABELS: Record<
  SupportedFormatLang,
  {
    justNow: string;
    secondsAgo: (n: number) => string;
    minutesAgo: (n: number) => string;
    hoursAgo: (n: number) => string;
    yesterday: string;
    daysAgo: (n: number) => string;
    recent: string;
    recently: string;
  }
> = {
  vi: {
    justNow: rtfViSafe ? rtfViSafe.format(0, 'second') : 'Just now',
    secondsAgo: (n) => (rtfViSafe ? rtfViSafe.format(-n, 'second') : `${n}s ago`),
    minutesAgo: (n) => (rtfViSafe ? rtfViSafe.format(-n, 'minute') : `${n}m ago`),
    hoursAgo: (n) => (rtfViSafe ? rtfViSafe.format(-n, 'hour') : `${n}h ago`),
    yesterday: rtfViSafe ? rtfViSafe.format(-1, 'day') : 'Yesterday',
    daysAgo: (n) => (rtfViSafe ? rtfViSafe.format(-n, 'day') : `${n}d ago`),
    recent: rtfViSafe ? rtfViSafe.format(0, 'day') : 'Recent',
    recently: rtfViSafe ? rtfViSafe.format(0, 'second') : 'Recently',
  },
  en: {
    justNow: 'Just now',
    secondsAgo: (n) => `${n}s ago`,
    minutesAgo: (n) => `${n}m ago`,
    hoursAgo: (n) => `${n}h ago`,
    yesterday: 'Yesterday',
    daysAgo: (n) => `${n}d ago`,
    recent: 'Recent',
    recently: 'Recently',
  },
  zh: {
    justNow: '刚刚',
    secondsAgo: (n) => `${n}秒前`,
    minutesAgo: (n) => `${n}分钟前`,
    hoursAgo: (n) => `${n}小时前`,
    yesterday: '昨天',
    daysAgo: (n) => `${n}天前`,
    recent: '最近',
    recently: '最近',
  },
  lo: {
    justNow: 'ຫາກໍ',
    secondsAgo: (n) => `${n} ວິນາທີກ່ອນ`,
    minutesAgo: (n) => `${n} ນາທີກ່ອນ`,
    hoursAgo: (n) => `${n} ຊົ່ວໂມງກ່ອນ`,
    yesterday: 'ມື້ວານນີ້',
    daysAgo: (n) => `${n} ມື້ກ່ອນ`,
    recent: 'ເມື່ອບໍ່ດົນມານີ້',
    recently: 'ເມື່ອບໍ່ດົນມານີ້',
  },
  th: {
    justNow: 'เมื่อสักครู่',
    secondsAgo: (n) => `${n} วินาทีที่แล้ว`,
    minutesAgo: (n) => `${n} นาทีที่แล้ว`,
    hoursAgo: (n) => `${n} ชั่วโมงที่แล้ว`,
    yesterday: 'เมื่อวาน',
    daysAgo: (n) => `${n} วันที่แล้ว`,
    recent: 'ล่าสุด',
    recently: 'เมื่อเร็วๆ นี้',
  },
  ru: {
    justNow: 'Только что',
    secondsAgo: (n) => `${n} сек. назад`,
    minutesAgo: (n) => `${n} мин. назад`,
    hoursAgo: (n) => `${n} ч. назад`,
    yesterday: 'Вчера',
    daysAgo: (n) => `${n} дн. назад`,
    recent: 'Недавно',
    recently: 'Недавно',
  },
};

function normalizeFormatLang(raw?: string | null): SupportedFormatLang | null {
  if (!raw) return null;
  const base = String(raw).trim().toLowerCase().split(/[-_]/)[0] as SupportedFormatLang;
  return SUPPORTED_FORMAT_LANGS.has(base) ? base : null;
}

// Helper to detect active language across 6 locales for formatting utilities
function resolveCurrentFormatLang(language?: string): SupportedFormatLang {
  const explicit = normalizeFormatLang(language);
  if (explicit) return explicit;
  if (typeof document !== 'undefined' && document.documentElement.lang) {
    const docLang = normalizeFormatLang(document.documentElement.lang);
    if (docLang) return docLang;
  }
  if (typeof window !== 'undefined') {
    const m = /^\/(en|zh|lo|th|ru)(?:\/|$)/i.exec(window.location.pathname || '');
    if (m) {
      const pathLang = normalizeFormatLang(m[1]);
      if (pathLang) return pathLang;
    }
  }
  return 'vi';
}

// Format VND currency across locales: "20.000 \u0111" (vi) vs "20,000 VND" (en/zh/lo/th/ru via BCP-47)
export function formatCurrencyVND(amount: number, language?: string): string {
  const lang = resolveCurrentFormatLang(language);
  const val = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  const bcp47 = resolveBcp47Locale(lang);
  if (lang !== 'vi') {
    const formatted = new Intl.NumberFormat(bcp47, { maximumFractionDigits: 0 }).format(val);
    return `${formatted} VND`;
  }
  const formatted = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(val);
  return `${formatted} \u0111`;
}

// Format Core Currency (1 VND = 1 Core/Custom Unit) synced with Admin Brand Identity unit label
export function formatCore(amount: number, language?: string): string {
  const lang = resolveCurrentFormatLang(language);
  const val = typeof amount === 'number' && !isNaN(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat(resolveBcp47Locale(lang), {
    maximumFractionDigits: 0,
  }).format(val);
  return `${formatted} ${getActiveCoreUnitName()}`;
}

// Format Dual Display: e.g. "50.000 Core (50.000 \u0111)" vs "50,000 Core (50,000 VND)"
export function formatPriceDual(amount: number, language?: string): string {
  const core = formatCore(amount, language);
  const vnd = formatCurrencyVND(amount, language);
  return `${core} (${vnd})`;
}

// Format relative date across all 6 locales
export function formatRelativeDate(dateStr?: string | null, language?: string): string {
  const lang = resolveCurrentFormatLang(language);
  const labels = COMMON_TIME_LABELS[lang];
  if (!dateStr) return labels.recent;
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    if (lang !== 'vi') {
      return d.toLocaleDateString(resolveBcp47Locale(lang), {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
    }
    return d.toLocaleDateString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    return String(dateStr || labels.recent);
  }
}

// Safe full datetime format: "14:30:25 - 30/09/2026" (vi) vs localized BCP-47 "(GMT+7)" (en/zh/lo/th/ru)
export function formatFullDateTime(dateStr?: string | number | null, language?: string): string {
  const lang = resolveCurrentFormatLang(language);
  if (!dateStr) return '—';
  try {
    let cleanStr = String(dateStr).trim();
    if (/^\d{10,13}$/.test(cleanStr)) {
      const num = Number(cleanStr);
      cleanStr = new Date(num < 10000000000 ? num * 1000 : num).toISOString();
    } else if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(cleanStr)) {
      cleanStr = cleanStr.replace(' ', 'T') + 'Z';
    }
    const d = new Date(cleanStr);
    if (isNaN(d.getTime())) return String(dateStr);

    if (lang !== 'vi') {
      return (
        new Intl.DateTimeFormat(resolveBcp47Locale(lang), {
          timeZone: 'Asia/Ho_Chi_Minh',
          month: 'short',
          day: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: lang === 'en',
        }).format(d) + ' (GMT+7)'
      );
    }

    const pad = (n: number) => String(n).padStart(2, '0');
    const hours = pad(d.getHours());
    const minutes = pad(d.getMinutes());
    const seconds = pad(d.getSeconds());
    const day = pad(d.getDate());
    const month = pad(d.getMonth() + 1);
    const year = d.getFullYear();
    return `${hours}:${minutes}:${seconds} - ${day}/${month}/${year}`;
  } catch {
    return String(dateStr || '—');
  }
}

// Relative time formatting for all 6 locales
export function formatTimeAgo(dateStr?: string | number | null, language?: string): string {
  const lang = resolveCurrentFormatLang(language);
  const labels = COMMON_TIME_LABELS[lang];
  if (!dateStr) return labels.justNow;
  try {
    let cleanStr = String(dateStr).trim();
    if (/^\d{10,13}$/.test(cleanStr)) {
      const num = Number(cleanStr);
      cleanStr = new Date(num < 10000000000 ? num * 1000 : num).toISOString();
    }
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(cleanStr)) {
      cleanStr = cleanStr.replace(' ', 'T') + 'Z';
    }
    const d = new Date(cleanStr);
    if (isNaN(d.getTime())) return String(dateStr);

    const now = Date.now();
    const diffSec = Math.floor((now - d.getTime()) / 1000);

    if (diffSec < 30) return labels.justNow;
    if (diffSec < 60) return labels.secondsAgo(diffSec);
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return labels.minutesAgo(diffMin);
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return labels.hoursAgo(diffHour);
    const diffDay = Math.floor(diffHour / 24);
    if (diffDay === 1) return labels.yesterday;
    if (diffDay < 7) return labels.daysAgo(diffDay);

    if (lang !== 'vi') {
      return d.toLocaleDateString(resolveBcp47Locale(lang), {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    }
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  } catch {
    return labels.recently;
  }
}

