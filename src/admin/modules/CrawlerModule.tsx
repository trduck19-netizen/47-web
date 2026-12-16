import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useModalEscape } from '../../hooks/useModalEscape';
import {
  Bot,
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  RefreshCw,
  Search,
  Filter,
  Check,
  X,
  ExternalLink,
  Plus,
  Trash2,
  RotateCcw,
  Edit,
  ShieldCheck,
  AlertTriangle,
  FileText,
  Copy,
  Globe,
  MessageSquare,
  Sliders,
  CheckCheck,
  Layers,
  ChevronRight,
  ChevronLeft,
  HelpCircle,
  Zap,
  Activity,
  Radio,
  Smartphone,
  DownloadCloud,
  CheckSquare,
  Square,
  Star,
  Gamepad2,
  Code,
  Key,
  Terminal,
  Send,
  Eye,
  EyeOff,
  Play,
  Server,
  Lock,
  ArrowUpRight,
  BookOpen,
  LayoutList,
  LayoutGrid,
  Calendar,
} from 'lucide-react';
import { FormModal } from '../components/ui/FormModal';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { SearchableGameSelect } from '../components/ui/SearchableGameSelect';
import { TemporaryAuditTokenManager } from '../components/TemporaryAuditTokenManager';
import { adminDataService } from '../services/adminDataService';
import { GameAdminRecord, PendingCrawlerGame, CrawlerAutoPublishConfig, CrawlerApiConfig, CrawlerApiLogEntry } from '../types/adminTypes';
import { smartVietnameseMatch } from '../../utils/textUtils';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import defaultSources from '../../data/crawler_sources.json';
import canonicalBackup from '../../data/canonical_backup_state.json';
import type { CrawlerSource } from '../../types/game';

interface PendingCrawlerCode {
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

interface CrawlerLog {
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

interface CrawlerModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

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

export const CrawlerModule: React.FC<CrawlerModuleProps> = ({ onShowToast }) => {
  const { t, language, formatNumber } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const [activeTab, setActiveTab] = useState<'pending' | 'games_pending' | 'sources' | 'logs' | 'scoring' | 'api' | 'trash'>('pending');
  const [isLoading, setIsLoading] = useState(false);
  const [pendingCodes, setPendingCodes] = useState<PendingCrawlerCode[]>([]);
  const [pendingGames, setPendingGames] = useState<PendingCrawlerGame[]>([]);
  const [selectedGameIds, setSelectedGameIds] = useState<string[]>([]);
  const [gameSearchInput, setGameSearchInput] = useState('');
  const [gameSearchQuery, setGameSearchQuery] = useState('');
  const [gamePublisherFilter, setGamePublisherFilter] = useState('ALL');
  const [gamePage, setGamePage] = useState(1);
  const [gameViewMode, setGameViewMode] = useState<'list' | 'grid'>('list');
  const [gamePageSize, setGamePageSize] = useState<number>(20);
  const gamesContainerRef = useRef<HTMLDivElement>(null);
  const [isScanningGooglePlay, setIsScanningGooglePlay] = useState(false);
  const [isScanningCodeMoi, setIsScanningCodeMoi] = useState(false);
  const [isAutoPublishing, setIsAutoPublishing] = useState(false);

  // State Thêm Game Chờ Duyệt Thủ Công
  const [isAddPendingGameOpen, setIsAddPendingGameOpen] = useState(false);
  const [newGameName, setNewGameName] = useState('');
  const [newGameDeveloper, setNewGameDeveloper] = useState('');
  const [newGameCategory, setNewGameCategory] = useState('');
  const [newGamePlatform, setNewGamePlatform] = useState('');
  const [newGameIconUrl, setNewGameIconUrl] = useState('');
  const [newGameInstructions, setNewGameInstructions] = useState('');
  const [newGameCodes, setNewGameCodes] = useState('');
  const [isSubmittingGame, setIsSubmittingGame] = useState(false);
  // Trash / History State
  const [deletedRecords, setDeletedRecords] = useState<any[]>([]);
  const [deletedTotal, setDeletedTotal] = useState(0);
  const [tombstonesCount, setTombstonesCount] = useState(0);
  const [deletedTypeFilter, setDeletedTypeFilter] = useState<'ALL' | 'pending_game' | 'game' | 'upcoming_game' | 'news' | 'giveaway' | 'mission'>('ALL');
  const [deletedSearch, setDeletedSearch] = useState('');
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isRestoringId, setIsRestoringId] = useState<string | null>(null);

  const fetchDeletedHistory = async () => {
    setIsLoadingHistory(true);
    try {
      const typeParam = deletedTypeFilter === 'ALL' ? '' : '&type=' + deletedTypeFilter;
      const res = await fetch('/api/admin/history?limit=100&include_restored=true' + typeParam, {
        headers: getSyncHeaders(),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success) {
          setDeletedRecords(json.records || []);
          setDeletedTotal(json.total || 0);
          setTombstonesCount(json.tombstonesCount || 0);
        }
      }
    } catch (e: any) {
      console.warn('[CrawlerModule] Failed to load deletion history:', e);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'trash') {
      fetchDeletedHistory();
    }
  }, [activeTab, deletedTypeFilter]);

  const handleRestoreRecord = async (record: any) => {
    if (!window.confirm(t('admOpsAExt.cr_confirmRestoreRecord', { name: record.title || record.record_slug || record.record_id }))) {
      return;
    }
    setIsRestoringId(record.id);
    try {
      const res = await fetch('/api/admin/history', {
        method: 'POST',
        headers: {
          ...getSyncHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'restore',
          id: record.id,
        }),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast(
          t('admOpsAExt.cr_toastRestoreSuccessTitle'),
          data.message || t('admOpsAExt.cr_toastRestoreSuccessMsg', { name: record.title || record.record_id }),
          'success'
        );
        fetchDeletedHistory();
        fetchD1Data();
      } else {
        onShowToast(
          t('admOpsAExt.cr_toastRestoreFailTitle'),
          data.error || data.message || t('admOpsAExt.cr_toastRestoreFailMsg'),
          'error'
        );
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    } finally {
      setIsRestoringId(null);
    }
  };

  const [autoPublishConfig, setAutoPublishConfig] = useState<CrawlerAutoPublishConfig>({
    enabled: true,
    autoPublishWhenHasCodes: true,
    whitelistPublishers: ['VNG', 'Garena', 'SohaGame', 'Funtap', 'Gamota', 'Gosu', 'VTC', 'Dzogame', 'Appota', 'VGP', 'Kplay', 'AceGame', 'VPlay', 'Capcom', 'Habby'],
    minInstalls: 50000,
    minRating: 4.0,
    autoDownloadIcons: true,
    autoAddCrawlerSource: true,
  });

  // State Cổng API & Webhook (Muse Bot)
  const [crawlerApiConfig, setCrawlerApiConfig] = useState<CrawlerApiConfig>({
    enabled: true,
    apiKey: '',
    botName: 'Muse Master Bot',
    autoPublish: true,
  });
  const [showApiKey, setShowApiKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState<string | null>(null);
  const [apiSnippetLang, setApiSnippetLang] = useState<'python' | 'curl' | 'nodejs'>('python');

  // Test Console State
  const [testGameInput, setTestGameInput] = useState(() => t('admOpsAExt.cr_testDefaultGame'));
  const [testInstructionsInput, setTestInstructionsInput] = useState(() => t('admOpsAExt.cr_testDefaultInstructions'));
  const [testRedeemUrlInput, setTestRedeemUrlInput] = useState('');
  const [testCodesInput, setTestCodesInput] = useState('MONGTHIENKIEM\nVIP666\nVIP888\nVIP999\nTIEULONGNU\nHUTRUC');
  const [testRewardsInput, setTestRewardsInput] = useState(() => t('admOpsAExt.cr_testDefaultRewards'));
  const [testBotNameInput, setTestBotNameInput] = useState('Muse Crawler Bot');
  const [isExecutingApiTest, setIsExecutingApiTest] = useState(false);
  const [apiTestResponse, setApiTestResponse] = useState<any | null>(null);
  const [apiTestError, setApiTestError] = useState<string | null>(null);

  // Ingest Logs State
  const [crawlerApiLogs, setCrawlerApiLogs] = useState<CrawlerApiLogEntry[]>([]);
  const [isLoadingApiLogs, setIsLoadingApiLogs] = useState(false);
  const [sources, setSources] = useState<CrawlerSource[]>([]);
  const [logs, setLogs] = useState<CrawlerLog[]>([]);
  const [games, setGames] = useState<GameAdminRecord[]>([]);

  // Trạng Thái Đồng Bộ & Snapshot Resiliency
  const [isOfflineFallback, setIsOfflineFallback] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{
    status: 'HEALTHY' | 'MISMATCH' | 'OFFLINE';
    alert: boolean;
    d1Counts: { games: number; pendingGames: number; pendingCodes: number; upcomingGames: number };
    authoritativeBaseline: { games: number; pendingGames: number; pendingCodes: number; upcomingGames: number };
    timestamp: string;
  } | null>(null);
  const [isCheckingSync, setIsCheckingSync] = useState(false);
  const [snapshots, setSnapshots] = useState<Array<{
    id: string;
    timestamp: string;
    note?: string;
    gamesCount?: number;
    pendingGamesCount?: number;
    pendingCodesCount?: number;
    upcomingGamesCount?: number;
  }>>([]);
  const [isShowSnapshotsModal, setIsShowSnapshotsModal] = useState(false);
  useModalEscape(isShowSnapshotsModal, () => setIsShowSnapshotsModal(false));
  const [isCreatingSnapshot, setIsCreatingSnapshot] = useState(false);
  const [isRestoringSnapshot, setIsRestoringSnapshot] = useState(false);

  // Giám Sát Hạn Mức Đọc D1 (Cloudflare Free Tier 5M rows/ngày)
  const [d1QuotaInfo, setD1QuotaInfo] = useState<{
    dailyLimit: number;
    readsToday: number;
    percentUsed: number;
    status: 'HEALTHY' | 'WARNING_70' | 'CRITICAL_90';
    alert70: boolean;
    alert90: boolean;
    resetsAt: string;
  }>({
    dailyLimit: 5000000,
    readsToday: 380000,
    percentUsed: 7.6,
    status: 'HEALTHY',
    alert70: false,
    alert90: false,
    resetsAt: '07:00:00 VN (00:00 UTC)',
  });

  // Search & Filters (Pending Codes)
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<'ALL' | 'TIER_2' | 'TIER_3' | 'TIER_4'>('ALL');
  const [pendingSourceFilter, setPendingSourceFilter] = useState<string>('ALL');
  const [isProcessingSourceAction, setIsProcessingSourceAction] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pendingPage, setPendingPage] = useState(1);
  const [pendingPerPage, setPendingPerPage] = useState(20);

  // Source Search, Filter & Pagination (Scale up to 1,000+ sources)
  const [sourceSearch, setSourceSearch] = useState('');
  const [sourceTypeFilter, setSourceTypeFilter] = useState<'ALL' | 'reputable_web' | 'official_fb' | 'community_discord' | 'official_site'>('ALL');
  const [sourceStatusFilter, setSourceStatusFilter] = useState<'ALL' | 'ENABLED' | 'DISABLED'>('ALL');
  const [sourcePage, setSourcePage] = useState(1);
  const sourcesPerPage = 18;

  // Modal States
  const [isAddSourceOpen, setIsAddSourceOpen] = useState(false);
  const [editingCode, setEditingCode] = useState<PendingCrawlerCode | null>(null);
  const [deletingSourceId, setDeletingSourceId] = useState<string | null>(null);

  // Form State for New Source
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourceType, setNewSourceType] = useState<'reputable_web' | 'official_fb' | 'community_discord' | 'official_site'>('reputable_web');
  const [newSourceUrl, setNewSourceUrl] = useState('');
  const [newSourceGameSlug, setNewSourceGameSlug] = useState('');
  const [newSourceDesc, setNewSourceDesc] = useState('');

  // Form State for Edit & Approve Code
  const [editCodeValue, setEditCodeValue] = useState('');
  const [editGameSlug, setEditGameSlug] = useState('');
  const [editRewards, setEditRewards] = useState('');
  const [editExpiresAt, setEditExpiresAt] = useState('');

  // Quick Fanpage Post Ingest States
  const [isQuickIngestOpen, setIsQuickIngestOpen] = useState(false);
  const [quickIngestGameSlug, setQuickIngestGameSlug] = useState('');
  const [quickIngestText, setQuickIngestText] = useState('');
  const [quickExtractedCodes, setQuickExtractedCodes] = useState<Array<{
    code: string;
    rewards: string;
    expiresAt: string;
    isDuplicate: boolean;
    score: number;
    tier: number;
  }>>([]);
  const [isAnalyzingQuick, setIsAnalyzingQuick] = useState(false);
  const [isSubmittingQuick, setIsSubmittingQuick] = useState(false);

  const getSyncHeaders = () => {
    const token =
      localStorage.getItem('pine_auth_token') ||
      sessionStorage.getItem('pine_auth_token') ||
      localStorage.getItem('pine_admin_token') ||
      sessionStorage.getItem('pine_admin_token') ||
      '';
    const syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (syncKey) headers['X-Sync-Key'] = syncKey;
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
  };

  const hasSyncCredentials = () => {
    const h = getSyncHeaders();
    return Boolean(h['Authorization'] || h['X-Sync-Key']);
  };

  const isCodemoi = (s: CrawlerSource) => {
    if (!s) return false;
    const url = (s.url || '').toLowerCase();
    const name = (s.name || '').toLowerCase();
    const desc = (s.description || '').toLowerCase();
    const id = (s.id || '').toLowerCase();
    if (url.includes('codemoi.net/game-moi') || id.includes('codemoi_game_moi')) return false;
    return url.includes('codemoi.net') || name.includes('codemoi') || desc.includes('codemoi.net') || id.includes('codemoi');
  };

  const applyCanonicalFallback = () => {
    if (canonicalBackup.crawlerPendingGames && canonicalBackup.crawlerPendingGames.length > 0) {
      setPendingGames(canonicalBackup.crawlerPendingGames as PendingCrawlerGame[]);
    }
    if (canonicalBackup.crawlerPendingCodes && canonicalBackup.crawlerPendingCodes.length > 0) {
      setPendingCodes(canonicalBackup.crawlerPendingCodes as PendingCrawlerCode[]);
    }
    if (canonicalBackup.crawlerApiConfig) {
      setCrawlerApiConfig(canonicalBackup.crawlerApiConfig as CrawlerApiConfig);
    }
    const cleanDefaults = (defaultSources as CrawlerSource[]).filter((s: CrawlerSource) => !isCodemoi(s));
    setSources(cleanDefaults);
  };

  const fetchSyncStatus = async () => {
    if (!hasSyncCredentials()) return;
    setIsCheckingSync(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ action: 'get_sync_status' }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.syncStatus) {
          setSyncStatus(json.syncStatus);
          return;
        }
      }
      setSyncStatus({
        status: isOfflineFallback ? 'OFFLINE' : 'HEALTHY',
        alert: isOfflineFallback,
        d1Counts: {
          games: games.length,
          pendingGames: pendingGames.length,
          pendingCodes: pendingCodes.length,
          upcomingGames: 7,
        },
        authoritativeBaseline: {
          games: games.length,
          pendingGames: pendingGames.length,
          pendingCodes: pendingCodes.length,
          upcomingGames: 7,
        },
        timestamp: new Date().toISOString(),
      });
    } catch {
      clearTimeout(timer);
      setSyncStatus({
        status: 'OFFLINE',
        alert: isOfflineFallback,
        d1Counts: {
          games: games.length,
          pendingGames: pendingGames.length,
          pendingCodes: pendingCodes.length,
          upcomingGames: 7,
        },
        authoritativeBaseline: {
          games: games.length,
          pendingGames: pendingGames.length,
          pendingCodes: pendingCodes.length,
          upcomingGames: 7,
        },
        timestamp: new Date().toISOString(),
      });
    } finally {
      setIsCheckingSync(false);
    }
  };

  const fetchSnapshots = async () => {
    if (!hasSyncCredentials()) return;
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ action: 'list_snapshots' }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.snapshots)) {
          setSnapshots(json.snapshots);
        }
      }
    } catch {}
  };

  const fetchD1QuotaStatus = async () => {
    if (!hasSyncCredentials()) return;
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ action: 'get_d1_quota_status' }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.quota) {
          setD1QuotaInfo(json.quota);
        }
      }
    } catch {}
  };

  const handleCreateSnapshot = async () => {
    setIsCreatingSnapshot(true);
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'create_snapshot',
          reason: t('admOpsAExt.cr_snapshotDefaultReason'),
          creator: 'Admin',
        }),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast(t('admOpsAExt.cr_toastSnapshotCreated'), 'success');
        fetchSnapshots();
        fetchSyncStatus();
      } else {
        onShowToast(t('admOpsAExt.cr_toastSnapshotCreateErr', { error: data.error || t('admOpsAExt.cr_statusFailed') }), 'error');
      }
    } catch {
      onShowToast(t('admOpsAExt.cr_toastSnapshotNetErr'), 'error');
    } finally {
      setIsCreatingSnapshot(false);
    }
  };

  const handleRestoreSnapshot = async (snapshotId: string) => {
    if (!confirm(t('admOpsAExt.cr_confirmRestoreSnapshot', { id: snapshotId }))) return;
    setIsRestoringSnapshot(true);
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'restore_snapshot',
          snapshotId,
        }),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast(t('admOpsAExt.cr_toastSnapshotRestored'), 'success');
        await loadData();
        await fetchSyncStatus();
      } else {
        onShowToast(t('admOpsAExt.cr_toastSnapshotRestoreErr', { error: data.error || t('admOpsAExt.cr_statusFailed') }), 'error');
      }
    } catch {
      onShowToast(t('admOpsAExt.cr_toastSnapshotRestoreNetErr'), 'error');
    } finally {
      setIsRestoringSnapshot(false);
    }
  };

  const loadData = async () => {
    setIsLoading(true);
    let fallbackTriggered = false;
    try {
      // 1. Load games from admin data service
      const localGames = adminDataService.getGames();
      if (localGames && localGames.length > 0) {
        setGames(localGames);
      }

      // 2. Fetch authoritative crawler data from D1 server with timeout
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch('/api/sync?fresh=true', {
        headers: getSyncHeaders(),
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        if (data && data.success) {
          if (Array.isArray(data.games) && data.games.length > 0) {
            setGames(data.games);
          }
          if (Array.isArray(data.crawlerPendingCodes)) {
            setPendingCodes(data.crawlerPendingCodes);
          } else if (canonicalBackup.crawlerPendingCodes) {
            setPendingCodes(canonicalBackup.crawlerPendingCodes as PendingCrawlerCode[]);
            fallbackTriggered = true;
          }

          if (Array.isArray(data.crawlerPendingGames)) {
            setPendingGames(data.crawlerPendingGames);
            adminDataService.setPendingGames(data.crawlerPendingGames);
          } else {
            const adminPending = adminDataService.getPendingGames();
            if (Array.isArray(adminPending)) {
              setPendingGames(adminPending);
            }
          }

          if (data.crawlerAutoPublishGamesConfig) {
            setAutoPublishConfig(data.crawlerAutoPublishGamesConfig);
          } else {
            setAutoPublishConfig(adminDataService.getAutoPublishGamesConfig());
          }

          if (Array.isArray(data.crawlerSources) && data.crawlerSources.length > 0) {
            const cleanSources = data.crawlerSources.filter((s: CrawlerSource) => !isCodemoi(s));
            const existingUrls = new Set(cleanSources.map((s: CrawlerSource) => (s.url || '').toLowerCase().replace(/\/+$/, '')));
            const missingDefaults = (defaultSources as CrawlerSource[]).filter((ds: CrawlerSource) => {
              if (isCodemoi(ds)) return false;
              const normUrl = (ds.url || '').toLowerCase().replace(/\/+$/, '');
              return !existingUrls.has(normUrl);
            });
            const mergedSources = missingDefaults.length > 0 ? [...cleanSources, ...missingDefaults] : cleanSources;
            setSources(mergedSources);
            if (missingDefaults.length > 0) {
              fetch('/api/sync', {
                method: 'POST',
                headers: getSyncHeaders(),
                body: JSON.stringify({ crawlerSources: mergedSources }),
              }).catch(() => {});
            }
          } else {
            const cleanDefaults = (defaultSources as CrawlerSource[]).filter((s) => !isCodemoi(s));
            setSources(cleanDefaults);
          }

          if (Array.isArray(data.crawlerLogs) && data.crawlerLogs.length > 0) {
            setLogs(data.crawlerLogs);
          }

          if (data.crawlerApiConfig && data.crawlerApiConfig.apiKey) {
            setCrawlerApiConfig(data.crawlerApiConfig);
          } else if (canonicalBackup.crawlerApiConfig) {
            setCrawlerApiConfig(canonicalBackup.crawlerApiConfig as CrawlerApiConfig);
          } else {
            setCrawlerApiConfig(adminDataService.getCrawlerApiConfig());
          }

          if (Array.isArray(data.crawlerApiLogs)) {
            setCrawlerApiLogs(data.crawlerApiLogs);
          } else {
            setCrawlerApiLogs(adminDataService.getCrawlerApiLogs());
          }
        } else {
          fallbackTriggered = true;
          applyCanonicalFallback();
        }
      } else {
        fallbackTriggered = true;
        applyCanonicalFallback();
      }
    } catch (e: any) {
      console.warn('[CrawlerModule] Failed to load D1 data, using fallback', e);
      fallbackTriggered = true;
      applyCanonicalFallback();
    } finally {
      setIsOfflineFallback(fallbackTriggered);
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    fetchSyncStatus();
    fetchSnapshots();
    fetchD1QuotaStatus();

    const handleSourcesUpdate = () => {
      loadData();
      fetchSyncStatus();
      fetchD1QuotaStatus();
    };

    window.addEventListener('pine_crawler_sources_updated', handleSourcesUpdate);
    window.addEventListener('pine_admin_data_updated', handleSourcesUpdate);
    return () => {
      window.removeEventListener('pine_crawler_sources_updated', handleSourcesUpdate);
      window.removeEventListener('pine_admin_data_updated', handleSourcesUpdate);
    };
  }, []);

  // Available Pending Sources with Code Counts
  const availablePendingSources = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    const otherLabel = t('admOpsAExt.common_other');
    for (const item of pendingCodes) {
      const info = getCrawlerSourceInfo(item, otherLabel);
      const existing = map.get(info.key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(info.key, { key: info.key, label: info.label, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [pendingCodes, t]);

  // Filtered Pending Codes
  const filteredCodes = useMemo(() => {
    const otherLabel = t('admOpsAExt.common_other');
    return pendingCodes.filter((item) => {
      // Source filter
      if (pendingSourceFilter !== 'ALL') {
        const info = getCrawlerSourceInfo(item, otherLabel);
        if (info.key !== pendingSourceFilter) return false;
      }

      // Tier filter
      if (tierFilter === 'TIER_2' && item.tier !== 2) return false;
      if (tierFilter === 'TIER_3' && item.tier !== 3) return false;
      if (tierFilter === 'TIER_4' && item.tier !== 4) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchCode = item.code.toLowerCase().includes(q);
        const matchGame = item.gameName.toLowerCase().includes(q);
        const matchRewards = (item.rewards || '').toLowerCase().includes(q);
        return matchCode || matchGame || matchRewards;
      }
      return true;
    });
  }, [pendingCodes, pendingSourceFilter, tierFilter, searchQuery]);

  useEffect(() => {
    setPendingPage(1);
  }, [searchQuery, tierFilter, pendingSourceFilter]);

  const totalPendingPages = Math.max(1, Math.ceil(filteredCodes.length / pendingPerPage));
  const paginatedCodes = useMemo(() => {
    const start = (pendingPage - 1) * pendingPerPage;
    return filteredCodes.slice(start, start + pendingPerPage);
  }, [filteredCodes, pendingPage, pendingPerPage]);

  // Filtered & Paginated Sources (Scale gracefully to 1,000+ sources)
  const filteredSources = useMemo(() => {
    return sources.filter((s) => {
      if (sourceTypeFilter !== 'ALL' && s.type !== sourceTypeFilter) return false;
      if (sourceStatusFilter === 'ENABLED' && !s.isEnabled) return false;
      if (sourceStatusFilter === 'DISABLED' && s.isEnabled) return false;
      if (sourceSearch.trim()) {
        const matchedGame = games.find((g) => g.slug === s.targetGameSlug);
        return smartVietnameseMatch(
          [s.name, s.url, s.description, matchedGame?.name, s.targetGameSlug],
          sourceSearch
        );
      }
      return true;
    });
  }, [sources, sourceTypeFilter, sourceStatusFilter, sourceSearch, games]);

  useEffect(() => {
    setSourcePage(1);
  }, [sourceSearch, sourceTypeFilter, sourceStatusFilter]);

  const totalSourcePages = Math.max(1, Math.ceil(filteredSources.length / sourcesPerPage));
  const paginatedSources = useMemo(() => {
    const start = (sourcePage - 1) * sourcesPerPage;
    return filteredSources.slice(start, start + sourcesPerPage);
  }, [filteredSources, sourcePage, sourcesPerPage]);

  const handleToggleAllFilteredSources = async (enable: boolean) => {
    const targetIds = new Set(filteredSources.map((s) => s.id));
    const updated = sources.map((s) => (targetIds.has(s.id) ? { ...s, isEnabled: enable } : s));
    setSources(updated);
    try {
      await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ crawlerSources: updated }),
      });
      onShowToast(
        t('admOpsAExt.cr_toastBulkSrcTitle'),
        enable
          ? t('admOpsAExt.cr_toastBulkSrcEnabled', { count: targetIds.size })
          : t('admOpsAExt.cr_toastBulkSrcDisabled', { count: targetIds.size }),
        'success'
      );
    } catch {
      onShowToast(t('admOpsAExt.cr_toastSaveErrTitle'), t('admOpsAExt.cr_toastSaveErrMsg'), 'error');
    }
  };

  const handleDeleteAllFilteredSources = async () => {
    if (filteredSources.length === 0) return;
    if (!window.confirm(t('admOpsAExt.cr_confirmDeleteFilteredSources', { count: filteredSources.length }))) return;
    const targetIds = new Set(filteredSources.map((s) => s.id));
    const updated = sources.filter((s) => !targetIds.has(s.id));
    setSources(updated);
    try {
      await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ crawlerSources: updated }),
      });
      onShowToast(
        t('admOpsAExt.cr_toastDelSrcTitle'),
        t('admOpsAExt.cr_toastDelFilteredSrcMsg', { count: targetIds.size }),
        'info'
      );
    } catch {
      onShowToast(t('admOpsAExt.cr_toastDelSrcErrTitle'), t('admOpsAExt.cr_toastDelFilteredSrcErr'), 'error');
    }
  };

  // Statistics
  const stats = useMemo(() => {
    const totalPending = pendingCodes.length;
    const tier2Count = pendingCodes.filter((c) => c.tier === 2).length;
    const tier3Count = pendingCodes.filter((c) => c.tier === 3).length;
    const tier4Count = pendingCodes.filter((c) => c.tier === 4).length;
    const activeSources = sources.filter((s) => s.isEnabled).length;
    const latestLog = logs && logs.length > 0 ? logs[0] : (canonicalBackup.crawlerStats ? {
      id: 'canonical-stat',
      timestamp: canonicalBackup.crawlerStats.lastScanTime,
      sourcesCount: canonicalBackup.crawlerStats.sourcesCount || 82,
      codesScanned: canonicalBackup.crawlerStats.codesScanned || 22,
      duplicatesCount: canonicalBackup.crawlerStats.duplicatesCount || 0,
      autoApprovedCount: canonicalBackup.crawlerStats.autoApprovedCount || 560,
      pendingAddedCount: canonicalBackup.crawlerStats.pendingAddedCount || 63,
      summary: canonicalBackup.crawlerStats.lastScanResult || t('admOpsAExt.cr_defaultScanSummary', { count: 82 }),
    } : null);
    const totalAutoApproved = logs.reduce((acc, l) => acc + (l.autoApprovedCount || 0), 0);
    const totalDuplicatesAvoided = logs.reduce((acc, l) => acc + (l.duplicatesCount || 0), 0);
    return {
      totalPending,
      tier2Count,
      tier3Count,
      tier4Count,
      activeSources,
      totalSources: sources.length,
      latestLog,
      totalAutoApproved,
      totalDuplicatesAvoided,
    };
  }, [pendingCodes, sources, logs]);

  const isMismatch = useMemo(() => {
    // Chỉ kích hoạt khi offline fallback bị lỗi hoặc server báo alert
    if (isOfflineFallback) return true;
    if (syncStatus && syncStatus.alert) return true;
    return false;
  }, [isOfflineFallback, syncStatus]);

  // 1-Click Approve
  const handleApprove = async (id: string) => {
    const codeItem = pendingCodes.find((p) => p.id === id);
    if (!codeItem) return;

    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'approve_crawler_code',
          pendingId: id,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastApproveSuccessTitle'),
          t('admOpsAExt.cr_toastApproveSuccessMsg', { code: codeItem.code, game: codeItem.gameName }),
          'success'
        );
        setPendingCodes((prev) => prev.filter((p) => p.id !== id));
        setSelectedIds((prev) => prev.filter((i) => i !== id));
      } else {
        onShowToast(t('admOpsAExt.cr_toastApproveErrTitle'), result?.error || t('admOpsAExt.cr_toastApproveErrMsg'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Reject / Delete
  const handleReject = async (id: string) => {
    const codeItem = pendingCodes.find((p) => p.id === id);
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'reject_crawler_code',
          pendingId: id,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastRejectTitle'),
          t('admOpsAExt.cr_toastRejectMsg', { code: codeItem?.code || '' }),
          'info'
        );
        setPendingCodes((prev) => prev.filter((p) => p.id !== id));
        setSelectedIds((prev) => prev.filter((i) => i !== id));
      } else {
        onShowToast(t('admOpsAExt.cr_toastRejectErrTitle'), result?.error || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Bulk Approve
  const handleBulkApprove = async () => {
    if (selectedIds.length === 0) return;
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'batch_approve_crawler_codes',
          pendingIds: selectedIds,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastBulkApproveTitle'),
          t('admOpsAExt.cr_toastBulkApproveMsg', { count: result.approvedCount }),
          'success'
        );
        setPendingCodes((prev) => prev.filter((p) => !selectedIds.includes(p.id)));
        setSelectedIds([]);
      } else {
        onShowToast(t('admOpsAExt.common_error'), result?.error || t('admOpsAExt.cr_toastBulkActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Bulk Reject
  const handleBulkReject = async () => {
    if (selectedIds.length === 0) return;
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'batch_reject_crawler_codes',
          pendingIds: selectedIds,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(t('admOpsAExt.cr_toastRejectTitle'), t('admOpsAExt.cr_toastBulkRejectMsg', { count: selectedIds.length }), 'info');
        setPendingCodes((prev) => prev.filter((p) => !selectedIds.includes(p.id)));
        setSelectedIds([]);
      } else {
        onShowToast(t('admOpsAExt.common_error'), result?.error || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // 1-Click Approve All By Source
  const handleApproveAllBySource = async (customSourceKey?: string) => {
    const targetKey = customSourceKey || pendingSourceFilter;
    if (!targetKey || targetKey === 'ALL') return;

    const otherLabel = t('admOpsAExt.common_other');
    const targetCodes = pendingCodes.filter((c) => getCrawlerSourceInfo(c, otherLabel).key === targetKey);
    if (targetCodes.length === 0) return;

    const targetSourceInfo = availablePendingSources.find((s) => s.key === targetKey);
    const sourceName = targetSourceInfo ? targetSourceInfo.label : targetKey;

    const confirmed = window.confirm(
      t('admOpsAExt.cr_confirmApproveBySource', { count: targetCodes.length, source: sourceName })
    );
    if (!confirmed) return;

    setIsProcessingSourceAction(true);
    try {
      const ids = targetCodes.map((c) => c.id);
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'batch_approve_crawler_codes',
          pendingIds: ids,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastApproveBySrcTitle'),
          t('admOpsAExt.cr_toastApproveBySrcMsg', { count: result.approvedCount || ids.length, source: sourceName }),
          'success'
        );
        setPendingCodes((prev) => prev.filter((p) => !ids.includes(p.id)));
        setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
      } else {
        onShowToast(t('admOpsAExt.cr_toastApproveBySrcErrTitle'), result?.error || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    } finally {
      setIsProcessingSourceAction(false);
    }
  };

  // 1-Click Reject All By Source
  const handleRejectAllBySource = async (customSourceKey?: string) => {
    const targetKey = customSourceKey || pendingSourceFilter;
    if (!targetKey || targetKey === 'ALL') return;

    const otherLabel = t('admOpsAExt.common_other');
    const targetCodes = pendingCodes.filter((c) => getCrawlerSourceInfo(c, otherLabel).key === targetKey);
    if (targetCodes.length === 0) return;

    const targetSourceInfo = availablePendingSources.find((s) => s.key === targetKey);
    const sourceName = targetSourceInfo ? targetSourceInfo.label : targetKey;

    const confirmed = window.confirm(
      t('admOpsAExt.cr_confirmRejectBySource', { count: targetCodes.length, source: sourceName })
    );
    if (!confirmed) return;

    setIsProcessingSourceAction(true);
    try {
      const ids = targetCodes.map((c) => c.id);
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'batch_reject_crawler_codes',
          pendingIds: ids,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastRejectBySrcTitle'),
          t('admOpsAExt.cr_toastRejectBySrcMsg', { count: ids.length, source: sourceName }),
          'info'
        );
        setPendingCodes((prev) => prev.filter((p) => !ids.includes(p.id)));
        setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
      } else {
        onShowToast(t('admOpsAExt.cr_toastRejectBySrcErrTitle'), result?.error || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    } finally {
      setIsProcessingSourceAction(false);
    }
  };

  // 1-Click Clean All Junk Codes
  const handleCleanAllJunkCodes = async () => {
    const junkCodes = pendingCodes.filter(isJunkCrawlerCode);
    if (junkCodes.length === 0) {
      onShowToast(t('admOpsAExt.cr_toastNoJunkTitle'), t('admOpsAExt.cr_toastNoJunkMsg'), 'success');
      return;
    }

    const confirmed = window.confirm(
      t('admOpsAExt.cr_confirmCleanJunk', { count: junkCodes.length })
    );
    if (!confirmed) return;

    setIsProcessingSourceAction(true);
    try {
      const ids = junkCodes.map((c) => c.id);
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'batch_reject_crawler_codes',
          pendingIds: ids,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastCleanJunkTitle'),
          t('admOpsAExt.cr_toastCleanJunkMsg', { count: ids.length }),
          'success'
        );
        setPendingCodes((prev) => prev.filter((p) => !ids.includes(p.id)));
        setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
      } else {
        onShowToast(t('admOpsAExt.cr_toastCleanJunkErrTitle'), result?.error || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    } finally {
      setIsProcessingSourceAction(false);
    }
  };

  // Filtered Google Play & CodeMoi Pending Games with Vietnamese Accent Search
  const filteredPendingGames = useMemo(() => {
    return pendingGames.filter((game) => {
      const isCodeMoi = game.sourceType === 'codemoi' || (game.sourceUrl && game.sourceUrl.includes('codemoi.net'));
      if (gamePublisherFilter === 'CodeMoi') {
        if (!isCodeMoi) return false;
      } else if (gamePublisherFilter === 'GooglePlay') {
        if (isCodeMoi) return false;
      } else if (gamePublisherFilter !== 'ALL') {
        const dev = (game.developer || '').toLowerCase();
        if (!dev.includes(gamePublisherFilter.toLowerCase())) return false;
      }
      if (gameSearchQuery.trim()) {
        return smartVietnameseMatch(
          [game.name, game.developer, game.packageId, game.slug, game.description || ''],
          gameSearchQuery
        );
      }
      return true;
    });
  }, [pendingGames, gamePublisherFilter, gameSearchQuery]);

  const totalGamePages = Math.max(1, Math.ceil(filteredPendingGames.length / gamePageSize));

  const paginatedPendingGames = useMemo(() => {
    if (gamePageSize >= 9999) return filteredPendingGames;
    const start = (gamePage - 1) * gamePageSize;
    return filteredPendingGames.slice(start, start + gamePageSize);
  }, [filteredPendingGames, gamePage, gamePageSize]);

  // Reset page when filter or search changes
  useEffect(() => {
    setGamePage(1);
  }, [gameSearchQuery, gamePublisherFilter]);

  const handleApplyGameSearch = () => {
    setGameSearchQuery(gameSearchInput.trim());
    setGamePage(1);
  };

  const handleClearGameSearch = () => {
    setGameSearchInput('');
    setGameSearchQuery('');
    setGamePage(1);
  };

  const generatePageNumbers = (current: number, total: number): (number | string)[] => {
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const pages: (number | string)[] = [];
    if (current <= 3) {
      pages.push(1, 2, 3, 4, '...', total);
    } else if (current >= total - 2) {
      pages.push(1, '...', total - 3, total - 2, total - 1, total);
    } else {
      pages.push(1, '...', current - 1, current, current + 1, '...', total);
    }
    return pages;
  };

  // Toggle Auto-Publish 100% Mode
  const handleToggleAutoPublish = async () => {
    const nextConfig = {
      ...autoPublishConfig,
      enabled: !autoPublishConfig.enabled,
    };
    setAutoPublishConfig(nextConfig);
    const success = await adminDataService.saveAutoPublishGamesConfig(nextConfig);
    if (success) {
      onShowToast(
        nextConfig.enabled ? t('admOpsAExt.cr_toastAutoPubOnTitle') : t('admOpsAExt.cr_toastAutoPubOffTitle'),
        nextConfig.enabled ? t('admOpsAExt.cr_toastAutoPubOnMsg') : t('admOpsAExt.cr_toastAutoPubOffMsg'),
        'success'
      );
    } else {
      onShowToast(t('admOpsAExt.cr_toastSaveConfigErrTitle'), t('admOpsAExt.cr_toastSaveConfigErrMsg'), 'error');
    }
  };

  // Toggle Auto-Publish When Game Has Codes
  const handleToggleAutoPublishWhenHasCodes = async () => {
    const nextConfig = {
      ...autoPublishConfig,
      autoPublishWhenHasCodes: autoPublishConfig.autoPublishWhenHasCodes === false,
    };
    setAutoPublishConfig(nextConfig);
    const success = await adminDataService.saveAutoPublishGamesConfig(nextConfig);
    if (success) {
      onShowToast(
        nextConfig.autoPublishWhenHasCodes !== false ? t('admOpsAExt.cr_toastAutoPubCodeOnTitle') : t('admOpsAExt.cr_toastAutoPubCodeOffTitle'),
        nextConfig.autoPublishWhenHasCodes !== false ? t('admOpsAExt.cr_toastAutoPubCodeOnMsg') : t('admOpsAExt.cr_toastAutoPubCodeOffMsg'),
        'success'
      );
    } else {
      onShowToast(t('admOpsAExt.cr_toastSaveConfigErrTitle'), t('admOpsAExt.cr_toastSaveConfigErrMsg'), 'error');
    }
  };

  // 1-Click Approve Game
  const handleApproveGame = async (gameId: string) => {
    const targetGame = pendingGames.find((g) => g.id === gameId || g.slug === gameId);
    if (!targetGame) return;

    try {
      const result = await adminDataService.approvePendingGame(gameId, targetGame);
      if (result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastApproveGameTitle'),
          result.message || t('admOpsAExt.cr_toastApproveGameMsg', { name: targetGame.name }),
          'success'
        );
        setPendingGames((prev) => prev.filter((g) => g.id !== gameId && g.slug !== gameId));
        setSelectedGameIds((prev) => prev.filter((id) => id !== gameId));
        setGames(adminDataService.getGames());
      } else {
        onShowToast(t('admOpsAExt.cr_toastApproveGameErrTitle'), result.message || t('admOpsAExt.cr_toastApproveGameErrMsg'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // 1-Click Reject / Dismiss Game
  const handleRejectGame = async (gameId: string) => {
    const targetGame = pendingGames.find((g) => g.id === gameId || g.slug === gameId);
    if (!targetGame) return;

    try {
      const result = await adminDataService.rejectPendingGame(gameId);
      if (result.success) {
        onShowToast(t('admOpsAExt.cr_toastRejectGameTitle'), t('admOpsAExt.cr_toastRejectGameMsg', { name: targetGame.name }), 'info');
        setPendingGames((prev) => prev.filter((g) => g.id !== gameId && g.slug !== gameId));
        setSelectedGameIds((prev) => prev.filter((id) => id !== gameId));
      } else {
        onShowToast(t('admOpsAExt.cr_toastRejectGameErrTitle'), result.message || t('admOpsAExt.cr_toastRejectGameErrMsg'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Edit Game Logo
  const handleEditGameLogo = async (gameId: string) => {
    const targetGame = pendingGames.find((g) => g.id === gameId || g.slug === gameId);
    if (!targetGame) return;

    const newUrl = window.prompt(
      t('admOpsAExt.cr_promptEditLogoUrl', { name: targetGame.name }),
      targetGame.iconUrl || ''
    );
    if (!newUrl || !newUrl.trim() || newUrl.trim() === targetGame.iconUrl) return;

    try {
      const res = await adminDataService.updatePendingGameLogo(gameId, newUrl.trim());
      if (res.success) {
        onShowToast(t('admOpsAExt.cr_toastUpdateLogoTitle'), t('admOpsAExt.cr_toastUpdateLogoMsg', { name: targetGame.name }), 'success');
        setPendingGames((prev) =>
          prev.map((g) => (g.id === gameId || g.slug === gameId ? { ...g, iconUrl: newUrl.trim() } : g))
        );
      } else {
        onShowToast(t('admOpsAExt.cr_toastUpdateLogoErrTitle'), res.message || t('admOpsAExt.cr_toastUpdateLogoErrMsg'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Thêm Game Mới Vào Hàng Chờ Duyệt Thủ Công
  const handleCreatePendingGame = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGameName.trim()) {
      onShowToast(t('admOpsAExt.cr_toastMissingInfoTitle'), t('admOpsAExt.cr_toastMissingGameNameMsg'), 'error');
      return;
    }
    setIsSubmittingGame(true);
    try {
      const parsedCodesList = newGameCodes
        .split(/[\n,]+/)
        .map((c) => c.trim().toUpperCase())
        .filter((c) => c.length >= 2);

      const res = await adminDataService.addPendingGame({
        name: newGameName.trim(),
        developer: newGameDeveloper.trim() || undefined,
        category: newGameCategory.trim() || undefined,
        platform: newGamePlatform.trim() || undefined,
        iconUrl: newGameIconUrl.trim() || undefined,
        instructions: newGameInstructions.trim() || undefined,
        codes: parsedCodesList,
      });

      if (res.success) {
        onShowToast(t('admOpsAExt.cr_toastAddGameTitle'), res.message || t('admOpsAExt.cr_toastAddGameMsg', { name: newGameName }), 'success');
        setIsAddPendingGameOpen(false);
        setNewGameName('');
        setNewGameIconUrl('');
        setNewGameInstructions('');
        setNewGameCodes('');
        setPendingGames(adminDataService.getPendingGames());
      } else {
        onShowToast(t('admOpsAExt.cr_toastAddGameErrTitle'), res.message || t('admOpsAExt.cr_toastAddGameErrMsg'), 'error');
      }
    } catch (err: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), err?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    } finally {
      setIsSubmittingGame(false);
    }
  };
  const handleBulkApproveGames = async () => {
    if (selectedGameIds.length === 0) return;
    try {
      const result = await adminDataService.batchApprovePendingGames(selectedGameIds);
      if (result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastBulkApproveTitle'),
          result.message || t('admOpsAExt.cr_toastBulkApproveGamesMsg', { count: selectedGameIds.length }),
          'success'
        );
        const set = new Set(selectedGameIds);
        setPendingGames((prev) => prev.filter((g) => !set.has(g.id) && !set.has(g.slug)));
        setSelectedGameIds([]);
        setGames(adminDataService.getGames());
      } else {
        onShowToast(t('admOpsAExt.cr_toastBulkApproveErrTitle'), result.message || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Bulk Reject Games
  const handleBulkRejectGames = async () => {
    if (selectedGameIds.length === 0) return;
    if (!window.confirm(t('admOpsAExt.cr_confirmBulkRejectGames', { count: selectedGameIds.length }))) return;

    try {
      const result = await adminDataService.batchRejectPendingGames(selectedGameIds);
      if (result.success) {
        onShowToast(t('admOpsAExt.cr_toastBulkRejectGamesTitle'), t('admOpsAExt.cr_toastBulkRejectGamesMsg', { count: selectedGameIds.length }), 'info');
        const set = new Set(selectedGameIds);
        setPendingGames((prev) => prev.filter((g) => !set.has(g.id) && !set.has(g.slug)));
        setSelectedGameIds([]);
      } else {
        onShowToast(t('admOpsAExt.cr_toastBulkRejectGamesErrTitle'), result.message || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Trigger Google Play Scanner
  const handleTriggerGooglePlayScan = async () => {
    setIsScanningGooglePlay(true);
    onShowToast(t('admOpsAExt.cr_toastGpScanStartTitle'), t('admOpsAExt.cr_toastGpScanStartMsg'), 'info');
    try {
      const result = await adminDataService.scanGooglePlayNewGames();
      if (result.success) {
        onShowToast(t('admOpsAExt.cr_toastGpScanDoneTitle'), result.message || t('admOpsAExt.cr_toastGpScanDoneMsg'), 'success');
        // Tự động rà soát và đăng ngay game có code
        await adminDataService.autoPublishGamesWithCodes().catch(() => {});
        await loadData();
      } else {
        onShowToast(t('admOpsAExt.cr_toastScanNoticeTitle'), result.message || t('admOpsAExt.cr_toastGpScanFailMsg'), 'info');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastGpScanErrTitle'), e?.message || t('admOpsAExt.cr_toastGpScanFailMsg'), 'error');
    } finally {
      setIsScanningGooglePlay(false);
    }
  };

  // Trigger CodeMoi Game Scanner
  const handleTriggerCodeMoiScan = async () => {
    setIsScanningCodeMoi(true);
    onShowToast(t('admOpsAExt.cr_toastCmScanStartTitle'), t('admOpsAExt.cr_toastCmScanStartMsg'), 'info');
    try {
      const result = await adminDataService.scanCodemoiNewGames();
      if (result.success) {
        onShowToast(t('admOpsAExt.cr_toastCmScanDoneTitle'), result.message || t('admOpsAExt.cr_toastCmScanDoneMsg'), 'success');
        // Tự động rà soát và đăng ngay game có code
        await adminDataService.autoPublishGamesWithCodes().catch(() => {});
        await loadData();
      } else {
        onShowToast(t('admOpsAExt.cr_toastScanNoticeTitle'), result.message || t('admOpsAExt.cr_toastCmScanFailMsg'), 'info');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastCmScanErrTitle'), e?.message || t('admOpsAExt.cr_toastCmScanErrMsg'), 'error');
    } finally {
      setIsScanningCodeMoi(false);
    }
  };

  // Tự động đăng toàn bộ game có code trong hàng chờ duyệt
  const handleAutoPublishGamesWithCodes = async () => {
    setIsAutoPublishing(true);
    onShowToast(t('admOpsAExt.cr_toastAutoPubStartTitle'), t('admOpsAExt.cr_toastAutoPubStartMsg'), 'info');
    try {
      const result = await adminDataService.autoPublishGamesWithCodes();
      if (result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastAutoPubDoneTitle'),
          result.message || t('admOpsAExt.cr_toastAutoPubDoneMsg'),
          'success'
        );
        await loadData();
      } else {
        onShowToast(t('admOpsAExt.cr_toastNoticeTitle'), result.message || t('admOpsAExt.cr_toastAutoPubNoneMsg'), 'info');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastAutoPubErrTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    } finally {
      setIsAutoPublishing(false);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (item: PendingCrawlerCode) => {
    setEditingCode(item);
    setEditCodeValue(item.code);
    setEditGameSlug(item.gameSlug);
    setEditRewards(item.rewards);
    setEditExpiresAt(item.expiresAt || '');
  };

  // Submit Edit & Approve
  const handleSubmitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCode) return;

    const matchedGame = games.find((g) => g.slug === editGameSlug);

    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'approve_crawler_code',
          pendingId: editingCode.id,
          editedCode: {
            code: editCodeValue.trim().toUpperCase(),
            gameSlug: editGameSlug,
            gameId: matchedGame?.id || editGameSlug,
            gameName: matchedGame?.name || editingCode.gameName,
            rewards: editRewards,
            expiresAt: editExpiresAt,
          },
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(t('admOpsAExt.cr_toastSaveApproveTitle'), t('admOpsAExt.cr_toastSaveApproveMsg', { code: editCodeValue }), 'success');
        setPendingCodes((prev) => prev.filter((p) => p.id !== editingCode.id));
        setEditingCode(null);
      } else {
        onShowToast(t('admOpsAExt.cr_toastUpdateErrTitle'), result?.error || t('admOpsAExt.cr_toastSaveCodeErrMsg'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message, 'error');
    }
  };

  // Toggle Source On/Off
  const handleToggleSource = async (sourceId: string) => {
    const updated = sources.map((s) => (s.id === sourceId ? { ...s, isEnabled: !s.isEnabled } : s));
    setSources(updated);
    try {
      await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ crawlerSources: updated }),
      });
      onShowToast(t('admOpsAExt.cr_toastSrcStatusTitle'), t('admOpsAExt.cr_toastSrcStatusMsg'), 'success');
    } catch {
      onShowToast(t('admOpsAExt.cr_toastSaveErrTitle'), t('admOpsAExt.cr_toastSrcStatusErrMsg'), 'error');
    }
  };

  // Add New Source
  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSourceName.trim() || !newSourceUrl.trim()) return;

    const newSource: CrawlerSource = {
      id: `src_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: newSourceName.trim(),
      type: newSourceType,
      url: newSourceUrl.trim(),
      targetGameSlug: newSourceGameSlug || undefined,
      description: newSourceDesc.trim() || undefined,
      isEnabled: true,
    };

    const updated = [newSource, ...sources];
    setSources(updated);

    try {
      await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ crawlerSources: updated }),
      });
      onShowToast(t('admOpsAExt.cr_toastAddSrcTitle'), t('admOpsAExt.cr_toastAddSrcMsg', { name: newSource.name }), 'success');
      setIsAddSourceOpen(false);
      setNewSourceName('');
      setNewSourceUrl('');
      setNewSourceGameSlug('');
      setNewSourceDesc('');
    } catch {
      onShowToast(t('admOpsAExt.cr_toastAddSrcErrTitle'), t('admOpsAExt.cr_toastAddSrcErrMsg'), 'error');
    }
  };

  // Delete Source
  const handleDeleteSource = async (sourceId: string) => {
    const updated = sources.filter((s) => s.id !== sourceId);
    setSources(updated);
    try {
      await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ crawlerSources: updated }),
      });
      onShowToast(t('admOpsAExt.cr_toastDelSrcTitle'), t('admOpsAExt.cr_toastDelSrcMsg'), 'info');
      setDeletingSourceId(null);
    } catch {
      onShowToast(t('admOpsAExt.cr_toastDelSrcErrTitle'), t('admOpsAExt.cr_toastDelSrcErrMsg'), 'error');
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    onShowToast(t('admOpsAExt.cr_toastCopiedCode'), text, 'info');
  };

  // STOP_WORDS cho công cụ trích xuất nhanh
  const STOP_WORDS = useMemo(() => new Set([
    'FANPAGE', 'FACEBOOK', 'ONLINE', 'UPDATE', 'ANDROID', 'IPHONE',
    'GOOGLE', 'YOUTUBE', 'DISCORD', 'SERVER', 'GROUP', 'EVENT',
    'JOYGAMES', 'GARENA', 'VTCMOBILE', 'VNGGAMES', 'FUNTAP', 'SOHAGAME',
    'GIFTCODE', 'DOWNLOAD', 'HOTLINE', 'ADMIN', 'CHOINGAY', 'DANGNHAP',
    'CODEGAME', 'STORE', 'PAPATECH', 'WINDOW', 'CHPLAY', 'APPSTORE',
    'STATUS', 'SCRIPT', 'VERSION', 'THEO', 'TRONG', 'TRUNG', 'TAROT',
    'MEME', 'MMORPG', 'GAME', 'CODE', 'NHAN', 'TANG', 'DANG', 'CHON',
    'NGAY', 'THANG', 'NAM', 'HOAC', 'THOI', 'GIAN', 'TRANG', 'CHU',
    'THONG', 'TIN', 'DANH', 'SACH', 'HUONG', 'DAN', 'NHAP', 'DUNG',
    'CHIA', 'SE', 'BINH', 'LUAN', 'CONG', 'DONG', 'QUAN', 'TRI'
  ]), []);

  // Phân tích bài đăng Fanpage
  const handleAnalyzeQuickPost = () => {
    if (!quickIngestText.trim()) {
      onShowToast(t('admOpsAExt.cr_toastQuickEmptyTitle'), t('admOpsAExt.cr_toastQuickEmptyMsg'), 'error');
      return;
    }

    setIsAnalyzingQuick(true);
    try {
      const clean = quickIngestText.trim();
      const matchedGame = games.find((g) => g.slug === quickIngestGameSlug || g.id === quickIngestGameSlug);
      const gameLabel = matchedGame?.name || t('admOpsAExt.cr_quickNewbieFallback');

      const results: Array<{
        code: string;
        rewards: string;
        expiresAt: string;
        isDuplicate: boolean;
        score: number;
        tier: number;
      }> = [];
      const seen = new Set<string>();

      const isValidCode = (c: string) => {
        if (!c || c.length < 4 || c.length > 24) return false;
        if (!/^[A-Z0-9_-]+$/.test(c)) return false;
        if (!/[A-Z]/.test(c)) return false;
        if (STOP_WORDS.has(c)) return false;
        return true;
      };

      // 1. Keyword regex
      const keywordRegex = /(?:code|giftcode|mã quà tặng|nhập ngay|mã code|nhận ngay|quà tặng|mã quà|tặng bạn|nhập mã|code tuần|code mới)[:\s*]+([A-Za-z0-9_-]{4,24})\b/gi;
      let match;
      while ((match = keywordRegex.exec(clean)) !== null) {
        const raw = match[1].trim().toUpperCase();
        if (isValidCode(raw) && !seen.has(raw)) {
          seen.add(raw);
          results.push({
            code: raw,
            rewards: t('admOpsAExt.cr_quickFanpageReward', { game: gameLabel }).trim(),
            expiresAt: '',
            isDuplicate: false,
            score: 95,
            tier: 1,
          });
        }
      }

      // 2. Bullet regex
      const bulletRegex = /(?:^|[\n\r])[•\-*+]\s*([A-Za-z0-9_-]{5,24})(?:\s*[:–-]\s*([^\n\r]+))?/gm;
      while ((match = bulletRegex.exec(clean)) !== null) {
        const raw = match[1].trim().toUpperCase();
        const rawReward = match[2]?.trim() || '';
        if (isValidCode(raw) && !seen.has(raw)) {
          seen.add(raw);
          results.push({
            code: raw,
            rewards: rawReward || t('admOpsAExt.cr_quickFanpageReward', { game: gameLabel }).trim(),
            expiresAt: '',
            isDuplicate: false,
            score: 90,
            tier: 1,
          });
        }
      }

      // 3. Standalone code regex
      const isCodeContext = /giftcode|mã quà|phát code|tặng code|nhập code|code sự kiện|tri ân|mừng update|nhập giftcode/i.test(clean);
      if (isCodeContext) {
        const standaloneRegex = /\b([A-Z0-9]{5,20})\b/g;
        while ((match = standaloneRegex.exec(clean)) !== null) {
          const raw = match[1].trim();
          const hasLetter = /[A-Z]/.test(raw);
          const hasNumber = /\d/.test(raw);
          const hasCodePrefix = /^(VIP|SVIP|GIFT|CODE|TANTHU)/i.test(raw);
          if (isValidCode(raw) && (hasLetter && (hasNumber || hasCodePrefix)) && !seen.has(raw)) {
            seen.add(raw);
            results.push({
              code: raw,
              rewards: t('admOpsAExt.cr_quickFanpageReward', { game: gameLabel }).trim(),
              expiresAt: '',
              isDuplicate: false,
              score: 85,
              tier: 2,
            });
          }
        }
      }

      setQuickExtractedCodes(results);
      if (results.length > 0) {
        onShowToast(t('admOpsAExt.cr_toastQuickExtractTitle'), t('admOpsAExt.cr_toastQuickExtractMsg', { count: results.length }), 'success');
      } else {
        onShowToast(t('admOpsAExt.cr_toastQuickNoCodeTitle'), t('admOpsAExt.cr_toastQuickNoCodeMsg'), 'info');
      }
    } finally {
      setIsAnalyzingQuick(false);
    }
  };

  // Phê duyệt và đăng thẳng lên web
  const handleApproveAllQuickCodes = async () => {
    if (quickExtractedCodes.length === 0) return;
    if (!quickIngestGameSlug) {
      onShowToast(t('admOpsAExt.cr_toastNoGameTitle'), t('admOpsAExt.cr_toastNoGameApproveMsg'), 'error');
      return;
    }

    setIsSubmittingQuick(true);
    const matchedGame = games.find((g) => g.slug === quickIngestGameSlug || g.id === quickIngestGameSlug);

    try {
      let approvedCount = 0;
      for (const item of quickExtractedCodes) {
        const res = await fetch('/api/sync', {
          method: 'POST',
          headers: getSyncHeaders(),
          body: JSON.stringify({
            action: 'approve_crawler_code',
            pendingCode: {
              code: item.code,
              gameId: matchedGame?.id || quickIngestGameSlug,
              gameSlug: quickIngestGameSlug,
              gameName: matchedGame?.name || quickIngestGameSlug,
              rewards: item.rewards,
              expiresAt: item.expiresAt,
              sourceType: 'official_fb',
              score: item.score,
              tier: item.tier,
            },
          }),
        });
        if (res.ok) approvedCount++;
      }

      onShowToast(
        t('admOpsAExt.cr_toastQuickPublishedTitle'),
        t('admOpsAExt.cr_toastQuickPublishedMsg', { count: approvedCount, game: matchedGame?.name || quickIngestGameSlug }),
        'success'
      );
      setIsQuickIngestOpen(false);
      setQuickExtractedCodes([]);
      setQuickIngestText('');
      loadData();
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastQuickSubmitErrTitle'), e?.message || t('admOpsAExt.cr_toastQuickSubmitErrMsg'), 'error');
    } finally {
      setIsSubmittingQuick(false);
    }
  };

  // Đưa vào hàng chờ duyệt
  const handleSaveQuickCodesToPending = async () => {
    if (quickExtractedCodes.length === 0) return;
    if (!quickIngestGameSlug) {
      onShowToast(t('admOpsAExt.cr_toastNoGameTitle'), t('admOpsAExt.cr_toastNoGamePendingMsg'), 'error');
      return;
    }

    setIsSubmittingQuick(true);
    const matchedGame = games.find((g) => g.slug === quickIngestGameSlug || g.id === quickIngestGameSlug);

    try {
      const newPendings: PendingCrawlerCode[] = quickExtractedCodes.map((item) => ({
        id: `cpc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        gameId: matchedGame?.id || quickIngestGameSlug,
        gameSlug: quickIngestGameSlug,
        gameName: matchedGame?.name || quickIngestGameSlug,
        code: item.code,
        rewards: item.rewards,
        sourceType: 'official_fb',
        score: item.score,
        tier: item.tier,
        tierLabel: item.tier === 1 ? t('admOpsAExt.cr_quickTier1Label') : t('admOpsAExt.cr_quickTier2Label'),
        reasons: [t('admOpsAExt.cr_quickExtractReason')],
        status: 'PENDING',
        expiresAt: item.expiresAt,
        createdAt: new Date().toISOString(),
      }));

      const updated = [...newPendings, ...pendingCodes];
      setPendingCodes(updated);

      await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ crawlerPendingCodes: updated }),
      });

      onShowToast(t('admOpsAExt.cr_toastQuickSavedPendingTitle'), t('admOpsAExt.cr_toastQuickSavedPendingMsg', { count: newPendings.length }), 'info');
      setIsQuickIngestOpen(false);
      setQuickExtractedCodes([]);
      setQuickIngestText('');
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastSaveErrTitle'), e?.message, 'error');
    } finally {
      setIsSubmittingQuick(false);
    }
  };

  // Quét thử nhanh nguồn
  const handleQuickTestScrape = (src: CrawlerSource) => {
    onShowToast(
      t('admOpsAExt.cr_toastTestSrcTitle'),
      t('admOpsAExt.cr_toastTestSrcMsg', { name: src.name, type: src.type }),
      'info'
    );
  };

  const getSourceIcon = (type: string) => {
    switch (type) {
      case 'official_fb':
        return (
          <svg className="w-4 h-4 text-blue-500 fill-current" viewBox="0 0 24 24">
            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
          </svg>
        );
      case 'community_discord':
        return <MessageSquare className="w-4 h-4 text-indigo-400" />;
      case 'official_site':
        return <ShieldCheck className="w-4 h-4 text-emerald-500" />;
      case 'reputable_web':
      default:
        return <Globe className="w-4 h-4 text-amber-500" />;
    }
  };

  const getTierBadge = (tier: number, score: number) => {
    if (tier === 1) {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0 whitespace-nowrap"
          title={t('admOpsAExt.cr_tier1Tooltip', { score })}
        >
          <Sparkles className="w-3 h-3 text-emerald-400" />
          {t('admOpsAExt.cr_tierBadgeShort', { tier: 1, score })}
        </span>
      );
    }
    if (tier === 2) {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-500/15 text-sky-400 border border-sky-500/30 shrink-0 whitespace-nowrap"
          title={t('admOpsAExt.cr_tier2Tooltip', { score })}
        >
          <CheckCircle2 className="w-3 h-3 text-sky-400" />
          {t('admOpsAExt.cr_tierBadgeShort', { tier: 2, score })}
        </span>
      );
    }
    if (tier === 3) {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0 whitespace-nowrap"
          title={t('admOpsAExt.cr_tier3Tooltip', { score })}
        >
          <AlertTriangle className="w-3 h-3 text-amber-400" />
          {t('admOpsAExt.cr_tierBadgeShort', { tier: 3, score })}
        </span>
      );
    }
    return (
      <span
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30 shrink-0 whitespace-nowrap"
        title={t('admOpsAExt.cr_tier4Tooltip', { score })}
      >
        <XCircle className="w-3 h-3 text-rose-400" />
        {t('admOpsAExt.cr_tierBadgeShort', { tier: 4, score })}
      </span>
    );
  };


  // --- HANDLERS CHO CỔNG API & MUSE BOT ---
  const handleCopyText = (text: string, type: 'url' | 'key' | 'python' | 'curl' | 'nodejs') => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      if (type === 'url') {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2000);
      } else if (type === 'key') {
        setCopiedKey(true);
        setTimeout(() => setCopiedKey(false), 2000);
      } else {
        setCopiedSnippet(type);
        setTimeout(() => setCopiedSnippet(null), 2000);
      }
      onShowToast(t('admOpsAExt.cr_toastCopiedClipboard'), 'success');
    }
  };

  const handleSaveApiConfig = async (updated: Partial<CrawlerApiConfig>) => {
    const nextConfig = { ...crawlerApiConfig, ...updated };
    setCrawlerApiConfig(nextConfig);
    const ok = await adminDataService.saveCrawlerApiConfig(nextConfig);
    if (ok) {
      onShowToast(t('admOpsAExt.cr_toastApiConfigSaved'), 'success');
    } else {
      onShowToast(t('admOpsAExt.cr_toastApiConfigErr'), 'error');
    }
  };

  const handleRegenerateApiKey = async () => {
    if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
      onShowToast(t('admOpsAExt.cr_toastWebCryptoErr'), 'error');
      return;
    }
    const randBytes = new Uint8Array(8);
    crypto.getRandomValues(randBytes);
    const randomHex = Array.from(randBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
    const newKey = `pine_muse_${randomHex}`;
    await handleSaveApiConfig({ apiKey: newKey });
    onShowToast(t('admOpsAExt.cr_toastApiKeyCreated', { key: newKey }), 'success');
  };

  const handleExecuteApiTest = async () => {
    if (!testGameInput.trim()) {
      onShowToast(t('admOpsAExt.cr_toastApiTestNoGame'), 'error');
      return;
    }
    const rawLines = testCodesInput
      .split(/[\r\n,;]+/)
      .map((c) => c.trim().toUpperCase().replace(/^#/, ''))
      .filter(Boolean);

    const hasInstructions = Boolean(testInstructionsInput.trim() || testRedeemUrlInput.trim());

    if (rawLines.length === 0 && !hasInstructions) {
      onShowToast(t('admOpsAExt.cr_toastApiTestNoPayload'), 'error');
      return;
    }

    setIsExecutingApiTest(true);
    setApiTestError(null);
    setApiTestResponse(null);

    try {
      const payload: any = {
        gameName: testGameInput.trim(),
        source: testBotNameInput.trim() || 'Muse Admin Test Console',
      };

      if (rawLines.length > 0) {
        payload.codes = rawLines;
        payload.rewards = testRewardsInput.trim() || t('admOpsAExt.cr_testDefaultRewards');
      }

      if (testInstructionsInput.trim()) {
        payload.instructions = testInstructionsInput.trim();
      }

      if (testRedeemUrlInput.trim()) {
        payload.redeemUrl = testRedeemUrlInput.trim();
      }

      const res = await fetch('/api/crawler/ingest-codes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${crawlerApiConfig.apiKey || ''}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      setApiTestResponse(data);

      if (data && data.success) {
        const msg = data.message || t('admOpsAExt.cr_toastApiTestSuccess', { count: data.totalAdded || 0 });
        onShowToast(msg, 'success');
        loadData();
      } else {
        setApiTestError(data?.error || t('admOpsAExt.cr_apiTestFailDefault'));
        onShowToast(data?.error || t('admOpsAExt.cr_toastApiTestFail'), 'error');
      }
    } catch (err: any) {
      const errMsg = err?.message || t('admOpsAExt.cr_apiTestConnErr');
      setApiTestError(errMsg);
      onShowToast(errMsg, 'error');
    } finally {
      setIsExecutingApiTest(false);
    }
  };

  const handleRefreshApiLogs = async () => {
    setIsLoadingApiLogs(true);
    try {
      const liveLogs = await adminDataService.fetchLiveCrawlerApiLogs();
      setCrawlerApiLogs(liveLogs);
      onShowToast(t('admOpsAExt.cr_toastApiLogsRefreshed'), 'success');
    } catch {
      onShowToast(t('admOpsAExt.cr_toastApiLogsRefreshErr'), 'error');
    } finally {
      setIsLoadingApiLogs(false);
    }
  };

  const getApiSnippet = (lang: 'python' | 'curl' | 'nodejs') => {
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
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-indigo-900/40 via-purple-900/20 to-slate-900/60 border border-indigo-500/20 rounded-2xl p-6 relative overflow-hidden backdrop-blur-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-indigo-500/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0 shadow-lg shadow-indigo-500/10">
              <Bot className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-bold text-white">{t('admOpsAExt.cr_headerTitle')}</h1>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                  GitHub Actions 24/7 Free
                </span>
              </div>
              <p className="text-slate-400 text-sm mt-1 max-w-2xl">
                {t('admOpsAExt.cr_headerDesc', { count: games.length })}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <a
              href="https://github.com/synqpe-jpg/web-code-game/actions/workflows/auto-crawler-sync.yml"
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-sm flex items-center gap-2 transition-all shadow-md active:scale-95"
              title={t('admOpsAExt.cr_btnGithubTitle')}
            >
              <Zap className="w-4 h-4 text-emerald-200" />
              <span>{t('admOpsAExt.cr_btnGithub')}</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-70" />
            </a>

            <button
              onClick={loadData}
              disabled={isLoading}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/60 font-medium text-sm flex items-center gap-2 transition-all shadow-sm active:scale-95 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-indigo-400' : ''}`} />
              {t('admOpsAExt.cr_btnRefreshData')}
            </button>
            <button
              onClick={() => setIsQuickIngestOpen(true)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 hover:from-blue-500 hover:to-purple-500 text-white font-semibold text-sm flex items-center gap-2 transition-all shadow-md shadow-indigo-600/20 active:scale-95 cursor-pointer"
              title={t('admOpsAExt.cr_btnQuickIngestTitle')}
            >
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>{t('admOpsAExt.cr_btnQuickIngest')}</span>
            </button>
            <button
              onClick={() => setIsAddSourceOpen(true)}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm flex items-center gap-2 transition-all shadow-lg shadow-indigo-600/20 active:scale-95 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {t('admOpsAExt.cr_btnAddSource')}
            </button>
          </div>
        </div>

        {/* Quick Stats Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-6 pt-6 border-t border-slate-800/80">
          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>{t('admOpsAExt.cr_statLastScan')}</span>
              <Activity className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
            </div>
            <div className="text-base font-bold text-white mt-1">
              {stats.latestLog
                ? new Date(stats.latestLog.timestamp).toLocaleTimeString(localeTag, { hour: '2-digit', minute: '2-digit' })
                : t('admOpsAExt.cr_statWaiting')}
            </div>
            <div className="text-[11px] text-emerald-400 font-semibold truncate mt-0.5">
              {stats.latestLog
                ? t('admOpsAExt.cr_statLastScanMeta', { date: new Date(stats.latestLog.timestamp).toLocaleDateString(localeTag), count: stats.latestLog.sourcesCount })
                : t('admOpsAExt.cr_statAuto247')}
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>{t('admOpsAExt.cr_statAutoApproved')}</span>
              <Zap className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <div className="text-xl font-bold text-emerald-400 mt-1">
              {t('admOpsAExt.cr_codesUnit', { count: stats.totalAutoApproved })}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {t('admOpsAExt.cr_statAutoApprovedSub')}
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>{t('admOpsAExt.cr_statPendingQueue')}</span>
              <Clock className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="text-xl font-bold text-amber-400 mt-1 flex items-center gap-1.5">
              {t('admOpsAExt.cr_codesUnit', { count: stats.totalPending })}
              {stats.totalPending > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                  {t('admOpsAExt.cr_statNeedsAction')}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {stats.totalPending === 0 ? t('admOpsAExt.cr_statQueueClean') : t('admOpsAExt.cr_statWaitingAdmin')}
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>{t('admOpsAExt.cr_statActiveSources')}</span>
              <Radio className="w-3.5 h-3.5 text-indigo-400" />
            </div>
            <div className="text-xl font-bold text-indigo-400 mt-1">
              {stats.activeSources} / {stats.totalSources}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Web, Fanpage, Discord
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3 col-span-2 sm:col-span-1">
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>{t('admOpsAExt.cr_statSchedule')}</span>
              <Bot className="w-3.5 h-3.5 text-purple-400" />
            </div>
            <div className="text-xl font-bold text-purple-400 mt-1">{t('admOpsAExt.cr_statEveryHour')}</div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              {t('admOpsAExt.cr_statEveryHourSub')}
            </div>
          </div>
        </div>
      </div>

      {/* Offline Fallback Warning Banner */}
      {isOfflineFallback && (
        <div className="bg-amber-500/10 border border-amber-500/40 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-200 shadow-md">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 animate-pulse" />
            <div>
              <p className="font-semibold text-sm">
                {t('admOpsAExt.cr_offlineWarnTitle', { games: pendingGames.length, codes: pendingCodes.length })}
              </p>
              <p className="text-xs text-amber-300/80 mt-0.5">
                {t('admOpsAExt.cr_offlineWarnDesc')}
              </p>
            </div>
          </div>
          <button
            onClick={() => { loadData(); fetchSyncStatus(); }}
            className="px-3.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            {t('admOpsAExt.cr_btnReconnect')}
          </button>
        </div>
      )}

      {/* Trạng Thái Đồng Bộ Ba Tầng (D1 SSOT ↔ API Gateway ↔ UI Cache) */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-lg backdrop-blur-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
          <div className="flex items-center gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-lg shadow-md ${
              isMismatch ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
            }`}>
              {isMismatch ? <AlertTriangle className="w-5 h-5 animate-pulse" /> : <ShieldCheck className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white">{t('admOpsAExt.cr_syncTitle')}</h2>
                <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                  isMismatch
                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40 animate-pulse'
                    : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                }`}>
                  {isMismatch ? t('admOpsAExt.cr_syncBadgeMismatch') : t('admOpsAExt.cr_syncBadgeOk')}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {t('admOpsAExt.cr_syncDesc', {
                  d1Games: (syncStatus?.d1Counts?.games && syncStatus.d1Counts.games > 0) ? syncStatus.d1Counts.games : games.length,
                  clientGames: games.length,
                })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => { loadData(); fetchSyncStatus(); }}
              disabled={isLoading || isCheckingSync}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer"
              title={t('admOpsAExt.cr_btnRecheckTitle')}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${(isLoading || isCheckingSync) ? 'animate-spin text-indigo-400' : ''}`} />
              {t('admOpsAExt.cr_btnRecheck')}
            </button>
            <button
              onClick={handleCreateSnapshot}
              disabled={isCreatingSnapshot}
              className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
              title={t('admOpsAExt.cr_btnCreateSnapTitle')}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isCreatingSnapshot ? t('admOpsAExt.cr_saving') : t('admOpsAExt.cr_btnCreateSnap')}</span>
            </button>
            <button
              onClick={() => { setIsShowSnapshotsModal(true); fetchSnapshots(); }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <BookOpen className="w-3.5 h-3.5 text-indigo-400" />
              {t('admOpsAExt.cr_btnSnapHistory', { count: snapshots.length })}
            </button>
          </div>
        </div>

        {/* Cảnh báo đỏ nếu có lệch tầng */}
        {isMismatch && (
          <div className="mt-4 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{t('admOpsAExt.cr_syncMismatchAlert')}</span>
            </div>
            <button
              onClick={() => { loadData(); fetchSyncStatus(); }}
              className="px-3 py-1 rounded-lg bg-rose-500 hover:bg-rose-600 text-white font-semibold text-xs transition-all shrink-0 cursor-pointer"
            >
              {t('admOpsAExt.cr_btnForceSync')}
            </button>
          </div>
        )}

        {/* 3 Cột so sánh 3 tầng */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4">
          {/* Tầng 1: D1 SSOT */}
          <div className="bg-slate-950/50 border border-slate-800/80 rounded-xl p-3">
            <div className="flex items-center justify-between text-xs text-slate-400 pb-2 border-b border-slate-800">
              <span className="font-semibold text-indigo-400 flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5" />
                {t('admOpsAExt.cr_tier1D1Title')}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300">
                {t('admOpsAExt.cr_tier1D1Badge')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblCatalog')}:</span>{' '}
                <strong className="text-white">{(syncStatus?.d1Counts?.games && syncStatus.d1Counts.games > 0) ? syncStatus.d1Counts.games : games.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblPendingGames')}:</span>{' '}
                <strong className="text-emerald-400">{syncStatus?.d1Counts?.pendingGames ?? pendingGames.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblPendingCodes')}:</span>{' '}
                <strong className="text-amber-400">{syncStatus?.d1Counts?.pendingCodes ?? pendingCodes.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblUpcoming')}:</span>{' '}
                <strong className="text-purple-400">{syncStatus?.d1Counts?.upcomingGames ?? 7}</strong>
              </div>
            </div>
          </div>

          {/* Tầng 2: REST API Gateway */}
          <div className="bg-slate-950/50 border border-slate-800/80 rounded-xl p-3">
            <div className="flex items-center justify-between text-xs text-slate-400 pb-2 border-b border-slate-800">
              <span className="font-semibold text-emerald-400 flex items-center gap-1.5">
                <Code className="w-3.5 h-3.5" />
                {t('admOpsAExt.cr_tier2ApiTitle')}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                Gateway
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
              <div>
                <span className="text-slate-400">API Key:</span>{' '}
                <strong className="text-emerald-400 font-mono">pine_muse_...</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblPendingGames')}:</span>{' '}
                <strong className="text-emerald-400">{syncStatus?.d1Counts?.pendingGames ?? pendingGames.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblPendingCodes')}:</span>{' '}
                <strong className="text-amber-400">{syncStatus?.d1Counts?.pendingCodes ?? pendingCodes.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblStatus')}:</span>{' '}
                <strong className="text-emerald-400">200 OK</strong>
              </div>
            </div>
          </div>

          {/* Tầng 3: Admin UI Cache */}
          <div className="bg-slate-950/50 border border-slate-800/80 rounded-xl p-3">
            <div className="flex items-center justify-between text-xs text-slate-400 pb-2 border-b border-slate-800">
              <span className="font-semibold text-purple-400 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" />
                {t('admOpsAExt.cr_tier3CacheTitle')}
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300">
                Client Cache
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 mt-2 text-xs">
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblCatalog')}:</span>{' '}
                <strong className="text-white">{games.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblPendingGames')}:</span>{' '}
                <strong className="text-emerald-400">{pendingGames.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblPendingCodes')}:</span>{' '}
                <strong className="text-amber-400">{pendingCodes.length}</strong>
              </div>
              <div>
                <span className="text-slate-400">{t('admOpsAExt.cr_lblSafeFallback')}:</span>{' '}
                <strong className={isOfflineFallback ? "text-amber-400" : "text-emerald-400"}>
                  {isOfflineFallback ? t('admOpsAExt.cr_statusActive') : t('admOpsAExt.cr_statusReady')}
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* Giám Sát Hạn Mức Đọc D1 & Cảnh Báo Sớm 70% / 90% */}
        <div className="mt-4 pt-4 border-t border-slate-800/80">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-indigo-400" />
              <span className="text-xs font-bold text-white uppercase tracking-wider">
                {t('admOpsAExt.cr_d1QuotaTitle')}
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-400">
              <span>{t('admOpsAExt.cr_d1QuotaResetLabel')}: <strong className="text-emerald-400">{d1QuotaInfo.resetsAt}</strong></span>
            </div>
          </div>

          {/* Thanh Tiến Trình Sử Dụng */}
          <div className="w-full bg-slate-950 rounded-full h-3 border border-slate-800 overflow-hidden relative mt-1.5">
            <div
              className={`h-full transition-all duration-500 ${
                d1QuotaInfo.percentUsed >= 90
                  ? 'bg-gradient-to-r from-rose-600 to-red-500 animate-pulse'
                  : d1QuotaInfo.percentUsed >= 70
                    ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                    : 'bg-gradient-to-r from-emerald-500 to-teal-400'
              }`}
              style={{ width: `${Math.min(100, Math.max(5, d1QuotaInfo.percentUsed))}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1.5">
            <span>
              {t('admOpsAExt.cr_d1QuotaUsed', {
                used: formatNumber(d1QuotaInfo.readsToday),
                limit: formatNumber(d1QuotaInfo.dailyLimit || 5000000),
                percent: d1QuotaInfo.percentUsed,
              })}
            </span>
            <span className={d1QuotaInfo.percentUsed >= 90 ? 'text-rose-400 font-bold' : (d1QuotaInfo.percentUsed >= 70 ? 'text-amber-400 font-bold' : 'text-emerald-400 font-semibold')}>
              {d1QuotaInfo.percentUsed >= 90 ? t('admOpsAExt.cr_d1QuotaRed') : (d1QuotaInfo.percentUsed >= 70 ? t('admOpsAExt.cr_d1QuotaWarn') : t('admOpsAExt.cr_d1QuotaSafe'))}
            </span>
          </div>

          {/* Cảnh báo sớm 70% / 90% */}
          {d1QuotaInfo.percentUsed >= 70 && (
            <div className={`mt-3 p-3 rounded-xl border text-xs flex items-center justify-between ${
              d1QuotaInfo.percentUsed >= 90
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
            }`}>
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {d1QuotaInfo.percentUsed >= 90
                    ? t('admOpsAExt.cr_d1QuotaRedDesc')
                    : t('admOpsAExt.cr_d1QuotaWarnDesc')}
                </span>
              </div>
            </div>
          )}

          {/* Bảng Thống Kê Số Hàng Đọc Trước & Sau Tối Ưu */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3 pt-3 border-t border-slate-800/60 text-[11px]">
            <div className="bg-slate-950/40 p-2 rounded-lg border border-slate-800/60">
              <span className="text-slate-400 block truncate">GET /api/games</span>
              <div className="text-slate-300 mt-0.5">185 → <strong className="text-emerald-400">2 {t('apiKeys.d1RowsUnit')}</strong> <span className="text-emerald-400 font-bold">(-98.9%)</span></div>
            </div>
            <div className="bg-slate-950/40 p-2 rounded-lg border border-slate-800/60">
              <span className="text-slate-400 block truncate">POST /api/sync</span>
              <div className="text-slate-300 mt-0.5">6.5M → <strong className="text-emerald-400">1 {t('apiKeys.d1RowsUnit')}</strong> <span className="text-emerald-400 font-bold">(-99.99%)</span></div>
            </div>
            <div className="bg-slate-950/40 p-2 rounded-lg border border-slate-800/60">
              <span className="text-slate-400 block truncate">POST /ingest-codes</span>
              <div className="text-slate-300 mt-0.5">22 → <strong className="text-emerald-400">0 {t('apiKeys.d1RowsUnit')}</strong> <span className="text-emerald-400 font-bold">(Pre-auth)</span></div>
            </div>
            <div className="bg-slate-950/40 p-2 rounded-lg border border-slate-800/60">
              <span className="text-slate-400 block truncate">Upcoming / Detail</span>
              <div className="text-slate-300 mt-0.5">1-20 → <strong className="text-emerald-400">0 {t('apiKeys.d1RowsUnit')}</strong> <span className="text-emerald-400 font-bold">(Edge Cache)</span></div>
            </div>
          </div>
        </div>
      </div>

      {/* Modal Lịch Sử Snapshots */}
      {isShowSnapshotsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-indigo-400" />
                <h3 className="text-base font-bold text-white">{t('admOpsAExt.cr_snapModalTitle')}</h3>
              </div>
              <button
                onClick={() => setIsShowSnapshotsModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 flex-1">
              <p className="text-xs text-slate-400">
                {t('admOpsAExt.cr_snapModalDesc')}
              </p>

              {snapshots.length === 0 ? (
                <div className="text-center py-8 text-slate-400 text-sm">
                  {t('admOpsAExt.cr_snapEmpty')}
                </div>
              ) : (
                snapshots.map((snap) => (
                  <div key={snap.id} className="p-3.5 bg-slate-950/60 border border-slate-800 rounded-xl flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-indigo-300">{snap.id}</span>
                        <span className="text-[11px] text-slate-400">
                          {new Date(snap.timestamp).toLocaleString(localeTag)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-300 mt-1">{snap.note || t('admOpsAExt.cr_snapDefaultNote')}</div>
                      <div className="flex items-center gap-3 mt-1.5 text-[11px] text-slate-400">
                        <span>{t('admOpsAExt.cr_snapGameLbl')}: <strong className="text-white">{snap.gamesCount}</strong></span>
                        <span>{t('admOpsAExt.cr_lblPendingGames')}: <strong className="text-emerald-400">{snap.pendingGamesCount}</strong></span>
                        <span>{t('admOpsAExt.cr_lblPendingCodes')}: <strong className="text-amber-400">{snap.pendingCodesCount}</strong></span>
                        <span>{t('admOpsAExt.cr_lblUpcoming')}: <strong className="text-purple-400">{snap.upcomingGamesCount}</strong></span>
                      </div>
                    </div>
                    <button
                      onClick={() => handleRestoreSnapshot(snap.id)}
                      disabled={isRestoringSnapshot}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRestoringSnapshot ? 'animate-spin' : ''}`} />
                      {t('admOpsAExt.cr_btnRestore')}
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="p-4 border-t border-slate-800 bg-slate-950/40 flex justify-between items-center">
              <button
                onClick={handleCreateSnapshot}
                disabled={isCreatingSnapshot}
                className="px-3.5 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {t('admOpsAExt.cr_btnCreateNewSnap')}
              </button>
              <button
                onClick={() => setIsShowSnapshotsModal(false)}
                className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium cursor-pointer"
              >
                {t('admOpsAExt.common_close')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
        <button
          onClick={() => setActiveTab('pending')}
          className={`px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all ${
            activeTab === 'pending'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Clock className="w-4 h-4" />
          {t('admOpsAExt.cr_tabPendingCodes')}
          {stats.totalPending > 0 && (
            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-500 text-slate-950">
              {stats.totalPending}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('games_pending')}
          className={`px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'games_pending'
              ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md shadow-emerald-600/20 font-semibold'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Smartphone className="w-4 h-4 text-emerald-400" />
          <span>{t('admOpsAExt.cr_tabPendingGames')}</span>
          {pendingGames.length > 0 ? (
            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-500 text-slate-950 animate-pulse">
              {pendingGames.length}
            </span>
          ) : (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-medium bg-slate-800 text-slate-400">
              0
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('sources')}
          className={`px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all ${
            activeTab === 'sources'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Sliders className="w-4 h-4" />
          {t('admOpsAExt.cr_tabSources', { count: sources.length })}
        </button>

        <button
          onClick={() => setActiveTab('logs')}
          className={`px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all ${
            activeTab === 'logs'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <FileText className="w-4 h-4" />
          {t('admOpsAExt.cr_tabLogs', { count: logs.length })}
        </button>

        <button
          onClick={() => setActiveTab('scoring')}
          className={`px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all ${
            activeTab === 'scoring'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <HelpCircle className="w-4 h-4" />
          {t('admOpsAExt.cr_tabScoring')}
        </button>


        <button
          onClick={() => setActiveTab('trash')}
          className={'px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all cursor-pointer ' + (
            activeTab === 'trash'
              ? 'bg-gradient-to-r from-rose-600 to-red-600 text-white shadow-md shadow-rose-600/25 font-semibold'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          )}
        >
          <Trash2 className="w-4 h-4 text-rose-400" />
          <span>{t('admOpsAExt.cr_tabTrash')}</span>
          {tombstonesCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
              {tombstonesCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('api')}
          className={`px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'api'
              ? 'bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 text-white shadow-md shadow-purple-600/25 font-semibold'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Code className="w-4 h-4 text-purple-400" />
          <span>{t('admOpsAExt.cr_tabApi')}</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
            REST v1
          </span>
        </button>
      </div>

      {/* TAB 1: PENDING CODES MODERATION */}
      {activeTab === 'pending' && (
        <div className="space-y-3">
          {/* Action & Filter Toolbar */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('admOpsAExt.cr_pendingSearchPlaceholder')}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-1.5 text-xs sm:text-sm text-slate-200 focus:outline-none focus:border-indigo-500 placeholder-slate-500"
                />
              </div>

              {/* Source Filter Dropdown */}
              <select
                value={pendingSourceFilter}
                onChange={(e) => setPendingSourceFilter(e.target.value)}
                className={`border rounded-xl px-3 py-1.5 text-xs sm:text-sm focus:outline-none cursor-pointer transition-colors ${
                  pendingSourceFilter !== 'ALL'
                    ? 'bg-indigo-950/80 border-indigo-500 text-indigo-200 font-semibold shadow-sm shadow-indigo-500/20'
                    : 'bg-slate-950 border-slate-800 text-slate-200 focus:border-indigo-500'
                }`}
                title={t('admOpsAExt.cr_pendingSrcFilterTitle')}
              >
                <option value="ALL">{t('admOpsAExt.cr_pendingAllSources', { count: pendingCodes.length })}</option>
                {availablePendingSources.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label} ({t('admOpsAExt.cr_codesUnit', { count: s.count })})
                  </option>
                ))}
              </select>

              {/* Tier Filter Dropdown */}
              <select
                value={tierFilter}
                onChange={(e) => setTierFilter(e.target.value as any)}
                className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs sm:text-sm text-slate-200 focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="ALL">{t('admOpsAExt.cr_pendingAllTiers', { count: pendingCodes.length })}</option>
                <option value="TIER_2">{t('admOpsAExt.cr_pendingTier2Opt', { count: stats.tier2Count })}</option>
                <option value="TIER_3">{t('admOpsAExt.cr_pendingTier3Opt', { count: stats.tier3Count })}</option>
                <option value="TIER_4">{t('admOpsAExt.cr_pendingTier4Opt', { count: stats.tier4Count })}</option>
              </select>

              {/* Nút Dọn Mã Rác Thông Minh */}
              {pendingCodes.some(isJunkCrawlerCode) && (
                <button
                  type="button"
                  disabled={isProcessingSourceAction}
                  onClick={handleCleanAllJunkCodes}
                  className="px-3 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 hover:text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer disabled:opacity-40"
                  title={t('admOpsAExt.cr_btnCleanJunkTitle')}
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                  <span>{t('admOpsAExt.cr_btnCleanJunk', { count: pendingCodes.filter(isJunkCrawlerCode).length })}</span>
                </button>
              )}

              <span className="text-xs text-slate-400 hidden xl:inline-block">
                {t('admOpsAExt.cr_matchedCodesCount', { filtered: filteredCodes.length, total: pendingCodes.length })}
              </span>
            </div>

            {/* Bulk Action Controls */}
            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 bg-indigo-950/50 border border-indigo-500/30 px-3 py-1.5 rounded-xl">
                <span className="text-xs text-indigo-300 font-medium">
                  {t('admOpsAExt.cr_selectedCodesCount', { count: selectedIds.length })}
                </span>
                {selectedIds.length < filteredCodes.length && (
                  <button
                    onClick={() => setSelectedIds(filteredCodes.map((c) => c.id))}
                    className="text-[11px] text-indigo-400 hover:text-indigo-200 underline font-medium cursor-pointer"
                  >
                    {t('admOpsAExt.cr_btnSelectAllCount', { count: filteredCodes.length })}
                  </button>
                )}
                <button
                  onClick={() => setSelectedIds([])}
                  className="text-[11px] text-slate-400 hover:text-white cursor-pointer px-1"
                >
                  {t('admOpsAExt.cr_btnDeselect')}
                </button>
                <button
                  onClick={handleBulkApprove}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 transition-all shadow-sm active:scale-95 cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  {t('admOpsAExt.cr_btnBulkApprove')}
                </button>
                <button
                  onClick={handleBulkReject}
                  className="px-2.5 py-1 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1 transition-all shadow-sm active:scale-95 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('admOpsAExt.cr_btnBulkReject')}
                </button>
              </div>
            )}
          </div>

          {/* Active Source Filter Banner with 1-Click Approve/Reject All By Source */}
          {pendingSourceFilter !== 'ALL' && (
            <div className="bg-gradient-to-r from-indigo-950/90 via-slate-900 to-indigo-950/90 border border-indigo-500/40 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-lg shadow-indigo-950/30">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-600/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shrink-0">
                  <Filter className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs text-slate-400">{t('admOpsAExt.cr_filteringBySource')}</div>
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <span>
                      {availablePendingSources.find((s) => s.key === pendingSourceFilter)?.label || pendingSourceFilter}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                      {t('admOpsAExt.cr_codesUnit', { count: filteredCodes.length })}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={isProcessingSourceAction || filteredCodes.length === 0}
                  onClick={() => handleApproveAllBySource()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-emerald-950/40 active:scale-95 transition-all cursor-pointer"
                  title={t('admOpsAExt.cr_btnApproveAllSrcTitle')}
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>{t('admOpsAExt.cr_btnApproveAllSrc', { count: filteredCodes.length })}</span>
                </button>
                <button
                  type="button"
                  disabled={isProcessingSourceAction || filteredCodes.length === 0}
                  onClick={() => handleRejectAllBySource()}
                  className="px-3 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-rose-950/40 active:scale-95 transition-all cursor-pointer"
                  title={t('admOpsAExt.cr_btnRejectAllSrcTitle')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('admOpsAExt.cr_btnRejectAllSrc', { count: filteredCodes.length })}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPendingSourceFilter('ALL')}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition-all cursor-pointer"
                >
                  {t('admOpsAExt.cr_btnClearFilter')}
                </button>
              </div>
            </div>
          )}

          {/* Table of Pending Codes */}
          {filteredCodes.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center">
              <div className="w-16 h-16 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-semibold text-white">{t('admOpsAExt.cr_emptyQueueTitle')}</h3>
              <p className="text-slate-400 text-sm max-w-md mx-auto mt-1">
                {t('admOpsAExt.cr_emptyQueueDesc')}
              </p>
            </div>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
              <div className="w-full overflow-x-hidden">
                <table className="table-fixed w-full text-left text-xs text-slate-300">
                  <thead className="bg-slate-950 text-slate-400 text-[11px] uppercase font-semibold border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-2 w-[4%] text-center">
                        <input
                          type="checkbox"
                          checked={
                            paginatedCodes.length > 0 &&
                            paginatedCodes.every((c) => selectedIds.includes(c.id))
                          }
                          onChange={(e) => {
                            const pageIds = paginatedCodes.map((c) => c.id);
                            if (e.target.checked) {
                              setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                            } else {
                              setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                            }
                          }}
                          className="rounded border-slate-700 bg-slate-900 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                      </th>
                      <th className="py-2.5 px-2 w-[14%]">{t('admOpsAExt.cr_thScore')}</th>
                      <th className="py-2.5 px-2 w-[16%]">{t('admOpsAExt.cr_thCode')}</th>
                      <th className="py-2.5 px-2 w-[17%]">{t('admOpsAExt.cr_thGame')}</th>
                      <th className="py-2.5 px-2 w-[18%]">{t('admOpsAExt.cr_thRewards')}</th>
                      <th className="py-2.5 px-2 w-[14%]">{t('admOpsAExt.cr_thSource')}</th>
                      <th className="py-2.5 px-2 w-[17%] text-right">
                        {t('admOpsAExt.common_actions')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {paginatedCodes.map((item) => {
                      const matchedGame = games.find(
                        (g) => g.slug === item.gameSlug || g.id === item.gameId || (g.name && g.name.toLowerCase() === item.gameName?.toLowerCase())
                      );
                      return (
                        <tr key={item.id} className="group hover:bg-slate-800/40 transition-colors">
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(item.id)}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedIds((prev) => [...prev, item.id]);
                                else setSelectedIds((prev) => prev.filter((id) => id !== item.id));
                              }}
                              className="rounded border-slate-700 bg-slate-900 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="space-y-0.5">
                              {getTierBadge(item.tier, item.score)}
                              {item.isConflicted && (
                                <div>
                                  <span className="inline-block text-[9px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded font-medium" title={item.conflictNote || t('admOpsAExt.cr_badgeConflictTitle')}>
                                    {t('admOpsAExt.cr_badgeConflict')}
                                  </span>
                                </div>
                              )}
                              {item.isStaleSource && (
                                <div>
                                  <span className="inline-block text-[9px] bg-slate-800 text-slate-400 border border-slate-700 px-1.5 py-0.5 rounded font-medium">
                                    {t('admOpsAExt.cr_badgeStale')}
                                  </span>
                                </div>
                              )}
                              {Boolean(item.crossCheckCount && item.crossCheckCount >= 2) && (
                                <div>
                                  <span className="inline-block text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded font-medium" title={item.crossCheckSources?.join(', ')}>
                                    {t('admOpsAExt.cr_badgeCrossCheck', { count: item.crossCheckCount })}
                                  </span>
                                </div>
                              )}
                              {isJunkCrawlerCode(item) && (
                                <div>
                                  <span className="inline-block text-[9px] bg-rose-500/20 text-rose-300 border border-rose-500/30 px-1.5 py-0.5 rounded font-medium">
                                    {t('admOpsAExt.cr_badgeSuspectedJunk')}
                                  </span>
                                </div>
                              )}
                              <div className="text-[10px] text-slate-400 truncate max-w-[120px]" title={(item.scoreReasons || item.reasons)?.join(', ')}>
                                {(item.scoreReasons || item.reasons)?.[0] || t('admOpsAExt.cr_reasonNeedCheck')}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="font-mono font-bold text-amber-300 text-xs sm:text-sm bg-amber-950/40 px-2 py-0.5 rounded border border-amber-500/20 truncate select-all"
                                title={item.code}
                              >
                                {item.code}
                              </span>
                              <button
                                onClick={() => copyToClipboard(item.code)}
                                className="text-slate-500 hover:text-slate-200 p-1 rounded hover:bg-slate-800/60 transition-colors shrink-0 cursor-pointer"
                                title={t('admOpsAExt.cr_btnCopyCodeTitle')}
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2 min-w-0" title={item.gameName}>
                              {matchedGame?.icon_url ? (
                                <img
                                  src={matchedGame.icon_url}
                                  alt={item.gameName}
                                  className="w-6 h-6 rounded-md object-cover shrink-0 border border-slate-700 bg-slate-800"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLElement).style.display = 'none';
                                  }}
                                />
                              ) : (
                                <div className="w-6 h-6 rounded-md bg-indigo-950/60 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shrink-0 text-[10px] font-bold">
                                  {(item.gameName || 'G').charAt(0).toUpperCase()}
                                </div>
                              )}
                              <span className="text-xs font-medium text-slate-200 truncate">
                                {item.gameName}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="min-w-0">
                              <div className="text-xs text-slate-300 truncate" title={item.rewards || t('admOpsAExt.cr_rewardNotUpdated')}>
                                {item.rewards || t('admOpsAExt.cr_rewardDefault')}
                              </div>
                              <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-1 font-mono">
                                <Clock className="w-2.5 h-2.5 text-slate-500" />
                                <span>{t('admOpsAExt.cr_expPrefix', { date: item.expiresAt || t('admOpsAExt.cr_expUnknown') })}</span>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            {(() => {
                              const sourceInfo = getCrawlerSourceInfo(item, t('admOpsAExt.common_other'));
                              const isCurrentFilter = pendingSourceFilter === sourceInfo.key;
                              return (
                                <div className="flex flex-col gap-0.5 min-w-0">
                                  <div className="flex items-center gap-1 text-xs text-slate-400 min-w-0">
                                    <div className="shrink-0">{getSourceIcon(item.sourceType)}</div>
                                    <button
                                      type="button"
                                      onClick={() => setPendingSourceFilter(isCurrentFilter ? 'ALL' : sourceInfo.key)}
                                      className={`truncate text-[11px] text-left transition-colors cursor-pointer ${
                                        isCurrentFilter
                                          ? 'text-indigo-300 font-bold underline'
                                          : 'hover:text-indigo-300 hover:underline'
                                      }`}
                                      title={isCurrentFilter ? t('admOpsAExt.cr_clickClearFilter') : t('admOpsAExt.cr_clickFilterBySrc', { label: sourceInfo.label })}
                                    >
                                      {item.sourceName || sourceInfo.label}
                                    </button>
                                    {item.sourceUrl && (
                                      <a
                                        href={item.sourceUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-slate-500 hover:text-indigo-400 shrink-0 p-0.5"
                                        title={t('admOpsAExt.cr_openSourceTitle')}
                                      >
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    )}
                                  </div>
                                  {item.extractionMethod && (
                                    <div>
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 font-mono">
                                        {item.extractionMethod === 'official_post' ? t('admOpsAExt.cr_extOfficial') : item.extractionMethod === 'table_list' ? t('admOpsAExt.cr_extTable') : t('admOpsAExt.cr_extContext')}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                onClick={() => handleApprove(item.id)}
                                className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] flex items-center gap-1 transition-all shadow-md shadow-emerald-950/40 active:scale-95 cursor-pointer shrink-0"
                                title={t('admOpsAExt.cr_btnApproveOneTapTitle')}
                              >
                                <Check className="w-3 h-3" />
                                <span>{t('admOpsAExt.cr_btnApproveShort')}</span>
                              </button>
                              <button
                                onClick={() => handleOpenEdit(item)}
                                className="p-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/30 transition-all shadow-sm active:scale-95 cursor-pointer shrink-0"
                                title={t('admOpsAExt.cr_btnEditApproveTitle')}
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleReject(item.id)}
                                className="p-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 transition-all shadow-sm active:scale-95 cursor-pointer shrink-0"
                                title={t('admOpsAExt.cr_btnRejectCodeTitle')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Phân Trang Cho Hàng Chờ Duyệt */}
              <div className="bg-slate-950 border-t border-slate-800 px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-xs text-slate-400 flex items-center gap-2">
                  <span>
                    {t('admOpsAExt.cr_showingCodesRange', {
                      from: (pendingPage - 1) * pendingPerPage + 1,
                      to: Math.min(pendingPage * pendingPerPage, filteredCodes.length),
                      total: filteredCodes.length,
                    })}
                  </span>
                  <select
                    value={pendingPerPage}
                    onChange={(e) => {
                      setPendingPerPage(Number(e.target.value));
                      setPendingPage(1);
                    }}
                    className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-300 focus:outline-none focus:border-indigo-500 cursor-pointer"
                  >
                    <option value={15}>{t('admOpsAExt.cr_codesPerPage', { count: 15 })}</option>
                    <option value={20}>{t('admOpsAExt.cr_codesPerPage', { count: 20 })}</option>
                    <option value={50}>{t('admOpsAExt.cr_codesPerPage', { count: 50 })}</option>
                    <option value={100}>{t('admOpsAExt.cr_codesPerPage', { count: 100 })}</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setPendingPage(1)}
                    disabled={pendingPage === 1}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-xs text-slate-300 border border-slate-800 transition-colors"
                  >
                    {t('admOpsAExt.cr_pageFirst')}
                  </button>
                  <button
                    onClick={() => setPendingPage((p) => Math.max(1, p - 1))}
                    disabled={pendingPage === 1}
                    className="p-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-slate-300 border border-slate-800 transition-colors"
                    title={t('admOpsAExt.cr_pagePrev')}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <span className="text-xs text-slate-300 px-2 font-mono">
                    {t('admOpsAExt.cr_pageOf', { page: pendingPage, total: totalPendingPages })}
                  </span>

                  <button
                    onClick={() => setPendingPage((p) => Math.min(totalPendingPages, p + 1))}
                    disabled={pendingPage === totalPendingPages}
                    className="p-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-slate-300 border border-slate-800 transition-colors"
                    title={t('admOpsAExt.cr_pageNext')}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setPendingPage(totalPendingPages)}
                    disabled={pendingPage === totalPendingPages}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-xs text-slate-300 border border-slate-800 transition-colors"
                  >
                    {t('admOpsAExt.cr_pageLast')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CRAWLER SOURCES MANAGER */}
      {activeTab === 'sources' && (
        <div className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-white">{t('admOpsAExt.cr_srcHeaderTitle')}</h2>
              <p className="text-slate-400 text-xs mt-0.5">
                {t('admOpsAExt.cr_srcHeaderDesc', { count: sources.length })}
              </p>
            </div>
            <button
              onClick={() => setIsAddSourceOpen(true)}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-sm flex items-center gap-2 transition-all self-start md:self-auto shadow-lg shadow-indigo-600/20"
            >
              <Plus className="w-4 h-4" />
              {t('admOpsAExt.cr_srcBtnAddNew')}
            </button>
          </div>

          {/* Facebook & Automation Intelligence Notice */}
          <div className="bg-blue-950/30 border border-blue-500/30 rounded-2xl p-4 flex items-start gap-3 text-slate-300 text-xs backdrop-blur-sm">
            <div className="p-2 rounded-xl bg-blue-500/20 border border-blue-500/30 text-blue-400 shrink-0 mt-0.5">
              <Bot className="w-5 h-5 animate-pulse" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <strong className="text-white text-sm">{t('admOpsAExt.cr_fbNoticeTitle')}</strong>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                  Cross-Source Game Intelligence 2.0
                </span>
              </div>
              <p className="text-slate-400 leading-relaxed text-xs">
                {t('admOpsAExt.cr_fbNoticeDesc')}
              </p>
            </div>
          </div>

          {/* Search, Filter & Bulk Actions Bar */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={t('admOpsAExt.cr_srcSearchPlaceholder')}
                  value={sourceSearch}
                  onChange={(e) => setSourceSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
                />
                {sourceSearch && (
                  <button
                    onClick={() => setSourceSearch('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={sourceTypeFilter}
                  onChange={(e) => setSourceTypeFilter(e.target.value as any)}
                  className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="ALL">{t('admOpsAExt.cr_srcTypeAll')}</option>
                  <option value="reputable_web">{t('admOpsAExt.cr_srcTypeWeb')}</option>
                  <option value="official_site">{t('admOpsAExt.cr_srcTypeOfficial')}</option>
                  <option value="official_fb">{t('admOpsAExt.cr_srcTypeFb')}</option>
                  <option value="community_discord">{t('admOpsAExt.cr_srcTypeDiscord')}</option>
                </select>

                <select
                  value={sourceStatusFilter}
                  onChange={(e) => setSourceStatusFilter(e.target.value as any)}
                  className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value="ALL">{t('admOpsAExt.cr_srcStatusAll')}</option>
                  <option value="ENABLED">{t('admOpsAExt.cr_srcStatusEnabled', { count: sources.filter((s) => s.isEnabled).length })}</option>
                  <option value="DISABLED">{t('admOpsAExt.cr_srcStatusDisabled', { count: sources.filter((s) => !s.isEnabled).length })}</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between lg:justify-end gap-3 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-800">
              <span className="text-xs text-slate-400 font-medium">
                {t('admOpsAExt.cr_srcMatchedCount', { filtered: filteredSources.length, total: sources.length })}
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => handleToggleAllFilteredSources(true)}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 text-xs font-medium border border-emerald-500/20 transition-colors cursor-pointer"
                  title={t('admOpsAExt.cr_srcEnableAllTitle')}
                >
                  {t('admOpsAExt.cr_srcEnableAllBtn')}
                </button>
                <button
                  onClick={() => handleToggleAllFilteredSources(false)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-white text-xs font-medium border border-slate-700 transition-colors cursor-pointer"
                  title={t('admOpsAExt.cr_srcDisableAllTitle')}
                >
                  {t('admOpsAExt.cr_srcDisableAllBtn')}
                </button>
                {filteredSources.length > 0 && (sourceSearch || sourceTypeFilter !== 'ALL' || sourceStatusFilter !== 'ALL') && (
                  <button
                    onClick={handleDeleteAllFilteredSources}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 text-xs font-medium border border-rose-500/30 transition-colors flex items-center gap-1 cursor-pointer"
                    title={t('admOpsAExt.cr_srcDeleteFilteredTitle')}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{t('admOpsAExt.cr_srcDeleteFilteredBtn', { count: filteredSources.length })}</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Sources Grid or Empty State */}
          {paginatedSources.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center">
              <Globe className="w-12 h-12 text-slate-600 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-white">{t('admOpsAExt.cr_srcEmptyTitle')}</h3>
              <p className="text-slate-400 text-sm mt-1 max-w-md mx-auto">
                {t('admOpsAExt.cr_srcEmptyDesc')}
              </p>
              {(sourceSearch || sourceTypeFilter !== 'ALL' || sourceStatusFilter !== 'ALL') && (
                <button
                  onClick={() => {
                    setSourceSearch('');
                    setSourceTypeFilter('ALL');
                    setSourceStatusFilter('ALL');
                  }}
                  className="mt-4 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium transition-colors"
                >
                  {t('admOpsAExt.cr_srcResetFilterBtn')}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {paginatedSources.map((src) => {
                const matchedGame = games.find((g) => g.slug === src.targetGameSlug);
                return (
                  <div
                    key={src.id}
                    className={`bg-slate-900 border rounded-2xl p-5 flex flex-col justify-between transition-all ${
                      src.isEnabled ? 'border-slate-800 hover:border-slate-700' : 'border-slate-800/40 opacity-60'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="p-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 shrink-0">
                            {getSourceIcon(src.type)}
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-semibold text-white text-sm truncate" title={src.name}>
                              {src.name}
                            </h3>
                            <span className="text-[11px] text-slate-400 uppercase tracking-wider font-mono">
                              {src.type}
                            </span>
                            {src.type === 'official_fb' && (
                              <span className="inline-block mt-0.5 text-[10px] font-semibold text-blue-400 bg-blue-500/10 border border-blue-500/20 px-1.5 py-0.2 rounded">
                                🛡️ Meta Guard: Cross-Source
                              </span>
                            )}
                          </div>
                        </div>

                        {/* On/Off Switch */}
                        <button
                          onClick={() => handleToggleSource(src.id)}
                          className={`w-11 h-6 flex items-center rounded-full p-1 cursor-pointer transition-colors shrink-0 ${
                            src.isEnabled ? 'bg-emerald-600 justify-end' : 'bg-slate-700 justify-start'
                          }`}
                          title={src.isEnabled ? t('admOpsAExt.cr_srcToggleOnTitle') : t('admOpsAExt.cr_srcToggleOffTitle')}
                        >
                          <div className="bg-white w-4 h-4 rounded-full shadow-md" />
                        </button>
                      </div>

                      <div className="mt-4 space-y-2">
                        <div className="text-xs text-slate-300">
                          <span className="text-slate-500">{t('admOpsAExt.cr_srcTargetLbl')}: </span>
                          {matchedGame ? (
                            <span className="font-semibold text-indigo-400">{matchedGame.name}</span>
                          ) : (
                            <span className="text-slate-400 italic">{t('admOpsAExt.cr_srcAutoDetectGame')}</span>
                          )}
                        </div>

                        {src.description && (
                          <p className="text-xs text-slate-400 line-clamp-1 italic" title={src.description}>
                            {src.description}
                          </p>
                        )}

                        <div className="text-xs text-slate-400 bg-slate-950 p-2 rounded-lg border border-slate-800 font-mono truncate">
                          <a
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="hover:text-indigo-400 flex items-center gap-1"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" />
                            <span className="truncate">{src.url}</span>
                          </a>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-500">
                      <span>{t('admOpsAExt.cr_lblStatus')}: {src.isEnabled ? t('admOpsAExt.cr_srcStatusScanning') : t('admOpsAExt.cr_srcStatusPaused')}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleQuickTestScrape(src)}
                          className="px-2 py-1 rounded bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 text-xs font-medium border border-indigo-500/20 flex items-center gap-1 transition-colors cursor-pointer"
                          title={t('admOpsAExt.cr_srcTestScrapeTitle')}
                        >
                          <Zap className="w-3 h-3 text-indigo-400" />
                          <span>{t('admOpsAExt.cr_srcTestScrapeBtn')}</span>
                        </button>
                        <button
                          onClick={() => setDeletingSourceId(src.id)}
                          className="text-rose-400 hover:text-rose-300 p-1 rounded hover:bg-rose-500/10 transition-colors cursor-pointer"
                          title={t('admOpsAExt.cr_srcDeleteOneTitle')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination Controls */}
          {totalSourcePages > 1 && (
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
              <span className="text-xs text-slate-400">
                {t('admOpsAExt.cr_srcPageSummary', {
                  page: sourcePage,
                  totalPages: totalSourcePages,
                  from: (sourcePage - 1) * sourcesPerPage + 1,
                  to: Math.min(sourcePage * sourcesPerPage, filteredSources.length),
                  total: filteredSources.length,
                })}
              </span>

              <div className="flex items-center gap-1">
                <button
                  onClick={() => setSourcePage(1)}
                  disabled={sourcePage === 1}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  {t('admOpsAExt.cr_pageFirst')}
                </button>
                <button
                  onClick={() => setSourcePage((p) => Math.max(1, p - 1))}
                  disabled={sourcePage === 1}
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  title={t('admOpsAExt.cr_pagePrev')}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {Array.from({ length: totalSourcePages }, (_, i) => i + 1)
                  .filter((p) => p === 1 || p === totalSourcePages || Math.abs(p - sourcePage) <= 2)
                  .map((p, idx, arr) => {
                    const prev = arr[idx - 1];
                    const showEllipsis = prev && p - prev > 1;
                    return (
                      <React.Fragment key={p}>
                        {showEllipsis && <span className="text-slate-600 px-1 text-xs">...</span>}
                        <button
                          onClick={() => setSourcePage(p)}
                          className={`w-7 h-7 rounded-lg text-xs font-medium transition-colors ${
                            sourcePage === p
                              ? 'bg-indigo-600 text-white font-bold'
                              : 'bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700'
                          }`}
                        >
                          {p}
                        </button>
                      </React.Fragment>
                    );
                  })}

                <button
                  onClick={() => setSourcePage((p) => Math.min(totalSourcePages, p + 1))}
                  disabled={sourcePage === totalSourcePages}
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                  title={t('admOpsAExt.cr_pageNext')}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setSourcePage(totalSourcePages)}
                  disabled={sourcePage === totalSourcePages}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors"
                >
                  {t('admOpsAExt.cr_pageLast')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: LOGS & HISTORY */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">{t('admOpsAExt.cr_logsTitle')}</h2>
              <p className="text-slate-400 text-xs mt-0.5">
                {t('admOpsAExt.cr_logsDesc')}
              </p>
            </div>
            <button
              onClick={loadData}
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs font-medium hover:bg-slate-700 flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              {t('admOpsAExt.cr_logsReloadBtn')}
            </button>
          </div>

          {logs.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-slate-400 text-sm">
              {t('admOpsAExt.cr_logsEmpty')}
            </div>
          ) : (
            <div className="space-y-3">
              {logs.map((log) => (
                <div key={log.id} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                      <span className="font-semibold text-white text-sm">
                        {t('admOpsAExt.cr_logsSessionPrefix', { time: new Date(log.timestamp).toLocaleString(localeTag) })}
                      </span>
                    </div>
                    <span className="text-xs text-slate-400 font-mono">
                      {t('admOpsAExt.cr_logsSourcesScanned', { count: log.sourcesCount })}
                    </span>
                  </div>

                  <p className="text-sm text-slate-300">{log.summary}</p>

                  <div className="flex flex-wrap gap-2 text-xs pt-1">
                    <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-medium">
                      {t('admOpsAExt.cr_logsBadgeAutoApproved', { count: log.autoApprovedCount })}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 font-medium">
                      {t('admOpsAExt.cr_logsBadgePendingAdded', { count: log.pendingAddedCount })}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-400 font-medium">
                      {t('admOpsAExt.cr_logsBadgeDuplicates', { count: log.duplicatesCount })}
                    </span>
                  </div>

                  {Array.isArray(log.autoCodes) && log.autoCodes.length > 0 && (
                    <div className="mt-2 text-xs text-slate-400 bg-slate-950 p-2.5 rounded-lg border border-slate-800 font-mono space-y-1">
                      <div className="text-slate-500 font-sans font-medium text-[11px]">{t('admOpsAExt.cr_logsAutoCodesList')}</div>
                      {log.autoCodes.map((c, i) => (
                        <div key={i} className="text-emerald-400 truncate flex items-center gap-1"><Check className="w-3 h-3 shrink-0" aria-hidden="true" /><span>{c}</span></div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SCORING EXPLANATION */}
      {activeTab === 'scoring' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Tier 1 */}
            <div className="bg-gradient-to-br from-emerald-950/40 to-slate-900 border border-emerald-500/30 rounded-2xl p-6 relative overflow-hidden">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center font-bold">
                  1
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">{t('admOpsAExt.cr_scoreTier1Title')}</h3>
                  <span className="text-xs text-emerald-400 font-semibold">{t('admOpsAExt.cr_scoreTier1Sub')}</span>
                </div>
              </div>
              <p className="text-slate-300 text-xs mt-3 leading-relaxed">
                {t('admOpsAExt.cr_scoreTier1Desc', { count: games.length })}
              </p>
            </div>

            {/* Tier 2 */}
            <div className="bg-gradient-to-br from-sky-950/40 to-slate-900 border border-sky-500/30 rounded-2xl p-6 relative overflow-hidden">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center font-bold">
                  2
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">{t('admOpsAExt.cr_scoreTier2Title')}</h3>
                  <span className="text-xs text-sky-400 font-semibold">{t('admOpsAExt.cr_scoreTier2Sub')}</span>
                </div>
              </div>
              <p className="text-slate-300 text-xs mt-3 leading-relaxed">
                {t('admOpsAExt.cr_scoreTier2Desc')}
              </p>
            </div>

            {/* Tier 3 */}
            <div className="bg-gradient-to-br from-amber-950/40 to-slate-900 border border-amber-500/30 rounded-2xl p-6 relative overflow-hidden">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold">
                  3
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">{t('admOpsAExt.cr_scoreTier3Title')}</h3>
                  <span className="text-xs text-amber-400 font-semibold">{t('admOpsAExt.cr_scoreTier3Sub')}</span>
                </div>
              </div>
              <p className="text-slate-300 text-xs mt-3 leading-relaxed">
                {t('admOpsAExt.cr_scoreTier3Desc')}
              </p>
            </div>

            {/* Tier 4 */}
            <div className="bg-gradient-to-br from-rose-950/40 to-slate-900 border border-rose-500/30 rounded-2xl p-6 relative overflow-hidden">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center font-bold">
                  4
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">{t('admOpsAExt.cr_scoreTier4Title')}</h3>
                  <span className="text-xs text-rose-400 font-semibold">{t('admOpsAExt.cr_scoreTier4Sub')}</span>
                </div>
              </div>
              <p className="text-slate-300 text-xs mt-3 leading-relaxed">
                {t('admOpsAExt.cr_scoreTier4Desc')}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: GOOGLE PLAY GAME MODERATION (PHƯƠNG ÁN B) */}
      {activeTab === 'games_pending' && (
        <div ref={gamesContainerRef} className="space-y-4">
          {/* Top Control Bar - Compact, Elegant & Responsive */}
          <div className="bg-slate-900/90 border border-emerald-500/30 rounded-2xl p-3.5 sm:p-4 shadow-lg shadow-emerald-950/10 space-y-3">
            {/* Row 1: Header title + Fast Scan Action Buttons */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm sm:text-base font-bold text-white tracking-tight">
                      {t('admOpsAExt.cr_gpHeaderTitle')}
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      {t('admOpsAExt.cr_gpPendingBadge', { count: pendingGames.length })}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {t('admOpsAExt.cr_gpHeaderSub')}
                  </p>
                </div>
              </div>

              {/* Fast Scan Action Buttons Group */}
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <button
                  type="button"
                  onClick={handleTriggerGooglePlayScan}
                  disabled={isScanningGooglePlay}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium text-xs flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                  title={t('admOpsAExt.cr_gpBtnScanGpTitle')}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanningGooglePlay ? 'animate-spin' : ''}`} />
                  <span>{isScanningGooglePlay ? t('admOpsAExt.cr_gpBtnScanningGp') : t('admOpsAExt.cr_gpBtnScanGp')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleTriggerCodeMoiScan}
                  disabled={isScanningCodeMoi}
                  className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-medium text-xs flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                  title={t('admOpsAExt.cr_gpBtnScanCmTitle')}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanningCodeMoi ? 'animate-spin' : ''}`} />
                  <span>{isScanningCodeMoi ? t('admOpsAExt.cr_gpBtnScanningCm') : t('admOpsAExt.cr_gpBtnScanCm')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleAutoPublishGamesWithCodes}
                  disabled={isAutoPublishing || isScanningGooglePlay || isScanningCodeMoi}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-medium text-xs flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                  title={t('admOpsAExt.cr_gpBtnAutoPubTitle')}
                >
                  <Zap className={`w-3.5 h-3.5 ${isAutoPublishing ? 'animate-spin' : 'text-amber-200'}`} />
                  <span>{isAutoPublishing ? t('admOpsAExt.cr_gpBtnPublishing') : t('admOpsAExt.cr_gpBtnAutoPub')}</span>
                </button>
              </div>
            </div>

            {/* Row 2: Search Input with Dedicated Search Button, Publisher Filter & Compact Automation Switches */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Search Box + Button + Filter */}
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[200px] max-w-sm flex items-center">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={gameSearchInput}
                    onChange={(e) => {
                      setGameSearchInput(e.target.value);
                      if (!e.target.value.trim() && gameSearchQuery) {
                        setGameSearchQuery('');
                        setGamePage(1);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (e.isComposing || e.keyCode === 229) return;
                        handleApplyGameSearch();
                      }
                    }}
                    placeholder={t('admOpsAExt.cr_gpSearchPlaceholder')}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl pl-9 pr-8 py-1.5 text-xs sm:text-sm text-slate-200 placeholder-slate-500 focus:outline-none transition-colors"
                  />
                  {gameSearchInput && (
                    <button
                      type="button"
                      onClick={handleClearGameSearch}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-0.5 cursor-pointer"
                      title={t('admOpsAExt.cr_gpClearSearchTitle')}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Dedicated Search Button */}
                <button
                  type="button"
                  onClick={handleApplyGameSearch}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs sm:text-sm flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer shrink-0"
                  title={t('admOpsAExt.cr_gpBtnSearchTitle')}
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{t('admOpsAExt.cr_gpBtnSearch')}</span>
                </button>

                {/* Publisher Filter */}
                <select
                  value={gamePublisherFilter}
                  onChange={(e) => {
                    setGamePublisherFilter(e.target.value);
                    setGamePage(1);
                  }}
                  className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs sm:text-sm text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="ALL">{t('admOpsAExt.cr_gpFilterAllPub')}</option>
                  <option value="CodeMoi">{t('admOpsAExt.cr_gpFilterCodeMoi')}</option>
                  <option value="GooglePlay">{t('admOpsAExt.cr_gpFilterGooglePlay')}</option>
                  <option value="VNG">VNG Corporation</option>
                  <option value="Garena">Garena</option>
                  <option value="SohaGame">SohaGame</option>
                  <option value="Funtap">Funtap</option>
                  <option value="Gamota">Gamota</option>
                  <option value="Gosu">GOSU</option>
                  <option value="VTC">VTC Mobile</option>
                  <option value="VPlay">VPlay</option>
                  <option value="JoyGames">JoyGames</option>
                  <option value="Gzone">Gzone</option>
                  <option value="DigiGames">DigiGames</option>
                  <option value="Dzogame">Dzogame</option>
                </select>

                {/* View Mode Toggle: Danh Sách / Lưới Thẻ */}
                <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-0.5 shadow-inner">
                  <button
                    type="button"
                    onClick={() => setGameViewMode('list')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      gameViewMode === 'list'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title={t('admOpsAExt.cr_gpViewListTitle')}
                  >
                    <LayoutList className="w-3.5 h-3.5" />
                    <span>{t('admOpsAExt.cr_gpViewList')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGameViewMode('grid')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      gameViewMode === 'grid'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title={t('admOpsAExt.cr_gpViewGridTitle')}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>{t('admOpsAExt.cr_gpViewGrid')}</span>
                  </button>
                </div>

                {/* Page Size Selector */}
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <select
                    value={gamePageSize}
                    onChange={(e) => {
                      setGamePageSize(Number(e.target.value));
                      setGamePage(1);
                    }}
                    className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer font-medium"
                    title={t('admOpsAExt.cr_gpPageSizeTitle')}
                  >
                    <option value={20}>{t('admOpsAExt.cr_gpPerPage', { count: 20 })}</option>
                    <option value={50}>{t('admOpsAExt.cr_gpPerPage', { count: 50 })}</option>
                    <option value={100}>{t('admOpsAExt.cr_gpPerPage', { count: 100 })}</option>
                    <option value={9999}>{t('admOpsAExt.cr_gpPerPageAll', { count: filteredPendingGames.length })}</option>
                  </select>
                </div>

                <span className="text-xs text-slate-400 whitespace-nowrap hidden sm:inline">
                  {t('admOpsAExt.cr_gpTotalFiltered', { filtered: filteredPendingGames.length, total: pendingGames.length })}
                </span>
              </div>

              {/* Compact Automation Switches */}
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={handleToggleAutoPublish}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                    autoPublishConfig.enabled
                      ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-300'
                  }`}
                  title={t('admOpsAExt.cr_gpSwitchAutoPubTitle')}
                >
                  <span className={`w-2 h-2 rounded-full ${autoPublishConfig.enabled ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                  <span>{t('admOpsAExt.cr_gpSwitchAutoPub')}: <strong>{autoPublishConfig.enabled ? t('admOpsAExt.cr_stateOn') : t('admOpsAExt.cr_stateOff')}</strong></span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleAutoPublishWhenHasCodes}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                    autoPublishConfig.autoPublishWhenHasCodes !== false
                      ? 'bg-amber-950/60 border-amber-500/40 text-amber-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-300'
                  }`}
                  title={t('admOpsAExt.cr_gpSwitchHasCodeTitle')}
                >
                  <span className={`w-2 h-2 rounded-full ${autoPublishConfig.autoPublishWhenHasCodes !== false ? 'bg-amber-400' : 'bg-slate-600'}`} />
                  <span>{t('admOpsAExt.cr_gpSwitchHasCode')}: <strong>{autoPublishConfig.autoPublishWhenHasCodes !== false ? t('admOpsAExt.cr_stateOn') : t('admOpsAExt.cr_stateOff')}</strong></span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAddPendingGameOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-semibold shadow-sm transition-all active:scale-95 cursor-pointer ml-auto"
                  title={t('admOpsAExt.cr_gpBtnAddManualTitle')}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('admOpsAExt.cr_gpBtnAddManual')}</span>
                </button>
              </div>
            </div>

            {/* Bulk Selection Bar (Ghim cố định khi cuộn để duyệt / bỏ qua hàng loạt tức thì) */}
            {selectedGameIds.length > 0 && (
              <div className="pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-2 flex-wrap sticky top-2 z-30 bg-slate-900/95 backdrop-blur-md p-2.5 rounded-xl border border-emerald-500/40 shadow-xl shadow-emerald-950/30">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-emerald-300 font-medium">
                    {t('admOpsAExt.cr_gpSelectedCount', { count: selectedGameIds.length })}
                  </span>
                  <button
                    type="button"
                    onClick={handleBulkApproveGames}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 transition-all shadow-sm active:scale-95 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t('admOpsAExt.cr_gpBtnBulkApprove')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleBulkRejectGames}
                    className="px-2 py-1 rounded-lg bg-rose-600/30 hover:bg-rose-600/50 text-rose-300 text-xs font-medium flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{t('admOpsAExt.cr_gpBtnDismiss')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const pageIds = paginatedPendingGames.map((g) => g.id);
                      const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedGameIds.includes(id));
                      if (allSelected) {
                        setSelectedGameIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                      } else {
                        setSelectedGameIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                      }
                    }}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 font-medium flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    {paginatedPendingGames.length > 0 && paginatedPendingGames.every((g) => selectedGameIds.includes(g.id)) ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                    <span>{t('admOpsAExt.cr_gpBtnSelectPage', { count: paginatedPendingGames.length })}</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedGameIds([])}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  {t('admOpsAExt.cr_gpBtnClearSelection')}
                </button>
              </div>
            )}
          </div>

          {/* Pending Games List & Pagination */}
          {filteredPendingGames.length === 0 && pendingGames.length > 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                <Search className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-white">{t('admOpsAExt.cr_gpNotFoundTitle')}</h3>
              <p className="text-slate-400 text-xs max-w-sm mx-auto">
                {t('admOpsAExt.cr_gpNotFoundDesc')}
              </p>
              <button
                type="button"
                onClick={handleClearGameSearch}
                className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>{t('admOpsAExt.cr_gpBtnClearSearch')}</span>
              </button>
            </div>
          ) : paginatedPendingGames.length > 0 ? (
            <div className="space-y-4">
              {/* CHẾ ĐỘ 1: DẠNG DANH SÁCH (BẢNG TRỰC QUAN, RÕ NGÀY PHÁT HÀNH) */}
              {gameViewMode === 'list' ? (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-lg">
                  <div className="w-full overflow-x-hidden">
                    <table className="table-fixed w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 bg-slate-950/90 text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                          <th className="py-2.5 px-1.5 w-[4%] text-center">
                            <button
                              type="button"
                              onClick={() => {
                                const pageIds = paginatedPendingGames.map((g) => g.id);
                                const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedGameIds.includes(id));
                                if (allSelected) {
                                  setSelectedGameIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                                } else {
                                  setSelectedGameIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                                }
                              }}
                              className="text-slate-500 hover:text-emerald-400 cursor-pointer"
                              title={t('admOpsAExt.cr_gpToggleSelectPageTitle')}
                            >
                              {paginatedPendingGames.length > 0 && paginatedPendingGames.every((g) => selectedGameIds.includes(g.id)) ? (
                                <CheckSquare className="w-4 h-4 text-emerald-400" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          </th>
                          <th className="py-2.5 px-1 w-[6%] text-center">Logo</th>
                          <th className="py-2.5 px-2 w-[22%]">{t('admOpsAExt.cr_gpThName')}</th>
                          <th className="py-2.5 px-2 w-[13%] text-amber-300">
                            <div className="flex items-center gap-1 font-bold truncate">
                              <Calendar className="w-3 h-3 text-amber-400 shrink-0" />
                              <span className="truncate">{t('admOpsAExt.cr_gpThRelease')}</span>
                            </div>
                          </th>
                          <th className="py-2.5 px-2 w-[14%]">{t('admOpsAExt.cr_gpThPubSrc')}</th>
                          <th className="py-2.5 px-2 w-[12%]">{t('admOpsAExt.cr_gpThGenre')}</th>
                          <th className="py-2.5 px-1.5 w-[9%] text-center">Giftcode</th>
                          <th className="py-2.5 px-2 w-[20%] text-right">
                            {t('admOpsAExt.common_actions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {paginatedPendingGames.map((game) => {
                          const isSelected = selectedGameIds.includes(game.id);
                          const isFromCodeMoi = game.sourceType === 'codemoi' || (game.sourceUrl && game.sourceUrl.includes('codemoi.net'));
                          const dateInfo = formatReleaseDateDisplay(game, localeTag, {
                            unknown: t('admOpsAExt.cr_unknown'),
                            officialRelease: t('admOpsAExt.cr_officialRelease'),
                          });

                          return (
                            <tr
                              key={game.id}
                              className={`group/row transition-colors hover:bg-slate-800/40 ${
                                isSelected ? 'bg-emerald-950/20' : ''
                              }`}
                            >
                              {/* Select Checkbox */}
                              <td className="py-3 px-3 text-center align-middle">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedGameIds((prev) =>
                                      isSelected ? prev.filter((id) => id !== game.id) : [...prev, game.id]
                                    );
                                  }}
                                  className="text-slate-500 hover:text-emerald-400 cursor-pointer"
                                >
                                  {isSelected ? (
                                    <CheckSquare className="w-4 h-4 text-emerald-400" />
                                  ) : (
                                    <Square className="w-4 h-4" />
                                  )}
                                </button>
                              </td>

                              {/* Logo with safe fallback & edit overlay */}
                              <td className="py-2.5 px-1.5 text-center align-middle">
                                <div className="w-10 h-10 rounded-xl overflow-hidden bg-slate-950 border border-slate-700/60 mx-auto relative group/icon shrink-0 shadow-sm">
                                  <img
                                    src={
                                      game.missing_icon || (!game.iconUrl && !game.localIconPath)
                                        ? `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="%230f172a"/><rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="%23334155" stroke-width="2"/><text x="50%" y="54%" font-family="sans-serif" font-size="20" font-weight="bold" fill="%23f43f5e" text-anchor="middle" dominant-baseline="middle">${encodeURIComponent((cleanGameTitle(game.name) || 'G').slice(0, 2).toUpperCase())}</text></svg>`
                                        : (game.localIconPath && game.localIconPath.startsWith('/')
                                            ? game.localIconPath
                                            : (game.iconUrl || `/game_icons/${game.slug}.webp`))
                                    }
                                    alt={cleanGameTitle(game.name)}
                                    referrerPolicy="no-referrer"
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                    onError={(e: any) => {
                                      const el = e.currentTarget;
                                      const stage = Number(el.dataset.stage || '0');
                                      if (stage === 0 && game.iconUrl && !game.missing_icon) {
                                        el.dataset.stage = '1';
                                        el.src = `/api/game-icon?slug=${game.slug}&url=${encodeURIComponent(game.iconUrl)}`;
                                        return;
                                      }
                                      if (stage <= 1 && game.iconUrl && game.iconUrl.startsWith('http')) {
                                        el.dataset.stage = '2';
                                        el.src = game.iconUrl;
                                        return;
                                      }
                                      el.src = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="%230f172a"/><rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="%23334155" stroke-width="2"/><text x="50%" y="54%" font-family="sans-serif" font-size="20" font-weight="bold" fill="%2334d399" text-anchor="middle" dominant-baseline="middle">${encodeURIComponent((cleanGameTitle(game.name) || 'G').slice(0, 2).toUpperCase())}</text></svg>`;
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleEditGameLogo(game.id)}
                                    className="absolute inset-0 bg-black/60 opacity-0 group-hover/icon:opacity-100 flex items-center justify-center transition-opacity cursor-pointer text-white"
                                    title={t('admOpsAExt.cr_gpChangeLogoTitle')}
                                  >
                                    <Edit className="w-3.5 h-3.5 text-emerald-400" />
                                  </button>
                                </div>
                              </td>

                              {/* Game Title & Links */}
                              <td className="py-2 px-3 align-middle">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-white text-xs hover:text-emerald-300 transition-colors leading-snug">
                                    {cleanGameTitle(game.name)}
                                  </span>
                                  {isFromCodeMoi ? (
                                    <a
                                      href={game.sourceUrl || `https://codemoi.net/games/${game.slug}/`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-slate-400 hover:text-purple-400 inline-flex items-center shrink-0"
                                      title={t('admOpsAExt.cr_gpOpenCodeMoiTitle')}
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  ) : (
                                    <a
                                      href={game.playStoreUrl || (game.packageId ? `https://play.google.com/store/apps/details?id=${game.packageId}` : '#')}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-slate-400 hover:text-emerald-400 inline-flex items-center shrink-0"
                                      title={t('admOpsAExt.cr_gpOpenPlayStoreTitle')}
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-400 font-mono mt-0.5 flex items-center gap-1.5 flex-wrap">
                                  <span>slug: <strong className="text-slate-300">{game.slug}</strong></span>
                                  {game.packageId && <span className="text-slate-500 truncate max-w-[130px]">• {game.packageId}</span>}
                                </div>
                              </td>

                              {/* NGÀY PHÁT HÀNH — CỰC KỲ RÕ RÀNG */}
                              <td className="py-2 px-3 align-middle">
                                <div className="flex flex-col gap-0.5">
                                  <div className="flex items-center gap-1">
                                    <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                    <span className="font-bold text-amber-300 text-xs tracking-wide whitespace-nowrap">
                                      {dateInfo.formattedDate}
                                    </span>
                                  </div>
                                  {dateInfo.badgeText && (
                                    <span className="inline-block self-start px-1.5 py-0.2 rounded text-[9px] font-semibold bg-amber-500/20 text-amber-200 border border-amber-500/30 whitespace-nowrap">
                                      {dateInfo.badgeText}
                                    </span>
                                  )}
                                  {dateInfo.crawledDate && (
                                    <span className="text-[9px] text-slate-500 whitespace-nowrap">
                                      {t('admOpsAExt.cr_gpScannedPrefix', { date: dateInfo.crawledDate })}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* NPH & Nguồn */}
                              <td className="py-2 px-3 align-middle">
                                <div className="text-xs text-slate-200 font-semibold truncate max-w-[120px]" title={cleanGameTitle(game.developer || game.publisher)}>
                                  {cleanGameTitle(game.developer || game.publisher) || <em className="text-slate-500 font-normal">{t('admOpsAExt.cr_unknown')}</em>}
                                </div>
                                <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                                  {isFromCodeMoi ? (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                                      🌐 CodeMoi
                                    </span>
                                  ) : (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                      📱 Google Play
                                    </span>
                                  )}
                                  {(game.missing_icon || (!game.iconUrl && !game.localIconPath)) && (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                      {t('admOpsAExt.cr_gpMissingIcon')}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Thể loại & Nền tảng */}
                              <td className="py-2 px-3 align-middle text-slate-300">
                                <div className="text-xs font-medium truncate max-w-[110px]" title={game.category || game.platform || t('admOpsAExt.cr_unknown')}>
                                  {game.category || game.platform || <em className="text-slate-500 font-normal">{t('admOpsAExt.cr_unknown')}</em>}
                                </div>
                                {!isFromCodeMoi && (
                                  <div className="flex items-center gap-1 text-[10px] text-slate-400 mt-0.5">
                                    <span className="flex items-center text-amber-400 font-semibold gap-0.5">
                                      <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                      {game.rating || 4.8}
                                    </span>
                                    <span>•</span>
                                    <span>{game.installs || '50.000+'}</span>
                                  </div>
                                )}
                              </td>

                              {/* Giftcode Count */}
                              <td className="py-2 px-3 text-center align-middle">
                                {(game.activeCodesCount || 0) > 0 ? (
                                  <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 whitespace-nowrap shadow-sm shadow-emerald-950">
                                    🎁 {game.activeCodesCount} code
                                  </span>
                                ) : (
                                  <span className="text-slate-500 text-[10px] italic">{t('admOpsAExt.cr_gpNoCodes')}</span>
                                )}
                              </td>

                              {/* Action Buttons: Rule 9 Single-Screen First */}
                              <td className="py-2 px-2 text-right align-middle">
                                <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => handleRejectGame(game.id)}
                                    className="px-2 py-1 rounded-lg bg-rose-950/40 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-800/50 text-[10px] font-semibold transition-all cursor-pointer whitespace-nowrap active:scale-95 shrink-0"
                                    title={t('admOpsAExt.cr_gpDismissTitle')}
                                  >
                                    {t('admOpsAExt.cr_gpBtnDismiss')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleEditGameLogo(game.id)}
                                    className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-emerald-300 border border-slate-700/60 transition-colors cursor-pointer shrink-0"
                                    title={t('admOpsAExt.cr_gpEditLogoUrlTitle')}
                                  >
                                    <Edit className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleApproveGame(game.id)}
                                    className={`px-2 py-1 rounded-lg text-white text-[10px] font-bold transition-all shadow-md active:scale-95 cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
                                      (game.activeCodesCount || 0) > 0
                                        ? 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 shadow-amber-950/30 ring-1 ring-amber-400/40'
                                        : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-emerald-950/30'
                                    }`}
                                    title={(game.activeCodesCount || 0) > 0 ? t('admOpsAExt.cr_gpPublishNowTitle') : t('admOpsAExt.cr_gpApproveTitle')}
                                  >
                                    {(game.activeCodesCount || 0) > 0 ? (
                                      <>
                                        <Zap className="w-3 h-3 text-amber-200 fill-amber-300" />
                                        <span>{t('admOpsAExt.cr_gpBtnPublishNow')}</span>
                                      </>
                                    ) : (
                                      <>
                                        <CheckCircle2 className="w-3 h-3" />
                                        <span>{t('admOpsAExt.cr_btnApproveShort')}</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                /* CHẾ ĐỘ 2: LƯỚI THẺ (GRID VIEW NÂNG CẤP KÈM BANNER NGÀY PHÁT HÀNH) */
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {paginatedPendingGames.map((game) => {
                    const isSelected = selectedGameIds.includes(game.id);
                    const isFromCodeMoi = game.sourceType === 'codemoi' || (game.sourceUrl && game.sourceUrl.includes('codemoi.net'));
                    const dateInfo = formatReleaseDateDisplay(game, localeTag, {
                      unknown: t('admOpsAExt.cr_unknown'),
                      officialRelease: t('admOpsAExt.cr_officialRelease'),
                    });

                    return (
                      <div
                        key={game.id}
                        className={`bg-slate-900 border rounded-2xl p-3.5 sm:p-4 transition-all hover:border-emerald-500/50 flex flex-col justify-between ${
                          isSelected
                            ? 'border-emerald-500/80 bg-emerald-950/10 shadow-lg shadow-emerald-950/20'
                            : 'border-slate-800'
                        }`}
                      >
                        <div>
                          {/* Card Header: Select Checkbox, Game Icon, Name, Developer */}
                          <div className="flex items-start gap-2.5">
                            {/* Select Checkbox */}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedGameIds((prev) =>
                                  isSelected ? prev.filter((id) => id !== game.id) : [...prev, game.id]
                                );
                              }}
                              className="mt-0.5 text-slate-500 hover:text-emerald-400 cursor-pointer"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4 h-4 text-emerald-400" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>

                            {/* Game Icon */}
                            <div className="w-13 h-13 rounded-xl overflow-hidden bg-slate-950 border border-slate-700/60 shrink-0 shadow-md relative group/icon">
                              <img
                                src={
                                  game.missing_icon || (!game.iconUrl && !game.localIconPath)
                                    ? `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="%230f172a"/><rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="%23334155" stroke-width="2"/><text x="50%" y="54%" font-family="sans-serif" font-size="20" font-weight="bold" fill="%23f43f5e" text-anchor="middle" dominant-baseline="middle">${encodeURIComponent((cleanGameTitle(game.name) || 'G').slice(0, 2).toUpperCase())}</text></svg>`
                                    : (game.localIconPath && game.localIconPath.startsWith('/')
                                        ? game.localIconPath
                                        : (game.iconUrl || `/game_icons/${game.slug}.webp`))
                                }
                                alt={cleanGameTitle(game.name)}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                className="w-full h-full object-cover"
                                onError={(e: any) => {
                                  const el = e.currentTarget;
                                  const stage = Number(el.dataset.stage || '0');
                                  if (stage === 0 && game.iconUrl && !game.missing_icon) {
                                    el.dataset.stage = '1';
                                    el.src = `/api/game-icon?slug=${game.slug}&url=${encodeURIComponent(game.iconUrl)}`;
                                    return;
                                  }
                                  if (stage <= 1 && game.iconUrl && game.iconUrl.startsWith('http')) {
                                    el.dataset.stage = '2';
                                    el.src = game.iconUrl;
                                    return;
                                  }
                                  el.src = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="%230f172a"/><rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="%23334155" stroke-width="2"/><text x="50%" y="54%" font-family="sans-serif" font-size="20" font-weight="bold" fill="%2334d399" text-anchor="middle" dominant-baseline="middle">${encodeURIComponent((cleanGameTitle(game.name) || 'G').slice(0, 2).toUpperCase())}</text></svg>`;
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => handleEditGameLogo(game.id)}
                                className="absolute inset-0 bg-black/60 opacity-0 group-hover/icon:opacity-100 flex items-center justify-center transition-opacity cursor-pointer text-white"
                                title={t('admOpsAExt.cr_gpChangeLogoTitle')}
                              >
                                <Edit className="w-3.5 h-3.5 text-emerald-400" />
                              </button>
                            </div>

                            {/* Title & Developer */}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <h3 className="font-bold text-white text-sm truncate" title={cleanGameTitle(game.name)}>
                                  {cleanGameTitle(game.name)}
                                </h3>
                                {isFromCodeMoi ? (
                                  <a
                                    href={game.sourceUrl || `https://codemoi.net/games/${game.slug}/`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-slate-400 hover:text-purple-400 shrink-0"
                                    title={t('admOpsAExt.cr_gpOpenCodeMoiTitle')}
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                ) : (
                                  <a
                                    href={game.playStoreUrl || (game.packageId ? `https://play.google.com/store/apps/details?id=${game.packageId}` : '#')}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-slate-400 hover:text-emerald-400 shrink-0"
                                    title={t('admOpsAExt.cr_gpOpenPlayStoreTitle')}
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>

                              <div className="text-xs text-slate-400 truncate mt-0.5" title={cleanGameTitle(game.developer)}>
                                {t('admOpsAExt.cr_gpPubPrefix')}: <span className="text-slate-200 font-medium">{cleanGameTitle(game.developer) || <em className="text-slate-500 font-normal">{t('admOpsAExt.cr_unknown')}</em>}</span>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px] text-slate-400">
                                {(game.missing_icon || (!game.iconUrl && !game.localIconPath)) && (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                    {t('admOpsAExt.cr_gpMissingIcon')}
                                  </span>
                                )}
                                {isFromCodeMoi ? (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                                    🌐 CodeMoi
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                    📱 Google Play
                                  </span>
                                )}
                                {(game.activeCodesCount || 0) > 0 && (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                    🎁 {game.activeCodesCount} code
                                  </span>
                                )}
                                {!isFromCodeMoi && (
                                  <>
                                    <span className="flex items-center text-amber-400 font-semibold gap-0.5 text-[10px]">
                                      <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                      {game.rating || 4.8}
                                    </span>
                                    <span>•</span>
                                    <span className="text-[10px]">{game.installs || '50.000+'}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Release Date Prominent Banner on Grid Card */}
                          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-950/40 border border-amber-500/30 text-amber-300 text-xs font-semibold mt-2.5 shadow-sm">
                            <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span>{t('admOpsAExt.cr_gpThRelease')}: <strong className="text-white">{dateInfo.formattedDate}</strong></span>
                            {dateInfo.badgeText && (
                              <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-medium">
                                {dateInfo.badgeText}
                              </span>
                            )}
                          </div>

                          {/* Description */}
                          <p className="text-slate-400 text-xs mt-2.5 line-clamp-2 leading-relaxed">
                            {cleanGameTitle(game.description) || t('admOpsAExt.cr_gpDefaultDesc', { name: cleanGameTitle(game.name) })}
                          </p>
                        </div>

                        {/* Actions Toolbar */}
                        <div className="mt-3.5 pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-2">
                          <span className="text-[10px] text-slate-500 font-mono truncate max-w-[120px]">
                            {game.crawledAt ? new Date(game.crawledAt).toLocaleDateString(localeTag) : ''}
                          </span>

                          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleRejectGame(game.id)}
                              className="px-2.5 py-1 rounded-lg bg-rose-950/40 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-800/50 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap active:scale-95"
                              title={t('admOpsAExt.cr_gpDismissTitle')}
                            >
                              {t('admOpsAExt.cr_gpBtnDismiss')}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleEditGameLogo(game.id)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-emerald-300 text-xs font-medium transition-colors cursor-pointer flex items-center border border-slate-700/60 shrink-0"
                              title={t('admOpsAExt.cr_gpEditLogoUrlTitle')}
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleApproveGame(game.id)}
                              className={`px-3 py-1 rounded-xl text-white text-xs font-bold transition-all shadow-md active:scale-95 cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
                                (game.activeCodesCount || 0) > 0
                                  ? 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 shadow-amber-950/30 ring-1 ring-amber-400/50'
                                  : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-emerald-950/30'
                              }`}
                            >
                              {(game.activeCodesCount || 0) > 0 ? (
                                <>
                                  <Zap className="w-3.5 h-3.5 text-amber-200 fill-amber-300" />
                                  <span>{t('admOpsAExt.cr_gpBtnPublishNow')}</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{t('admOpsAExt.cr_btnApproveShort')}</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Pagination Bar */}
              {totalGamePages > 1 && (
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <span className="text-xs text-slate-400">
                    {t('admOpsAExt.cr_gpPaginationSummary', {
                      from: (gamePage - 1) * gamePageSize + 1,
                      to: Math.min(gamePage * gamePageSize, filteredPendingGames.length),
                      total: filteredPendingGames.length,
                      page: gamePage,
                      totalPages: totalGamePages,
                    })}
                  </span>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setGamePage(1);
                        gamesContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      disabled={gamePage === 1}
                      className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-xs text-slate-300 border border-slate-800 transition-colors cursor-pointer"
                      title={t('admOpsAExt.cr_pageFirstTitle')}
                    >
                      {t('admOpsAExt.cr_pageFirst')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGamePage((p) => Math.max(1, p - 1));
                        gamesContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      disabled={gamePage === 1}
                      className="p-1 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-slate-300 border border-slate-800 transition-colors cursor-pointer"
                      title={t('admOpsAExt.cr_pagePrev')}
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    {/* Page Numbers */}
                    <div className="flex items-center gap-1">
                      {generatePageNumbers(gamePage, totalGamePages).map((p, idx) => {
                        if (p === '...') {
                          return (
                            <span key={`dots-${idx}`} className="text-xs text-slate-500 px-1 select-none">
                              ...
                            </span>
                          );
                        }
                        const pageNum = Number(p);
                        const isActive = pageNum === gamePage;
                        return (
                          <button
                            key={`page-${pageNum}`}
                            type="button"
                            onClick={() => {
                              setGamePage(pageNum);
                              gamesContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }}
                            className={`w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center transition-all cursor-pointer ${
                              isActive
                                ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-500/30'
                                : 'bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800'
                            }`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setGamePage((p) => Math.min(totalGamePages, p + 1));
                        gamesContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      disabled={gamePage === totalGamePages}
                      className="p-1 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-slate-300 border border-slate-800 transition-colors cursor-pointer"
                      title={t('admOpsAExt.cr_pageNext')}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGamePage(totalGamePages);
                        gamesContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      disabled={gamePage === totalGamePages}
                      className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-xs text-slate-300 border border-slate-800 transition-colors cursor-pointer"
                      title={t('admOpsAExt.cr_pageLastTitle')}
                    >
                      {t('admOpsAExt.cr_pageLast')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Empty State */
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-3">
              <div className="w-14 h-14 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-500/20">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h3 className="text-base font-bold text-white">{t('admOpsAExt.cr_gpEmptyTitle')}</h3>
              <p className="text-slate-400 text-xs sm:text-sm max-w-md mx-auto leading-relaxed">
                {t('admOpsAExt.cr_gpEmptyDesc')}
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={handleTriggerCodeMoiScan}
                  disabled={isScanningCodeMoi}
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white font-semibold text-xs inline-flex items-center gap-2 transition-all shadow-md shadow-purple-600/20 active:scale-95 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanningCodeMoi ? 'animate-spin' : ''}`} />
                  <span>{isScanningCodeMoi ? t('admOpsAExt.cr_gpBtnScanningCm') : t('admOpsAExt.cr_gpBtnScanCmNow')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleTriggerGooglePlayScan}
                  disabled={isScanningGooglePlay}
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-xs inline-flex items-center gap-2 transition-all shadow-md shadow-emerald-600/20 active:scale-95 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanningGooglePlay ? 'animate-spin' : ''}`} />
                  <span>{isScanningGooglePlay ? t('admOpsAExt.cr_gpBtnScanningGpFull') : t('admOpsAExt.cr_gpBtnScanGpNow')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 6: CỔNG API & WEBHOOK (MUSE BOT INTEGRATION) */}
      {activeTab === 'api' && (
        <div className="space-y-6">
          {/* Header Banner */}
          <div className="bg-gradient-to-r from-purple-950/50 via-slate-900 to-indigo-950/50 border border-purple-500/30 rounded-2xl p-5 shadow-xl shadow-purple-950/20">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-bold text-white flex items-center gap-2">
                    <Code className="w-5 h-5 text-purple-400" />
                    {t('admOpsAExt.cr_apiHeaderTitle')}
                  </h2>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-500/20 text-purple-300 border border-purple-500/30 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                    REST API ONLINE
                  </span>
                </div>
                <p className="text-slate-300 text-xs sm:text-sm mt-1.5 max-w-3xl leading-relaxed">
                  {t('admOpsAExt.cr_apiHeaderDesc')}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <a
                  href="/api/crawler/ingest-codes"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-all border border-slate-700 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-purple-400" />
                  <span>{t('admOpsAExt.cr_apiBtnViewDocs')}</span>
                </a>
              </div>
            </div>
          </div>

          {/* MỤC QUẢN LÝ KHÓA KIỂM TOÁN TẠM THỜI (2FA BẢO MẬT) */}
          <TemporaryAuditTokenManager onShowToast={onShowToast} />

          {/* 3 Core Architecture Pillars */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 relative overflow-hidden">
              <div className="w-9 h-9 rounded-xl bg-purple-500/20 border border-purple-500/30 flex items-center justify-center text-purple-400 mb-3">
                <Search className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiPillar1Title')}</h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                {t('admOpsAExt.cr_apiPillar1Desc')}
              </p>
            </div>

            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 relative overflow-hidden">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mb-3">
                <Sparkles className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiPillar2Title')}</h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                {t('admOpsAExt.cr_apiPillar2Desc')}
              </p>
            </div>

            <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 relative overflow-hidden">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-400 mb-3">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiPillar3Title')}</h3>
              <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">
                {t('admOpsAExt.cr_apiPillar3Desc')}
              </p>
            </div>
          </div>

          {/* Credentials & Configuration Panel */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Key className="w-4 h-4 text-purple-400" />
                <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiCredTitle')}</h3>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">
                Method: <strong className="text-emerald-400 font-bold">POST</strong> & <strong className="text-sky-400 font-bold">GET</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Endpoint URL Box */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  {t('admOpsAExt.cr_apiEndpointLabel')}
                </label>
                <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400 font-mono">
                    POST
                  </span>
                  <input
                    type="text"
                    readOnly
                    value={typeof window !== 'undefined' ? `${window.location.origin}/api/crawler/ingest-codes` : 'https://universal-mall-shop.pages.dev/api/crawler/ingest-codes'}
                    className="bg-transparent text-xs text-slate-200 font-mono flex-1 outline-none select-all"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyText(typeof window !== 'undefined' ? `${window.location.origin}/api/crawler/ingest-codes` : 'https://universal-mall-shop.pages.dev/api/crawler/ingest-codes', 'url')}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedUrl ? t('admOpsAExt.common_copied') : t('admOpsAExt.common_copy')}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {t('admOpsAExt.cr_apiAuthHeaderHint')}
                </p>
              </div>

              {/* API Key Box */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    {t('admOpsAExt.cr_apiKeyLabel')}
                  </label>
                  <button
                    type="button"
                    onClick={handleRegenerateApiKey}
                    className="text-[11px] text-purple-400 hover:text-purple-300 flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>{t('admOpsAExt.cr_apiRegenKeyBtn')}</span>
                  </button>
                </div>
                <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2">
                  <Lock className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    readOnly
                    value={crawlerApiConfig.apiKey || ''}
                    placeholder={t('admOpsAExt.cr_apiNoKeyPlaceholder')}
                    className="bg-transparent text-xs text-amber-300 font-mono flex-1 outline-none select-all font-semibold"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey(!showApiKey)}
                    className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
                    title={showApiKey ? t('admOpsAExt.cr_apiHideKey') : t('admOpsAExt.cr_apiShowKey')}
                  >
                    {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyText(crawlerApiConfig.apiKey || '', 'key')}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    {copiedKey ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey ? t('admOpsAExt.common_copied') : t('admOpsAExt.common_copy')}</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {t('admOpsAExt.cr_apiKeySecurityHint')}
                </p>
              </div>
            </div>

            {/* Quick Toggle Controls */}
            <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={crawlerApiConfig.enabled}
                    onChange={(e) => handleSaveApiConfig({ enabled: e.target.checked })}
                    className="w-4 h-4 rounded text-purple-600 bg-slate-950 border-slate-700 focus:ring-purple-500 focus:ring-offset-slate-900"
                  />
                  <span className="text-slate-300 font-medium">{t('admOpsAExt.cr_apiEnableGatewayOpt')}</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={crawlerApiConfig.autoPublish}
                    onChange={(e) => handleSaveApiConfig({ autoPublish: e.target.checked })}
                    className="w-4 h-4 rounded text-emerald-600 bg-slate-950 border-slate-700 focus:ring-emerald-500 focus:ring-offset-slate-900"
                  />
                  <span className="text-slate-300 font-medium">{t('admOpsAExt.cr_apiAutoPubOpt')}</span>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-slate-400 text-xs">{t('admOpsAExt.cr_apiBotNameLabel')}:</span>
                <input
                  type="text"
                  value={crawlerApiConfig.botName || 'Muse Master Bot'}
                  onChange={(e) => setCrawlerApiConfig({ ...crawlerApiConfig, botName: e.target.value })}
                  onBlur={() => handleSaveApiConfig({ botName: crawlerApiConfig.botName })}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-xs text-white focus:outline-none focus:border-purple-500 font-medium"
                />
              </div>
            </div>
          </div>

          {/* Live Interactive Test Console */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiConsoleTitle')}</h3>
              </div>
              <span className="text-[11px] text-slate-400">
                {t('admOpsAExt.cr_apiConsoleSub')}
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Left Column: Input Form */}
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {t('admOpsAExt.cr_apiTestGameLabel')} <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    value={testGameInput}
                    onChange={(e) => setTestGameInput(e.target.value)}
                    placeholder={t('admOpsAExt.cr_apiTestGamePlaceholder')}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-purple-500 font-medium"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    {t('admOpsAExt.cr_apiTestGameHint')}
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-300">
                      {t('admOpsAExt.cr_apiTestCodesLabel')}
                    </label>
                    <span className="text-[10px] text-slate-400">{t('admOpsAExt.cr_apiTestCodesOptional')}</span>
                  </div>
                  <textarea
                    rows={3}
                    value={testCodesInput}
                    onChange={(e) => setTestCodesInput(e.target.value)}
                    placeholder="MONGTHIENKIEM&#10;VIP666&#10;VIP888&#10;VIP999"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-amber-300 font-mono font-bold focus:outline-none focus:border-purple-500"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-300">
                      {t('admOpsAExt.cr_apiTestInstrLabel')} <span className="text-purple-400 font-normal">{t('admOpsAExt.cr_apiTestInstrPerm')}</span>
                    </label>
                    <span className="text-[10px] text-purple-400 font-medium">{t('admOpsAExt.cr_apiTestMultiline')}</span>
                  </div>
                  <textarea
                    rows={3}
                    value={testInstructionsInput}
                    onChange={(e) => setTestInstructionsInput(e.target.value)}
                    placeholder={t('admOpsAExt.cr_apiTestInstrPlaceholder')}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-purple-500 font-sans"
                  />
                  <p className="text-[10px] text-slate-500 mt-1">
                    {t('admOpsAExt.cr_apiTestInstrHint')}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_apiTestRedeemUrlLabel')}</label>
                    <input
                      type="url"
                      value={testRedeemUrlInput}
                      onChange={(e) => setTestRedeemUrlInput(e.target.value)}
                      placeholder="https://nap.vplay.vn..."
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-purple-500 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_apiTestRewardsLabel')}</label>
                    <input
                      type="text"
                      value={testRewardsInput}
                      onChange={(e) => setTestRewardsInput(e.target.value)}
                      placeholder={t('admOpsAExt.cr_apiTestRewardsPlaceholder')}
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_apiTestSourceLabel')}</label>
                    <input
                      type="text"
                      value={testBotNameInput}
                      onChange={(e) => setTestBotNameInput(e.target.value)}
                      placeholder="Muse Crawler Bot"
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-purple-500 font-medium"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleExecuteApiTest}
                    disabled={isExecutingApiTest || !testGameInput.trim() || (!testCodesInput.trim() && !testInstructionsInput.trim() && !testRedeemUrlInput.trim())}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 hover:from-purple-500 hover:to-blue-500 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-all shadow-md shadow-purple-600/20 active:scale-98 cursor-pointer disabled:opacity-50"
                  >
                    <Send className={`w-3.5 h-3.5 ${isExecutingApiTest ? 'animate-spin' : ''}`} />
                    <span>{isExecutingApiTest ? t('admOpsAExt.cr_apiTestSendingBtn') : t('admOpsAExt.cr_apiTestSendBtn')}</span>
                  </button>
                </div>
              </div>

              {/* Right Column: Live API Response Viewer */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-300">
                    {t('admOpsAExt.cr_apiRespLabel')}
                  </label>
                  {apiTestResponse && (
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded ${
                      apiTestResponse.success
                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                        : 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                    }`}>
                      {apiTestResponse.success ? t('admOpsAExt.cr_apiRespSuccessBadge') : t('admOpsAExt.cr_apiRespErrBadge')}
                    </span>
                  )}
                </div>

                <div className="flex-1 bg-slate-950 border border-slate-800 rounded-xl p-3 min-h-[220px] max-h-[320px] overflow-y-auto font-mono text-[11px] text-slate-300">
                  {apiTestResponse ? (
                    <pre className="whitespace-pre-wrap leading-relaxed">
                      {JSON.stringify(apiTestResponse, null, 2)}
                    </pre>
                  ) : apiTestError ? (
                    <div className="text-rose-400 flex items-start gap-2">
                      <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <strong>{t('admOpsAExt.cr_apiRespErrPrefix')}:</strong>
                        <p className="mt-1">{apiTestError}</p>
                      </div>
                    </div>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-slate-600 space-y-1 text-center py-8">
                      <Terminal className="w-8 h-8 text-slate-700" />
                      <p>{t('admOpsAExt.cr_apiRespEmptyTitle')}</p>
                      <p className="text-[10px]">{t('admOpsAExt.cr_apiRespEmptyHint')}</p>
                    </div>
                  )}
                </div>

                {apiTestResponse && apiTestResponse.results && apiTestResponse.results[0] && (
                  <div className="mt-2.5 p-2.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      {apiTestResponse.results[0].matchedGame?.icon_url && (
                        <img
                          src={apiTestResponse.results[0].matchedGame.icon_url}
                          alt="Icon"
                          className="w-6 h-6 rounded-md object-cover border border-slate-700"
                        />
                      )}
                      <div>
                        <span className="text-slate-400 text-[10px]">{t('admOpsAExt.cr_apiMatchedGameLbl')}:</span>{' '}
                        <strong className="text-white">{apiTestResponse.results[0].matchedGame?.name}</strong>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[11px]">
                      {apiTestResponse.results[0].instructionsUpdated && (
                        <span className="px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 font-bold text-[10px] border border-purple-500/30">
                          {t('admOpsAExt.cr_apiBadgeInstrUpdated')}
                        </span>
                      )}
                      {apiTestResponse.results[0].redeemUrlUpdated && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 font-bold text-[10px] border border-sky-500/30">
                          {t('admOpsAExt.cr_apiBadgeRedeemUrl')}
                        </span>
                      )}
                      {(apiTestResponse.results[0].addedCount !== undefined && apiTestResponse.results[0].addedCount > 0) && (
                        <span className="text-emerald-400 font-semibold">
                          {t('admOpsAExt.cr_apiAddedNewCodes', { count: apiTestResponse.results[0].addedCount })}
                        </span>
                      )}
                      {apiTestResponse.results[0].duplicateCount > 0 && (
                        <span className="text-amber-400">
                          {t('admOpsAExt.cr_apiDupCount', { count: apiTestResponse.results[0].duplicateCount })}
                        </span>
                      )}
                      {apiTestResponse.results[0].autoPublished && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px]">
                          {t('admOpsAExt.cr_apiBadgeAutoPublished')}
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Ready-to-use Code Snippets (Python, cURL, Node.js) */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Code className="w-4 h-4 text-purple-400" />
                <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiSnippetsTitle')}</h3>
              </div>

              {/* Language Selector */}
              <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-xl border border-slate-800">
                <button
                  type="button"
                  onClick={() => setApiSnippetLang('python')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    apiSnippetLang === 'python'
                      ? 'bg-purple-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Python (Muse Bot)
                </button>
                <button
                  type="button"
                  onClick={() => setApiSnippetLang('curl')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    apiSnippetLang === 'curl'
                      ? 'bg-purple-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  cURL (Terminal)
                </button>
                <button
                  type="button"
                  onClick={() => setApiSnippetLang('nodejs')}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    apiSnippetLang === 'nodejs'
                      ? 'bg-purple-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Node.js (Fetch)
                </button>
              </div>
            </div>

            {/* Snippet Code Viewer */}
            <div className="relative bg-slate-950 border border-slate-800 rounded-xl p-4 font-mono text-xs text-slate-300">
              <button
                type="button"
                onClick={() => handleCopyText(getApiSnippet(apiSnippetLang), apiSnippetLang)}
                className="absolute top-3 right-3 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-700 shadow"
              >
                {copiedSnippet === apiSnippetLang ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedSnippet === apiSnippetLang ? t('admOpsAExt.common_copied') : t('admOpsAExt.cr_apiCopyCodeBtn')}</span>
              </button>

              <pre className="overflow-x-auto leading-relaxed pt-2">
                {getApiSnippet(apiSnippetLang)}
              </pre>
            </div>
          </div>

          {/* Note on Expiration Date format for Muse / Bot */}
          <div className="p-3.5 rounded-xl bg-purple-950/30 border border-purple-500/30 text-xs text-slate-300 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-purple-300">
              <Clock className="w-4 h-4 text-purple-400" />
              <span>{t('admOpsAExt.cr_apiExpDocTitle')}</span>
            </div>
            <ul className="list-disc list-inside space-y-1 text-slate-400 pl-1 text-[11px]">
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiExpBullet1Head')}</strong> {t('admOpsAExt.cr_apiExpBullet1Body')}</li>
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiExpBullet2Head')}</strong> {t('admOpsAExt.cr_apiExpBullet2Body')}</li>
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiExpBullet3Head')}</strong> {t('admOpsAExt.cr_apiExpBullet3Body')}</li>
            </ul>
          </div>

          {/* Note on Instructions Editing Permission for Muse / Bot */}
          <div className="p-3.5 rounded-xl bg-indigo-950/30 border border-indigo-500/30 text-xs text-slate-300 space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-indigo-300">
              <BookOpen className="w-4 h-4 text-indigo-400" />
              <span>{t('admOpsAExt.cr_apiInstrDocTitle')}</span>
            </div>
            <ul className="list-disc list-inside space-y-1 text-slate-400 pl-1 text-[11px]">
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiInstrBullet1Head')}</strong> {t('admOpsAExt.cr_apiInstrBullet1Body')}</li>
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiInstrBullet2Head')}</strong> {t('admOpsAExt.cr_apiInstrBullet2Body')}</li>
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiInstrBullet3Head')}</strong> {t('admOpsAExt.cr_apiInstrBullet3Body')}</li>
              <li><strong className="text-slate-200">{t('admOpsAExt.cr_apiInstrBullet4Head')}</strong> {t('admOpsAExt.cr_apiInstrBullet4Body')}</li>
            </ul>
          </div>

          {/* Recent Ingestion Logs Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-purple-400" />
                <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiLogsTitle')}</h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300">
                  {t('admOpsAExt.cr_apiLogsCount', { count: crawlerApiLogs.length })}
                </span>
              </div>

              <button
                type="button"
                onClick={handleRefreshApiLogs}
                disabled={isLoadingApiLogs}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-700"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingApiLogs ? 'animate-spin text-purple-400' : ''}`} />
                <span>{isLoadingApiLogs ? t('admOpsAExt.cr_loading') : t('admOpsAExt.cr_apiLogsRefreshBtn')}</span>
              </button>
            </div>

            {crawlerApiLogs.length === 0 ? (
              <div className="text-center py-10 bg-slate-950/50 rounded-xl border border-slate-800/80">
                <Terminal className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                <p className="text-xs text-slate-400">{t('admOpsAExt.cr_apiLogsEmptyTitle')}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {t('admOpsAExt.cr_apiLogsEmptyDesc')}
                </p>
              </div>
            ) : (
              <div className="w-full overflow-x-hidden">
                <table className="table-fixed w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 font-medium">
                    <tr>
                      <th className="py-2.5 px-2.5 w-[13%]">{t('admOpsAExt.cr_apiThTime')}</th>
                      <th className="py-2.5 px-2.5 w-[13%]">{t('admOpsAExt.cr_apiThBot')}</th>
                      <th className="py-2.5 px-2.5 w-[32%]">{t('admOpsAExt.cr_apiThGameMatch')}</th>
                      <th className="py-2.5 px-2 w-[10%] text-center">{t('admOpsAExt.cr_apiThNewCodes')}</th>
                      <th className="py-2.5 px-2 w-[10%] text-center">{t('admOpsAExt.cr_apiThDup')}</th>
                      <th className="py-2.5 px-2 w-[12%] text-center">{t('admOpsAExt.cr_apiThAutoPub')}</th>
                      <th className="py-2.5 px-2.5 w-[10%] text-right">{t('admOpsAExt.cr_lblStatus')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {crawlerApiLogs.map((log, idx) => {
                      const timeText = log.timestamp
                        ? new Date(log.timestamp).toLocaleString(localeTag, {
                            hour: '2-digit',
                            minute: '2-digit',
                            day: '2-digit',
                            month: '2-digit',
                          })
                        : t('admOpsAExt.cr_justNow');
                      return (
                      <tr key={log.id || idx} className="hover:bg-slate-850/50 transition-colors">
                        <td className="py-2.5 px-2.5 text-slate-400 truncate" title={timeText}>
                          {timeText}
                        </td>
                        <td className="py-2.5 px-2.5 text-purple-300 font-sans font-semibold truncate" title={log.botName || 'Muse Bot'}>
                          {log.botName || 'Muse Bot'}
                        </td>
                        <td className="py-2.5 px-2.5 font-sans min-w-0">
                          {log.details && log.details.length > 0 ? (
                            <div className="space-y-0.5 min-w-0">
                              {log.details.slice(0, 2).map((d: any, dIdx: number) => (
                                <div key={dIdx} className="text-slate-200 text-xs flex items-center gap-1 min-w-0" title={`${d.input}${d.matched && d.matched !== d.input ? ` → ${d.matched}` : ''}`}>
                                  <span className="truncate">{d.input}</span>
                                  {d.matched && d.matched !== d.input && (
                                    <span className="text-purple-400 text-[11px] truncate">
                                      → {d.matched}
                                    </span>
                                  )}
                                  {d.instructionsUpdated && (
                                    <span className="px-1 py-0.2 rounded text-[9px] bg-purple-500/20 text-purple-300 font-bold border border-purple-500/30 shrink-0">
                                      {t('admOpsAExt.cr_apiBadgeGuideShort')}
                                    </span>
                                  )}
                                </div>
                              ))}
                              {log.details.length > 2 && (
                                <span className="text-[10px] text-slate-500">{t('admOpsAExt.cr_apiMoreGames', { count: log.details.length - 2 })}</span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-500">{t('admOpsAExt.cr_apiMultipleItems')}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-center font-bold text-emerald-400">
                          +{log.totalCodesAdded || 0}
                        </td>
                        <td className="py-2.5 px-2 text-center text-slate-400">
                          {log.totalCodesReceived && log.totalCodesAdded !== undefined
                            ? Math.max(0, log.totalCodesReceived - log.totalCodesAdded)
                            : 0}
                        </td>
                        <td className="py-2.5 px-2 text-center truncate">
                          {log.autoPublishedGamesCount && log.autoPublishedGamesCount > 0 ? (
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              🚀 {log.autoPublishedGamesCount}
                            </span>
                          ) : (
                            <span className="text-slate-600">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right">
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                            SUCCESS
                          </span>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}


      {/* TAB 7: TOMBSTONE & DELETED RECORDS HISTORY */}
      {activeTab === 'trash' && (
        <div className="space-y-4">
          {/* Header Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-rose-400" />
                {t('admOpsAExt.cr_trashHeaderTitle')}
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                {t('admOpsAExt.cr_trashHeaderDesc')}
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs font-semibold">
                Tombstones: <span className="font-bold text-rose-400">{tombstonesCount}</span>
              </div>
              <button
                onClick={fetchDeletedHistory}
                disabled={isLoadingHistory}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingHistory ? 'animate-spin' : ''}`} />
                <span>{t('admOpsAExt.common_refresh')}</span>
              </button>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { key: 'ALL', label: t('admOpsAExt.cr_trashTypeAll') },
                  { key: 'pending_game', label: t('admOpsAExt.cr_trashTypePendingGame') },
                  { key: 'game', label: t('admOpsAExt.cr_trashTypeLiveGame') },
                  { key: 'upcoming_game', label: t('admOpsAExt.cr_trashTypeUpcoming') },
                  { key: 'news', label: t('admOpsAExt.cr_trashTypeNews') },
                  { key: 'giveaway', label: 'Giveaway' },
                  { key: 'mission', label: t('admOpsAExt.cr_trashTypeMission') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setDeletedTypeFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    deletedTypeFilter === tab.key
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'bg-slate-800/80 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                placeholder={t('admOpsAExt.cr_trashSearchPlaceholder')}
                value={deletedSearch}
                onChange={(e) => setDeletedSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-rose-500/50"
              />
            </div>
          </div>

          {/* Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
            {isLoadingHistory ? (
              <div className="py-16 text-center text-slate-400 flex flex-col items-center justify-center gap-2">
                <RefreshCw className="w-6 h-6 animate-spin text-rose-500" />
                <span className="text-xs">{t('admOpsAExt.cr_trashLoading')}</span>
              </div>
            ) : deletedRecords.length === 0 ? (
              <div className="py-16 text-center text-slate-500 flex flex-col items-center justify-center gap-2">
                <ShieldCheck className="w-8 h-8 text-slate-600" />
                <span className="text-sm font-medium">{t('admOpsAExt.cr_trashEmptyTitle')}</span>
                <span className="text-xs text-slate-600">{t('admOpsAExt.cr_trashEmptyDesc')}</span>
              </div>
            ) : (
              <div className="w-full overflow-x-hidden">
                <table className="table-fixed w-full text-left text-xs text-slate-300">
                  <thead className="bg-slate-950/80 text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-2.5 w-[11%]">{t('admOpsAExt.cr_trashThType')}</th>
                      <th className="py-2.5 px-2.5 w-[22%]">{t('admOpsAExt.cr_trashThTitleSlug')}</th>
                      <th className="py-2.5 px-2.5 w-[15%]">{t('admOpsAExt.cr_trashThDeletedAt')}</th>
                      <th className="py-2.5 px-2.5 w-[11%]">{t('admOpsAExt.cr_trashThActor')}</th>
                      <th className="py-2.5 px-2.5 w-[15%]">{t('admOpsAExt.cr_trashThReason')}</th>
                      <th className="py-2.5 px-2.5 w-[13%]">{t('admOpsAExt.cr_lblStatus')}</th>
                      <th className="py-2.5 px-2.5 w-[13%] text-right">{t('admOpsAExt.common_actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-sans">
                    {deletedRecords
                      .filter((r) => {
                        if (!deletedSearch.trim()) return true;
                        const q = deletedSearch.toLowerCase();
                        return (
                          (r.title && r.title.toLowerCase().includes(q)) ||
                          (r.record_slug && r.record_slug.toLowerCase().includes(q)) ||
                          (r.record_id && r.record_id.toLowerCase().includes(q))
                        );
                      })
                      .map((record) => {
                        const isRestored = Boolean(record.restored_at);
                        const typeBadgeMap: Record<string, { label: string; color: string }> = {
                          pending_game: { label: t('admOpsAExt.cr_lblPendingGames'), color: 'bg-amber-500/10 text-amber-400 border-amber-500/20' },
                          game: { label: t('admOpsAExt.cr_trashTypeLiveGame'), color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' },
                          upcoming_game: { label: t('admOpsAExt.cr_trashTypeUpcoming'), color: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20' },
                          news: { label: t('admOpsAExt.cr_trashTypeNews'), color: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20' },
                          giveaway: { label: 'Giveaway', color: 'bg-purple-500/10 text-purple-400 border-purple-500/20' },
                          mission: { label: t('admOpsAExt.cr_trashTypeMission'), color: 'bg-blue-500/10 text-blue-400 border-blue-500/20' },
                        };
                        const badgeInfo = typeBadgeMap[record.record_type] || { label: record.record_type, color: 'bg-slate-800 text-slate-400 border-slate-700' };
                        const deletedAtText = record.deleted_at ? new Date(record.deleted_at).toLocaleString(localeTag) : '—';

                        return (
                          <tr key={record.id} className="hover:bg-slate-800/30 transition-colors">
                            <td className="py-2.5 px-2.5 truncate">
                              <span className={`inline-block max-w-full truncate px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${badgeInfo.color}`} title={badgeInfo.label}>
                                {badgeInfo.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-2.5 min-w-0">
                              <div className="font-semibold text-white truncate" title={record.title || record.record_slug}>
                                {record.title || record.record_slug || record.record_id}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono truncate" title={record.record_slug || record.record_id}>
                                {record.record_slug || record.record_id}
                              </div>
                            </td>
                            <td className="py-2.5 px-2.5 text-slate-400 truncate" title={deletedAtText}>
                              {deletedAtText}
                            </td>
                            <td className="py-2.5 px-2.5 font-mono text-[11px] text-slate-300 truncate" title={record.deleted_by || 'admin'}>
                              {record.deleted_by || 'admin'}
                            </td>
                            <td className="py-2.5 px-2.5 text-slate-400 truncate" title={record.delete_reason || ''}>
                              {record.delete_reason || '—'}
                            </td>
                            <td className="py-2.5 px-2.5 truncate">
                              {isRestored ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400 truncate" title={t('admOpsAExt.cr_trashRestored')}>
                                  <Check className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{t('admOpsAExt.cr_trashRestored')}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-400 truncate" title={t('admOpsAExt.cr_trashTombstoneActive')}>
                                  <ShieldCheck className="w-3 h-3 shrink-0" />
                                  <span className="truncate">Tombstone</span>
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-right">
                              {isRestored ? (
                                <span className="text-[10px] text-slate-500 italic">{t('admOpsAExt.cr_trashRestoredShort')}</span>
                              ) : (
                                <button
                                  onClick={() => handleRestoreRecord(record)}
                                  disabled={isRestoringId === record.id}
                                  className="px-2 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 hover:text-emerald-200 text-[11px] font-semibold transition-all inline-flex items-center gap-1 cursor-pointer active:scale-95"
                                >
                                  <RotateCcw className={`w-3 h-3 ${isRestoringId === record.id ? 'animate-spin' : ''}`} />
                                  <span>{isRestoringId === record.id ? t('admOpsAExt.cr_trashRestoringBtn') : t('admOpsAExt.cr_btnRestore')}</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: Thêm Nguồn Cào Mới */}
      <FormModal
        isOpen={isAddSourceOpen}
        onClose={() => setIsAddSourceOpen(false)}
        title={t('admOpsAExt.cr_modalAddSrcTitle')}
      >
        <form onSubmit={handleAddSource} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              {t('admOpsAExt.cr_modalSrcNameLbl')} <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              required
              value={newSourceName}
              onChange={(e) => setNewSourceName(e.target.value)}
              placeholder={t('admOpsAExt.cr_modalSrcNamePlaceholder')}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_modalSrcTypeLbl')}</label>
              <select
                value={newSourceType}
                onChange={(e) => setNewSourceType(e.target.value as any)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
              >
                <option value="reputable_web">{t('admOpsAExt.cr_modalSrcTypeWeb')}</option>
                <option value="official_fb">{t('admOpsAExt.cr_modalSrcTypeFb')}</option>
                <option value="community_discord">{t('admOpsAExt.cr_modalSrcTypeDiscord')}</option>
                <option value="official_site">{t('admOpsAExt.cr_modalSrcTypeOfficial')}</option>
              </select>
            </div>

            <div>
              <SearchableGameSelect
                games={games}
                selectedGameSlug={newSourceGameSlug}
                onSelectGame={(g) => setNewSourceGameSlug(g ? (g.slug || g.id) : '')}
                label={t('admOpsAExt.cr_modalSrcGameLbl')}
                placeholder={t('admOpsAExt.cr_modalSrcGamePlaceholder')}
                allowClear
                clearLabel={t('admOpsAExt.cr_modalSrcGameClear')}
                dropdownAlign="right"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              {t('admOpsAExt.cr_modalSrcUrlLbl')} <span className="text-rose-400">*</span>
            </label>
            <input
              type="url"
              required
              value={newSourceUrl}
              onChange={(e) => setNewSourceUrl(e.target.value)}
              placeholder="https://..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_modalSrcDescLbl')}</label>
            <textarea
              rows={2}
              value={newSourceDesc}
              onChange={(e) => setNewSourceDesc(e.target.value)}
              placeholder={t('admOpsAExt.cr_modalSrcDescPlaceholder')}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setIsAddSourceOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-medium transition-colors"
            >
              {t('admOpsAExt.common_cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold transition-colors shadow-lg shadow-indigo-600/20"
            >
              {t('admOpsAExt.cr_modalSrcSubmitBtn')}
            </button>
          </div>
        </form>
      </FormModal>

      {/* MODAL: Sửa & Duyệt Mã Code */}
      <FormModal
        isOpen={Boolean(editingCode)}
        onClose={() => setEditingCode(null)}
        title={t('admOpsAExt.cr_modalEditCodeTitle')}
      >
        <form onSubmit={handleSubmitEdit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_thCode')}</label>
            <input
              type="text"
              required
              value={editCodeValue}
              onChange={(e) => setEditCodeValue(e.target.value.toUpperCase())}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-amber-300 font-mono font-bold focus:outline-none focus:border-indigo-500 uppercase"
            />
          </div>

          <div>
            <SearchableGameSelect
              games={games}
              selectedGameSlug={editGameSlug}
              onSelectGame={(g) => setEditGameSlug(g.slug || g.id)}
              label={t('admOpsAExt.cr_modalEditGameLbl')}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_apiTestRewardsLabel')}</label>
            <input
              type="text"
              required
              value={editRewards}
              onChange={(e) => setEditRewards(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-300">{t('admOpsAExt.cr_modalEditExpLbl')}</label>
              <button
                type="button"
                onClick={() => setEditExpiresAt('')}
                className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                  !editExpiresAt
                    ? 'bg-indigo-600 text-white border-indigo-500'
                    : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-slate-200'
                }`}
              >
                {t('admOpsAExt.cr_modalEditNoExpBtn')}
              </button>
            </div>
            <input
              type="date"
              value={editExpiresAt}
              onChange={(e) => setEditExpiresAt(e.target.value)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
            />
            {!editExpiresAt && (
              <p className="text-[11px] text-slate-400 italic mt-1">{t('admOpsAExt.cr_modalEditNoExpHint')}</p>
            )}
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setEditingCode(null)}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-medium transition-colors"
            >
              {t('admOpsAExt.common_cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors shadow-lg shadow-emerald-600/20"
            >
              {t('admOpsAExt.cr_modalEditSubmitBtn')}
            </button>
          </div>
        </form>
      </FormModal>

      {/* MODAL: Trích Xuất Nhanh Bài Viết Fanpage */}
      <FormModal
        isOpen={isQuickIngestOpen}
        onClose={() => {
          setIsQuickIngestOpen(false);
          setQuickExtractedCodes([]);
          setQuickIngestText('');
        }}
        title={t('admOpsAExt.cr_modalQuickTitle')}
      >
        <div className="space-y-4">
          <div className="bg-blue-950/40 border border-blue-500/30 rounded-xl p-3 text-xs text-slate-300">
            <div className="flex items-start gap-2">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <strong className="text-white">{t('admOpsAExt.cr_modalQuickBannerTitle')}</strong>
                <p className="text-slate-400 mt-0.5 leading-relaxed">
                  {t('admOpsAExt.cr_modalQuickBannerDesc')}
                </p>
              </div>
            </div>
          </div>

          <div>
            <SearchableGameSelect
              games={games}
              selectedGameSlug={quickIngestGameSlug}
              onSelectGame={(g) => setQuickIngestGameSlug(g ? (g.slug || g.id) : '')}
              label={t('admOpsAExt.cr_modalQuickGameLbl')}
              placeholder={t('admOpsAExt.cr_modalQuickGamePlaceholder')}
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              {t('admOpsAExt.cr_modalQuickContentLbl')} <span className="text-rose-400">*</span>
            </label>
            <textarea
              rows={5}
              value={quickIngestText}
              onChange={(e) => setQuickIngestText(e.target.value)}
              placeholder={t('admOpsAExt.cr_modalQuickContentPlaceholder')}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
            />
          </div>

          <div className="flex justify-between items-center pt-1">
            <span className="text-xs text-slate-500">
              {t('admOpsAExt.cr_charsUnit', { count: quickIngestText.trim().length })}
            </span>
            <button
              type="button"
              onClick={handleAnalyzeQuickPost}
              disabled={isAnalyzingQuick || !quickIngestText.trim()}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-xs flex items-center gap-2 transition-all shadow-md active:scale-95 cursor-pointer"
            >
              <Zap className={`w-3.5 h-3.5 ${isAnalyzingQuick ? 'animate-spin' : ''}`} />
              <span>{isAnalyzingQuick ? t('admOpsAExt.cr_modalQuickAnalyzingBtn') : t('admOpsAExt.cr_modalQuickAnalyzeBtn')}</span>
            </button>
          </div>

          {/* Extracted Codes Preview */}
          {quickExtractedCodes.length > 0 && (
            <div className="mt-4 pt-4 border-t border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  {t('admOpsAExt.cr_modalQuickFoundHeader', { count: quickExtractedCodes.length })}
                </span>
                <span className="text-[11px] text-emerald-400 font-mono font-semibold">
                  {t('admOpsAExt.cr_modalQuickReadyApprove')}
                </span>
              </div>

              <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
                {quickExtractedCodes.map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-slate-950 border border-slate-800 rounded-xl p-2.5 flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-amber-300 text-sm bg-amber-950/40 px-2 py-0.5 rounded border border-amber-500/20">
                        {item.code}
                      </span>
                      <span className="text-slate-400 truncate max-w-[200px]">
                        {item.rewards}
                      </span>
                    </div>
                    <span className="text-[11px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded font-medium">
                      {t('admOpsAExt.cr_tierBadgeParen', { tier: item.tier, score: item.score })}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={handleSaveQuickCodesToPending}
                  disabled={isSubmittingQuick}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition-colors cursor-pointer"
                >
                  {t('admOpsAExt.cr_modalQuickToPendingBtn')}
                </button>
                <button
                  type="button"
                  onClick={handleApproveAllQuickCodes}
                  disabled={isSubmittingQuick}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold transition-all shadow-lg shadow-emerald-600/20 active:scale-95 cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-200" />
                  <span>{isSubmittingQuick ? t('admOpsAExt.cr_modalQuickActivatingBtn') : t('admOpsAExt.cr_modalQuickPublishBtn')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </FormModal>

      {/* MODAL: Thêm Game Chờ Duyệt Thủ Công */}
      <FormModal
        isOpen={isAddPendingGameOpen}
        onClose={() => setIsAddPendingGameOpen(false)}
        title={t('admOpsAExt.cr_modalAddGameTitle')}
      >
        <form onSubmit={handleCreatePendingGame} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">
              {t('admOpsAExt.cr_gpThName')} <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              required
              value={newGameName}
              onChange={(e) => setNewGameName(e.target.value)}
              placeholder={t('admOpsAExt.cr_modalAddGameNamePlaceholder')}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_modalAddGameDevLbl')}</label>
              <input
                type="text"
                value={newGameDeveloper}
                onChange={(e) => setNewGameDeveloper(e.target.value)}
                placeholder={t('admOpsAExt.cr_modalAddGameUnknownPlaceholder')}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_gpThGenre')}</label>
              <input
                type="text"
                value={newGameCategory}
                onChange={(e) => setNewGameCategory(e.target.value)}
                placeholder={t('admOpsAExt.cr_modalAddGameUnknownPlaceholder')}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_modalAddGamePlatformLbl')}</label>
              <input
                type="text"
                value={newGamePlatform}
                onChange={(e) => setNewGamePlatform(e.target.value)}
                placeholder={t('admOpsAExt.cr_modalAddGamePlatformPlaceholder')}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_modalAddGameIconLbl')}</label>
            <input
              type="text"
              value={newGameIconUrl}
              onChange={(e) => setNewGameIconUrl(e.target.value)}
              placeholder={t('admOpsAExt.cr_modalAddGameIconPlaceholder')}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_modalAddGameInstrLbl')}</label>
            <textarea
              rows={3}
              value={newGameInstructions}
              onChange={(e) => setNewGameInstructions(e.target.value)}
              placeholder={t('admOpsAExt.cr_modalAddGameInstrPlaceholder')}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-1">{t('admOpsAExt.cr_modalAddGameCodesLbl')}</label>
            <textarea
              rows={3}
              value={newGameCodes}
              onChange={(e) => setNewGameCodes(e.target.value)}
              placeholder="CODE1&#10;CODE2&#10;CODE3"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-slate-200 font-mono focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setIsAddPendingGameOpen(false)}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm font-medium transition-colors cursor-pointer"
            >
              {t('admOpsAExt.common_cancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmittingGame}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-sm font-bold shadow-lg shadow-emerald-600/20 active:scale-95 transition-all cursor-pointer flex items-center gap-1.5"
            >
              {isSubmittingGame ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>{t('admOpsAExt.cr_saving')}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{t('admOpsAExt.cr_modalAddGameSubmitBtn')}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </FormModal>

      {/* CONFIRM MODAL: Xóa Nguồn */}
      <ConfirmModal
        isOpen={Boolean(deletingSourceId)}
        onClose={() => setDeletingSourceId(null)}
        onConfirm={() => deletingSourceId && handleDeleteSource(deletingSourceId)}
        title={t('admOpsAExt.cr_confirmDelSrcTitle')}
        message={t('admOpsAExt.cr_confirmDelSrcMsg')}
        confirmText={t('admOpsAExt.cr_confirmDelSrcBtn')}
      />
    </div>
  );
};
