import type { PendingCrawlerGame } from '../../types/adminTypes';


export interface PendingCrawlerCode {
  id: string;
  gameId: string;
  gameSlug: string;
  gameName: string;
  code: string;
  rewards: string;
  sourceUrl?: string;
  sourceType: string;
  sourceName?: string;
  score: number;
  tier: number;
  tierLabel: string;
  reasons: string[];
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  expiresAt?: string;
  createdAt: string;
  extractionMethod?: string;
  crossCheckCount?: number;
  crossCheckSources?: string[];
  scoreReasons?: string[];
  isConflicted?: boolean;
  conflictNote?: string;
  isStaleSource?: boolean;
}

// CrawlerSource imported from types/game

export interface CrawlerLog {
  id: string;
  timestamp: string;
  sourcesCount: number;
  codesScanned: number;
  duplicatesCount: number;
  autoApprovedCount: number;
  pendingAddedCount: number;
  summary: string;
  autoCodes?: string[];
}

export const JUNK_WORDS_SET = new Set([
  // The culprits and common false positives from game guides
  'HELPER', 'ALREADY', 'MEANS', 'WITHOUT', 'SYSTEM', 'WARRIOR', 'FEATURE', 'FEATURES',
  'ACCOUNT', 'OPTION', 'OPTIONS', 'CHOOSE', 'SELECT', 'CREATE', 'SETTING', 'SETTINGS',
  'REQUIRE', 'REQUIRES', 'FOLLOW', 'MESSAGE', 'COMMENT', 'ANSWER', 'ANSWERS', 'QUESTION', 'QUESTIONS',
  'DETAIL', 'DETAILS', 'DESCRIPTION', 'NOTE', 'NOTES', 'NOTICE', 'IMPORTANT', 'SUMMARY',
  'GENERAL', 'DEFAULT', 'NORMAL', 'CUSTOM', 'STANDARD', 'SIMPLE', 'ADVANCED', 'CLIENT',
  'DOWNLOAD', 'INSTALL', 'UPGRADE', 'RESULT', 'RESULTS', 'METHOD', 'METHODS', 'TARGET',
  'SOURCE', 'SOURCES', 'ACTION', 'ACTIONS', 'EFFECT', 'EFFECTS', 'AMOUNT', 'CHANGE', 'CHANCE',
  'DAMAGE', 'ATTACK', 'DEFENSE', 'HEALTH', 'ENERGY', 'SPIRIT', 'POWER', 'FORCE', 'SPEED',
  'RANGE', 'SKILL', 'SKILLS', 'TALENT', 'TALENTS', 'MAGIC', 'WEAPON', 'WEAPONS', 'ARMOR',
  'SHIELD', 'POTION', 'SCROLL', 'RECIPE', 'INVENTORY', 'STORAGE', 'MARKET', 'AUCTION',
  'TRADE', 'GUILD', 'PARTY', 'FRIEND', 'FRIENDS', 'ENEMY', 'ENEMIES', 'DUNGEON', 'DUNGEONS',
  'SEASON', 'SEASONS', 'RANK', 'RANKS', 'TIER', 'TIERS', 'SCORE', 'SCORES', 'COIN', 'COINS',
  'GOLD', 'SILVER', 'COPPER', 'DIAMOND', 'RUBY', 'SAPPHIRE', 'EMERALD', 'PEARL', 'CRYSTAL',
  'STONE', 'METAL', 'WOOD', 'HERB', 'LEATHER', 'CLOTH', 'WATER', 'FIRE', 'EARTH', 'WIND',
  'LIGHT', 'DARK', 'SHADOW', 'HOLY', 'CHAOS', 'ORDER', 'SPACE', 'TIME', 'DEATH', 'LIFE',
  'NATURE', 'BEAST', 'BEASTS', 'DRAGON', 'DRAGONS', 'DEMON', 'DEMONS', 'ANGEL', 'ANGELS',
  'HUMAN', 'HUMANS', 'UNDEAD', 'ELEMENTAL', 'MECHANICAL', 'GIANT', 'TITAN', 'LORD', 'KING',
  'QUEEN', 'PRINCE', 'PRINCESS', 'KNIGHT', 'KNIGHTS', 'MAGE', 'PRIEST', 'ROGUE', 'HUNTER',
  'WARLOCK', 'PALADIN', 'SHAMAN', 'DRUID', 'MONK', 'BARD', 'ASSASSIN', 'ARCHER', 'NINJA', 'SAMURAI',
  'CHECKLIST', 'EXCHANGE', 'REVIEW', 'REVIEWING', 'READING', 'BELIEVE', 'SOMEBODY', 'BESIDE',
  'REDEEMING', 'REDEEMED', 'TRIED', 'FLAGGED', 'UNUSED', 'EXPIRED', 'EXPIRES', 'ACTIVE',
  'INACTIVE', 'UNLOCKED', 'LOCKED', 'COMING', 'SOON', 'TOOLS', 'TOOL', 'SEARCH', 'SEARCHING',

  // UI Actions & Prepositions (English)
  'TYPE', 'BELOW', 'OFFERS', 'OFFER', 'FROM', 'WITH', 'WITHIN', 'WILL', 'MIGHT', 'WORKS', 'WORKING', 'WORK',
  'DROPS', 'DROP', 'THAT', 'BEFORE', 'AFTER', 'ADDED', 'HERE', 'THERE', 'WHERE', 'WHEN',
  'WHAT', 'WHICH', 'SOME', 'MANY', 'MORE', 'LESS', 'CLICK', 'PRESS', 'ENTER', 'SUBMIT', 'CHECK',
  'SHARE', 'SUBSCRIBE', 'JOIN', 'DISCORD', 'SERVER', 'CHANNEL', 'ADMIN', 'MODERATOR', 'PLAYER', 'PLAYERS',
  'ONLINE', 'OFFLINE', 'STATUS', 'VERSION', 'UPDATE', 'UPDATED', 'PATCH', 'GUIDE', 'GUIDES', 'TRICKS',
  'TIPS', 'LIST', 'CODES', 'CODE', 'VALID', 'INVALID', 'REDEEM',
  'REWARDS', 'REWARD', 'FREE', 'ITEM', 'ITEMS', 'GIFT', 'GIFTS', 'GIFTCODE', 'GIFTCODES', 'PROMO', 'PROMOCODE',
  'PROMOCODES', 'EVENT', 'EVENTS', 'NEWS', 'ARTICLE', 'POST', 'POSTS', 'PAGE', 'PAGES', 'HOME', 'ABOUT',
  'CONTACT', 'TERMS', 'PRIVACY', 'POLICY', 'LOGIN', 'LOGOUT', 'SIGNUP', 'REGISTER', 'PASSWORD',
  'EMAIL', 'DEVICE', 'ANDROID', 'IPHONE', 'IPAD', 'MOBILE', 'TABLET', 'DESKTOP', 'BROWSER', 'WEBSITE', 'STORE',
  'SHOP', 'BUY', 'SELL', 'PRICE', 'COST', 'MONEY', 'CASH', 'GEM', 'GEMS', 'TOKEN', 'TOKENS',
  'POINT', 'POINTS', 'LEVEL', 'STAGE', 'WORLD', 'ZONE', 'QUEST', 'MISSION', 'HERO', 'HEROES', 'CHAMPION',
  'BOSS', 'RAID', 'BATTLE', 'ARENA', 'PVP', 'PVE', 'GAME', 'GAMES', 'GAMING', 'GAMER', 'GAMERS', 'ROBUX',
  'OBBY', 'ZOMBIE', 'ZOMBIES', 'DIGIT', 'NUMBER', 'CHARS', 'CHARACTER', 'LETTER', 'CASE', 'UPPER', 'LOWER',
  'TEXT', 'STRING', 'VALUE', 'INPUT', 'OUTPUT', 'ERROR', 'SUCCESS', 'WARNING', 'INFO', 'IN-GAME', 'INGAME',
  'COUPON', 'CLAIM', 'CLAIMED', 'VERIFIED', 'STEPS', 'HOWTO', 'TITLE', 'TABLE', 'HEADER',
  'FOOTER', 'BANNER', 'IMAGE', 'COVER', 'THUMB', 'VIDEO', 'WATCH', 'STREAM', 'TOTAL', 'COUNT',
  'MONTH', 'YEAR', 'DAILY', 'WEEKLY', 'MONTHLY', 'NEWEST', 'LATEST', 'OLDEST', 'RANDOM',

  // UI Actions & Common Words (Vietnamese)
  'THEO', 'NGAY', 'TRONG', 'NGOAI', 'TREN', 'DUOI', 'TRUOC', 'SAU', 'GIUA', 'DANG', 'CHON', 'NHAP', 'XUAT',
  'NHAN', 'TANG', 'THUONG', 'PHAN', 'QUA', 'CHOI', 'TAI', 'CAI', 'DAT', 'HUONG', 'DAN', 'CHI', 'TIET',
  'TIN', 'TUC', 'SU', 'KIEN', 'CAP', 'NHAT', 'MOI', 'CU', 'HET', 'HAN', 'CON', 'DUNG', 'DUOC', 'KHONG',
  'GAMOTA', 'GARENA', 'VNG', 'VNGGAMES', 'SOHAGAME', 'SOHA', 'FUNTAP', 'GOSU', 'VTCMOBILE', 'VTCGAME',
  'VTC', 'DZOGAME', 'APPOTA', 'ACEGAME', 'VGP', 'KPLAY', 'VPLAY', 'DIGIGAMES', 'GZONE', 'JOYGAMES'
]);

export function isJunkCrawlerCode(item: PendingCrawlerCode): boolean {
  if (!item || !item.code) return true;
  const raw = String(item.code).trim();
  const c = raw.toUpperCase().replace(/^[^A-Z0-9_-]+|[^A-Z0-9_-]+$/g, '');
  if (c.length < 4 || c.length > 28) return true;
  if (/^\d+$/.test(c)) return true;
  if (JUNK_WORDS_SET.has(c)) return true;
  if (item.gameId === 'unknown-game' || item.gameSlug === 'unknown-game') return true;

  // Nếu chuỗi gốc là chữ thường hoàn toàn và không có số: là chữ trong đoạn văn
  if (/^[a-z]+$/.test(raw) && !/\d/.test(c)) return true;

  // Kiểm tra mã thuần chữ cái (không có chữ số)
  const isAllLetters = !/\d/.test(c);
  if (isAllLetters) {
    const hasPrefix = /^(VIP|SVIP|CODE|GIFT|TANTHU|TRIAN|FREE|NEW|HOT|PROMO|KAME|HAPPY|WELCOME|DISCORD|FB|LUCKY|REWARD|LAUNCH|RELEASE|SPECIAL|SUMMER|WINTER|SPRING|AUTUMN|XMAS|CHRISTMAS|HALLOWEEN|ANNIVERSARY|UPDATE|OPEN|BETA|ALPHA)/i.test(c);
    const hasDelimiter = (c.includes('-') || c.includes('_')) && c.length >= 7;

    // Nếu không có số, không có tiền tố code và không có dấu phân cách -> Rác 100%
    if (!hasPrefix && !hasDelimiter) return true;

    // Hậu tố ngữ pháp tiếng Anh thông dụng
    if (/(?:TION|SION|MENT|NESS|ABLE|IBLE|LESS|FULLY|FULL|INGS|ING|ED|EST|IST|ISM|ITY|SHIP|HOOD|WARD|WISE|ERS|ORS|ER|OR|LY|OUS|IVE|ANCE|ENCE)$/i.test(c) && !hasPrefix) {
      return true;
    }
  }
  return false;
}

export const getCrawlerSourceInfo = (
  item: { sourceUrl?: string; sourceName?: string; sourceType?: string },
  otherLabel = 'Other'
) => {
  const url = (item.sourceUrl || '').toLowerCase();
  const name = (item.sourceName || '').toLowerCase();

  if (url.includes('codemoi.net') || name.includes('codemoi')) {
    return { key: 'codemoi.net', label: 'CodeMoi (codemoi.net)' };
  }
  if (url.includes('tryhardguides.com') || name.includes('try hard guides')) {
    return { key: 'tryhardguides.com', label: 'Try Hard Guides' };
  }
  if (url.includes('pockettactics.com') || name.includes('pocket tactics')) {
    return { key: 'pockettactics.com', label: 'Pocket Tactics' };
  }
  if (url.includes('gamerpower.com') || name.includes('gamerpower')) {
    return { key: 'gamerpower.com', label: 'GamerPower' };
  }
  if (url.includes('sforum.vn') || name.includes('sforum')) {
    return { key: 'sforum.vn', label: 'Sforum' };
  }
  if (url.includes('ldplayer.net') || name.includes('ldplayer')) {
    return { key: 'ldplayer.net', label: 'LDPlayer' };
  }
  if (url.includes('facebook.com') || name.includes('facebook') || item.sourceType === 'official_fb') {
    return { key: 'facebook.com', label: 'Facebook Fanpage' };
  }
  if (url.includes('discord.com') || url.includes('discord.gg') || item.sourceType === 'community_discord') {
    return { key: 'discord.com', label: 'Discord Community' };
  }

  if (url) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.replace(/^www\./, '');
      if (host) return { key: host, label: host };
    } catch {
      // ignore
    }
  }

  const fallback = (item.sourceName || item.sourceType || '').trim();
  if (!fallback) return { key: 'other', label: otherLabel };
  return { key: fallback.toLowerCase(), label: fallback };
};


export const cleanGameTitle = (str: string) => {
  if (!str) return '';
  return str
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
};

export const formatReleaseDateDisplay = (
  game: PendingCrawlerGame,
  localeTag = 'en-US',
  labels?: { unknown?: string; officialRelease?: string }
) => {
  let dateStr = game.releaseDate || '';
  let badge = game.releaseInfo || '';

  let formatted = '';
  if (dateStr) {
    const parts = dateStr.split('-');
    if (parts.length === 3) {
      formatted = `${parts[2]}/${parts[1]}/${parts[0]}`;
    } else {
      formatted = dateStr;
    }
  }

  if (!formatted && badge) {
    const match = badge.match(/(\d{1,2})[-/](\d{1,2})([-/\d]*)/);
    if (match) {
      formatted = match[0].replace(/-/g, '/');
    }
  }

  if (!formatted && game.crawledAt) {
    const d = new Date(game.crawledAt);
    if (!isNaN(d.getTime())) {
      formatted = d.toLocaleDateString(localeTag);
    }
  }

  return {
    formattedDate: formatted || labels?.unknown || 'Unknown',
    badgeText: badge || (formatted ? (labels?.officialRelease || 'Official release') : ''),
    crawledDate: game.crawledAt ? new Date(game.crawledAt).toLocaleDateString(localeTag) : '',
  };
};


export function buildCrawlerApiSnippet(params: {
  lang: 'python' | 'curl' | 'nodejs';
  apiKey?: string;
  t: (key: string, vars?: Record<string, any>) => string;
}): string {
  const { lang, t } = params;
  const crawlerApiConfig = { apiKey: params.apiKey || '' };
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://universal-mall-shop.pages.dev';
    const key = crawlerApiConfig.apiKey || '<API_KEY>';
    const sampleGame = t('admOpsAExt.cr_snippetSampleGame');
    const sampleInstr = t('admOpsAExt.cr_snippetSampleInstr');
    const sampleInstrShort = t('admOpsAExt.cr_snippetSampleInstrShort');
    const sampleReward1 = t('admOpsAExt.cr_snippetSampleReward1');
    const sampleReward2 = t('admOpsAExt.cr_snippetSampleReward2');
    const sampleRewardDefault = t('admOpsAExt.cr_testDefaultRewards');
    if (lang === 'python') {
      return `# 🐍 Python Script for Muse AI Agent / Bot
import requests

API_URL = "${currentOrigin}/api/crawler/ingest-codes"
API_KEY = "${key}"

headers = {
    "Content-Type": "application/json",
    "Authorization": f"Bearer {API_KEY}"
}

# ${t('admOpsAExt.cr_snippetPyComment1')}
payload_with_codes = {
    "gameName": "${sampleGame}",
    "instructions": "${sampleInstr}",
    "redeemUrl": "https://nap.vplay.vn",
    "codes": [
        {"code": "TALAHACNGOKHONG", "rewards": "${sampleReward1}", "expiresAt": "2026-12-31"},
        {"code": "VIP666", "rewards": "${sampleReward2}"}
    ],
    "source": "Muse Crawler Bot"
}

# ${t('admOpsAExt.cr_snippetPyComment2')}
payload_instructions_only = {
    "action": "update_instructions",
    "gameName": "${sampleGame}",
    "instructions": "${sampleInstrShort}",
    "redeemUrl": "https://nap.vplay.vn"
}

response = requests.post(API_URL, headers=headers, json=payload_with_codes, timeout=15)
print("HTTP Status:", response.status_code)
print("API Response:", response.json())`;
    }
    if (lang === 'curl') {
      return `# 💻 ${t('admOpsAExt.cr_snippetCurlComment1')}
curl -X POST "${currentOrigin}/api/crawler/ingest-codes" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${key}" \\
  -d '{
    "gameName": "${sampleGame}",
    "instructions": "${sampleInstr}",
    "redeemUrl": "https://nap.vplay.vn",
    "codes": ["TALAHACNGOKHONG", "VIP666", "VIP888"],
    "rewards": "${sampleRewardDefault}",
    "source": "Muse Bot"
  }'

# 💻 ${t('admOpsAExt.cr_snippetCurlComment2')}
curl -X POST "${currentOrigin}/api/crawler/ingest-codes" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${key}" \\
  -d '{
    "action": "update_instructions",
    "gameName": "${sampleGame}",
    "instructions": "${sampleInstrShort}",
    "redeemUrl": "https://nap.vplay.vn"
  }'`;
    }
    return `// 🚀 ${t('admOpsAExt.cr_snippetNodeComment')}
const res = await fetch('${currentOrigin}/api/crawler/ingest-codes', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer ${key}',
  },
  body: JSON.stringify({
    gameName: '${sampleGame}',
    instructions: '${sampleInstrShort}',
    redeemUrl: 'https://nap.vplay.vn',
    codes: ['TALAHACNGOKHONG', 'VIP666'],
    rewards: '${sampleRewardDefault}',
    source: 'Muse Crawler Engine',
  }),
});
const data = await res.json();
console.log(data);`;
}
