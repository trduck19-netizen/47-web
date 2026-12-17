import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { getAdminAuthHeaders } from '../utils/adminAuthHeaders';
import { appConfirm, appPrompt } from '../../utils/appDialog';
import {
  Newspaper,
  Plus,
  Sparkles,
  Search,
  Eye,
  Trash2,
  Edit,
  Clock,
  Gift,
  Flame,
  CheckCircle2,
  Globe,
  RefreshCw,
  ExternalLink,
  Bot,
  Calendar,
  Save,
  X,
  FileText,
  Gamepad2,
  Share2,
  Image,
  ImageIcon,
  TrendingUp,
  Bold,
  Heading2,
  Heading3,
  List,
  Quote,
  Upload,
  Check,
  Zap,
  ClipboardPaste,
  AlertCircle,
  Info,
  Layers,
  StopCircle,
  Play,
  CheckCircle,
  Settings,
  Send,
  Radio,
  History,
  Bell,
  Sliders,
  AlertTriangle,
} from 'lucide-react';
import { NewsArticle } from '../../types/game';
import { newsService } from '../../services/newsService';
import { NewsDetailModal } from '../../components/NewsDetailModal';
import type { NewsAutoSource, NewsScheduleConfig, NewsCrawlLogItem } from '../../types/newsAutomation';
import { adminDataService } from '../services/adminDataService';
import { dataService } from '../../services/dataService';
import { SearchableGameSelect } from '../components/ui/SearchableGameSelect';
import { GameAdminRecord } from '../types/adminTypes';
import { smartVietnameseMatch, normalizeVietnamese } from '../../utils/textUtils';
import { compressImageFile, optimizeImageUrl, formatBytes } from '../../utils/imageCompressor';
import { isSpamOrAdArticle } from '../../utils/newsFilterUtils';
import { AdminGameEventsSubModule } from './AdminGameEventsSubModule';
import { gameEventService } from '../../services/gameEventService';
import { useModalEscape } from '../../hooks/useModalEscape';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

interface NewsModuleProps {
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const NewsModule: React.FC<NewsModuleProps> = ({ onShowToast }) => {
  const { t, language, formatNumber } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const [mainSubTab, setMainSubTab] = useState<'news' | 'events' | 'pending'>(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.toLowerCase();
      if (hash.includes('tab=events') || hash.includes('/events') || hash === '#/events' || hash === '#events' || hash.includes('su-kien')) return 'events';
      if (hash.includes('tab=pending') || hash.includes('/pending')) return 'pending';
    }
    return 'news';
  });
  const [gameEventsCount, setGameEventsCount] = useState(() => ({
    published: gameEventService.getPublishedEvents().length,
    pending: gameEventService.getPendingEvents().length,
  }));
  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [games, setGames] = useState<GameAdminRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'PUBLISHED' | 'DRAFT' | 'SCHEDULED'>('all');
  const [isSyncing, setIsSyncing] = useState(false);

  // Edit / Create Modal state
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingArticle, setEditingArticle] = useState<Partial<NewsArticle>>({});
  const [codeInputValue, setCodeInputValue] = useState('');
  const [tagInputValue, setTagInputValue] = useState('');
  const [galleryInputValue, setGalleryInputValue] = useState('');
  const [activeEditorTab, setActiveEditorTab] = useState<'edit' | 'preview'>('edit');
  const [isCompressingCover, setIsCompressingCover] = useState(false);
  const [isCompressingGallery, setIsCompressingGallery] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [coverValidation, setCoverValidation] = useState<{
    status: 'idle' | 'validating' | 'valid' | 'invalid';
    message?: string;
  }>({ status: 'valid' });
  const contentTextareaRef = useRef<HTMLTextAreaElement>(null);
  const coverFileInputRef = useRef<HTMLInputElement>(null);
  const galleryFileInputRef = useRef<HTMLInputElement>(null);

    // Listen to subtab changes from AdminSidebar or URL hash
  useEffect(() => {
    const handleSubTabChange = (e: any) => {
      if (e?.detail && ['news', 'events', 'pending'].includes(e.detail)) {
        setMainSubTab(e.detail);
      }
    };
    const handleHash = () => {
      const hash = window.location.hash.toLowerCase();
      if (hash.includes('tab=events') || hash.includes('/events') || hash === '#/events' || hash === '#events' || hash.includes('su-kien')) {
        setMainSubTab('events');
      } else if (hash.includes('tab=pending') || hash.includes('/pending')) {
        setMainSubTab('pending');
      } else if (hash.includes('news') && !hash.includes('tab=')) {
        setMainSubTab('news');
      }
    };
    window.addEventListener('pine_admin_news_subtab', handleSubTabChange);
    window.addEventListener('hashchange', handleHash);
    return () => {
      window.removeEventListener('pine_admin_news_subtab', handleSubTabChange);
      window.removeEventListener('hashchange', handleHash);
    };
  }, []);

  const handleSelectSubTab = (tab: 'news' | 'events' | 'pending') => {
    setMainSubTab(tab);
    if (typeof window !== 'undefined') {
      if (tab === 'events') {
        window.location.hash = '#/news?tab=events';
      } else if (tab === 'pending') {
        window.location.hash = '#/news?tab=pending';
      } else {
        window.location.hash = '#/news';
      }
    }
  };

  // Live cover_url validation using Image() preload & anti-derivation regex
  useEffect(() => {
    const rawCover = (editingArticle.cover_url || '').trim();
    if (!rawCover) {
      setCoverValidation({ status: 'valid' });
      return;
    }

    const BANNED_PATTERNS = [
      /moi-va-huong-dan/i,
      /huong-dan-cach-nhap/i,
      /tong-hop-giftcode/i,
      /cam-nang/i,
      /tat-tan-tat/i,
      /bang-xep-hang/i,
      /danh-sach-code/i,
    ];
    for (const p of BANNED_PATTERNS) {
      if (p.test(rawCover)) {
        setCoverValidation({
          status: 'invalid',
          message: t('admOpsAExt.nw_errCoverDerived'),
        });
        return;
      }
    }

    if (rawCover.startsWith('data:') || rawCover.startsWith('blob:')) {
      setCoverValidation({ status: 'valid' });
      return;
    }

    setCoverValidation({ status: 'validating' });
    let active = true;
    const img = new window.Image();
    img.onload = () => {
      if (!active) return;
      setCoverValidation({ status: 'valid' });
    };
    img.onerror = () => {
      if (!active) return;
      setCoverValidation({
        status: 'invalid',
        message: t('admOpsAExt.nw_errCover404'),
      });
    };
    img.src = rawCover;

    return () => {
      active = false;
    };
  }, [editingArticle.cover_url, t]);

  // AI Generator Modal state
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [aiMode, setAiMode] = useState<'rewrite' | 'bulk' | 'template'>('bulk');
  const [aiSelectedGame, setAiSelectedGame] = useState<GameAdminRecord | null>(null);
  const [aiTopicType, setAiTopicType] = useState<'codes' | 'update' | 'guide' | 'event'>('codes');
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);

  // AI Rewrite from Link/Content state
  const [crawlUrlInput, setCrawlUrlInput] = useState('');
  const [crawlRawContent, setCrawlRawContent] = useState('');
  const [isCrawlingUrl, setIsCrawlingUrl] = useState(false);
  const [crawledData, setCrawledData] = useState<{
    title?: string;
    excerpt?: string;
    cover_url?: string;
    content?: string;
    codes?: string[];
    images?: string[];
  } | null>(null);

  // Bulk Links Scanner & Batch Generator state
  const [bulkUrlsInput, setBulkUrlsInput] = useState<string>('');
  const [bulkPostStatus, setBulkPostStatus] = useState<'PUBLISHED' | 'DRAFT'>('PUBLISHED');
  const [bulkAutoDetectGame, setBulkAutoDetectGame] = useState<boolean>(true);
  const [bulkUseGameLogo, setBulkUseGameLogo] = useState<boolean>(true);
  const [isBulkRunning, setIsBulkRunning] = useState<boolean>(false);
  const [bulkProgress, setBulkProgress] = useState<{
    current: number;
    total: number;
    successCount: number;
    errorCount: number;
  }>({ current: 0, total: 0, successCount: 0, errorCount: 0 });

  interface BulkResultItem {
    id: string;
    url: string;
    status: 'pending' | 'crawling' | 'rewriting' | 'success' | 'error';
    title?: string;
    gameName?: string;
    gameSlug?: string;
    gameIcon?: string;
    codesCount?: number;
    createdArticleId?: string;
    createdArticleSlug?: string;
    errorMsg?: string;
  }
  const [bulkResults, setBulkResults] = useState<BulkResultItem[]>([]);
  const bulkAbortRef = useRef<boolean>(false);

  // Automation & Scheduling Modal state
  const [isAutomationModalOpen, setIsAutomationModalOpen] = useState(false);
  const [automationActiveTab, setAutomationActiveTab] = useState<'sources' | 'schedule' | 'logs'>('sources');
  const [autoSources, setAutoSources] = useState<NewsAutoSource[]>([]);
  const [scheduleConfig, setScheduleConfig] = useState<NewsScheduleConfig>(newsService.getScheduleConfig());
  const [crawlLogs, setCrawlLogs] = useState<NewsCrawlLogItem[]>([]);
  const [isTriggeringAutoCrawl, setIsTriggeringAutoCrawl] = useState(false);

  // New Source Form modal
  const [isAddingSource, setIsAddingSource] = useState(false);
  const [newSourceForm, setNewSourceForm] = useState<Partial<NewsAutoSource>>({
    name: '',
    url: '',
    type: 'website',
    crawlFrequencyMinutes: 60,
    autoDetectGame: true,
    useGameLogoAsCover: true,
    status: 'ACTIVE',
  });
  const [newSourceKeywordsInput, setNewSourceKeywordsInput] = useState(() => t('admOpsAExt.nw_defaultSourceKeywords'));

  // Spam Cleanup state
  const [isCleaningSpam, setIsCleaningSpam] = useState(false);
  const [isSpamConfirmModalOpen, setIsSpamConfirmModalOpen] = useState(false);

  useModalEscape(isEditorOpen, () => setIsEditorOpen(false));
  useModalEscape(isAiModalOpen, () => setIsAiModalOpen(false));
  useModalEscape(isAutomationModalOpen, () => setIsAutomationModalOpen(false));
  useModalEscape(isSpamConfirmModalOpen, () => setIsSpamConfirmModalOpen(false));
  useModalEscape(isPreviewOpen, () => setIsPreviewOpen(false));

  // Load initial data
  const loadData = () => {
    const list = newsService.getAllArticles();
    setArticles(list);
    const adminGames = adminDataService.getGames();
    setGames(adminGames);
    setAutoSources(newsService.getAutoSources());
    setScheduleConfig(newsService.getScheduleConfig());
    setCrawlLogs(newsService.getCrawlLogs());
  };

  useEffect(() => {
    loadData();
    // Tự động kéo dữ liệu tin tức mới nhất từ Cloudflare D1 về trang Admin
    newsService.syncFromServer().then(() => {
      loadData();
    }).catch(() => {});
    adminDataService.fetchFromCloudflareKV().then(() => {
      loadData();
    }).catch(() => {});

    const handleNewsUpdate = () => {
      setArticles(newsService.getAllArticles());
      setAutoSources(newsService.getAutoSources());
      setScheduleConfig(newsService.getScheduleConfig());
      setCrawlLogs(newsService.getCrawlLogs());
    };
    const handleEventsUpdate = () => {
      setGameEventsCount({
        published: gameEventService.getPublishedEvents().length,
        pending: gameEventService.getPendingEvents().length,
      });
    };
    window.addEventListener('pine_news_updated', handleNewsUpdate);
    window.addEventListener('pine_game_events_updated', handleEventsUpdate);
    return () => {
      window.removeEventListener('pine_news_updated', handleNewsUpdate);
      window.removeEventListener('pine_game_events_updated', handleEventsUpdate);
    };
  }, []);

  // Filtered articles
  const filteredArticles = useMemo(() => {
    return articles.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const matches = smartVietnameseMatch(
          [a.title, a.excerpt, a.game_name || '', ...(a.tags || [])],
          searchQuery
        );
        if (!matches) return false;
      }
      return true;
    });
  }, [articles, statusFilter, searchQuery]);

  // Statistics
  const stats = useMemo(() => {
    const totalViews = articles.reduce((acc, a) => acc + (a.views || 0), 0);
    const totalCodes = articles.reduce((acc, a) => acc + (a.codes?.length || 0), 0);
    const publishedCount = articles.filter((a) => a.status === 'PUBLISHED').length;
    const scheduledCount = articles.filter((a) => a.status === 'SCHEDULED').length;
    const draftCount = articles.filter((a) => a.status === 'DRAFT').length;
    const featuredCount = articles.filter((a) => a.is_featured).length;
    return { total: articles.length, totalViews, totalCodes, publishedCount, scheduledCount, draftCount, featuredCount };
  }, [articles]);

  // Danh sách bài viết bị phát hiện là rác / phụ kiện / quảng cáo
  const detectedSpamArticles = useMemo(() => {
    return articles
      .map((a) => {
        const res = isSpamOrAdArticle(a.title, `${a.excerpt || ''} ${a.content || ''}`, a.slug);
        return { article: a, isSpam: res.isSpam, reason: res.reason };
      })
      .filter((item) => item.isSpam);
  }, [articles]);

  // Xử lý dọn dẹp bài rác 1 chạm
  const handleConfirmCleanupSpam = async () => {
    setIsCleaningSpam(true);
    try {
      const result = await newsService.cleanupSpamArticles();
      setArticles(newsService.getAllArticles());
      setIsSpamConfirmModalOpen(false);
      onShowToast(
        t('admOpsAExt.nw_toastSpamCleanTitle'),
        t('admOpsAExt.nw_toastSpamCleanDesc', { count: result.deletedCount }),
        'success'
      );
    } catch (err: any) {
      onShowToast(t('admOpsAExt.nw_toastSpamCleanErrTitle'), err?.message || t('admOpsAExt.nw_errSpamClean'), 'error');
    } finally {
      setIsCleaningSpam(false);
    }
  };

  // Handle open create new article
  const handleOpenCreate = () => {
    const newId = `news_${Date.now()}`;
    setEditingArticle({
      id: newId,
      slug: `tin-tuc-game-${Date.now().toString().slice(-6)}`,
      title: '',
      excerpt: '',
      content: '',
      cover_url: '',
      gallery_urls: [],
      virtual_views: 120,
      views_growth_rate: 1.0,
      author: 'Pine Universal Mall Editorial',
      views: 0,
      read_time_minutes: 3,
      is_featured: false,
      is_hot: false,
      status: 'PUBLISHED',
      codes: [],
      tags: ['Giftcode', 'GameMobile'],
      published_at: new Date().toISOString(),
    });
    setCodeInputValue('');
    setTagInputValue('Giftcode, GameMobile');
    setGalleryInputValue('');
    setActiveEditorTab('edit');
    setIsEditorOpen(true);
  };

  // Handle open edit article
  const handleOpenEdit = (article: NewsArticle) => {
    setEditingArticle({
      ...article,
      gallery_urls: article.gallery_urls || [],
      virtual_views: article.virtual_views !== undefined ? article.virtual_views : 0,
      views_growth_rate: article.views_growth_rate !== undefined ? article.views_growth_rate : 1.0,
    });
    setCodeInputValue('');
    setTagInputValue(article.tags?.join(', ') || '');
    setGalleryInputValue('');
    setActiveEditorTab('edit');
    setIsEditorOpen(true);
  };

  // Insert text at cursor position in content textarea
  const insertTextAtCursor = (textToInsert: string) => {
    const textarea = contentTextareaRef.current;
    const current = editingArticle.content || '';
    if (!textarea) {
      setEditingArticle({ ...editingArticle, content: current + '\n' + textToInsert });
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const nextContent = current.substring(0, start) + textToInsert + current.substring(end);
    setEditingArticle({ ...editingArticle, content: nextContent });
    setTimeout(() => {
      textarea.focus();
      textarea.setSelectionRange(start + textToInsert.length, start + textToInsert.length);
    }, 0);
  };

  // Format ISO date string for datetime-local input
  const formatForDatetimeLocal = (isoString?: string) => {
    if (!isoString) {
      const d = new Date(Date.now() + 60 * 60 * 1000);
      d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
      return d.toISOString().slice(0, 16);
    }
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '';
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16);
  };

  const setScheduledPresetHours = (hours: number) => {
    const d = new Date(Date.now() + hours * 60 * 60 * 1000);
    setEditingArticle((prev) => ({
      ...prev,
      scheduled_publish_at: d.toISOString(),
    }));
  };

  const setScheduledPresetMorning = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    setEditingArticle((prev) => ({
      ...prev,
      scheduled_publish_at: d.toISOString(),
    }));
  };

  const setScheduledPresetEvening = () => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(20, 0, 0, 0);
    setEditingArticle((prev) => ({
      ...prev,
      scheduled_publish_at: d.toISOString(),
    }));
  };

  // Kích hoạt xuất bản ngay lập tức một bài viết đang trong lịch hẹn đăng
  const handlePublishScheduledNow = async (article: NewsArticle) => {
    if (await appConfirm(t('admOpsAExt.nw_confirmPublishNow', { title: article.title }))) {
      await newsService.publishScheduledArticleNow(article.id);
      setArticles(newsService.getAllArticles());
      onShowToast(t('admOpsAExt.nw_toastPublishedNowTitle'), t('admOpsAExt.nw_toastPublishedNowDesc', { title: article.title }), 'success');
      newsService.syncArticlesToCloudflare();
    }
  };

  // Upload & compress cover image from computer
  const handleCoverFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      onShowToast(t('admOpsAExt.nw_errInvalidFormatTitle'), t('admOpsAExt.nw_errSelectImageCover'), 'error');
      return;
    }

    setIsCompressingCover(true);
    try {
      const res = await compressImageFile(file, {
        maxWidth: 1400,
        maxHeight: 900,
        quality: 0.82,
        format: 'image/webp',
      });

      setEditingArticle((prev) => ({
        ...prev,
        cover_url: res.dataUrl,
      }));

      onShowToast(
        t('admOpsAExt.nw_toastCoverCompressedTitle'),
        t('admOpsAExt.nw_toastCoverCompressedDesc', {
          orig: formatBytes(res.originalSize),
          comp: formatBytes(res.compressedSize),
          saved: res.savedPercent,
        }),
        'success'
      );
    } catch (err: any) {
      onShowToast(t('admOpsAExt.nw_errCompressTitle'), err?.message || t('admOpsAExt.nw_errCompressDesc'), 'error');
    } finally {
      setIsCompressingCover(false);
      if (coverFileInputRef.current) coverFileInputRef.current.value = '';
    }
  };

  // Upload & compress gallery image from computer
  const handleGalleryFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      onShowToast(t('admOpsAExt.nw_errInvalidFormatTitle'), t('admOpsAExt.nw_errSelectImageFile'), 'error');
      return;
    }

    setIsCompressingGallery(true);
    try {
      const res = await compressImageFile(file, {
        maxWidth: 1200,
        maxHeight: 1200,
        quality: 0.80,
        format: 'image/webp',
      });

      const currentGallery = editingArticle.gallery_urls || [];
      setEditingArticle((prev) => ({
        ...prev,
        gallery_urls: [...currentGallery, res.dataUrl],
      }));

      onShowToast(
        t('admOpsAExt.nw_toastGalleryCompressedTitle'),
        t('admOpsAExt.nw_toastGalleryCompressedDesc', {
          orig: formatBytes(res.originalSize),
          comp: formatBytes(res.compressedSize),
          saved: res.savedPercent,
        }),
        'success'
      );
    } catch (err: any) {
      onShowToast(t('admOpsAExt.nw_errCompressTitle'), err?.message || t('admOpsAExt.nw_errCompressDesc'), 'error');
    } finally {
      setIsCompressingGallery(false);
      if (galleryFileInputRef.current) galleryFileInputRef.current.value = '';
    }
  };

  // Set gallery image as cover
  const handleSetGalleryAsCover = (url: string) => {
    setEditingArticle((prev) => ({ ...prev, cover_url: url }));
    onShowToast(t('admOpsAExt.nw_toastCoverChangedTitle'), t('admOpsAExt.nw_toastCoverChangedDesc'), 'info');
  };

  // Add gallery image
  const handleAddGalleryImage = () => {
    const trimmed = galleryInputValue.trim();
    if (!trimmed) return;
    const optimized = optimizeImageUrl(trimmed, 1000);
    const currentList = editingArticle.gallery_urls || [];
    if (currentList.includes(optimized)) {
      onShowToast(t('admOpsAExt.nw_toastImgExistsTitle'), t('admOpsAExt.nw_toastImgExistsDesc'), 'info');
      return;
    }
    setEditingArticle({
      ...editingArticle,
      gallery_urls: [...currentList, optimized],
    });
    setGalleryInputValue('');
    onShowToast(t('admOpsAExt.nw_toastImgAddedTitle'), t('admOpsAExt.nw_toastImgAddedDesc'), 'success');
  };

  // Remove gallery image
  const handleRemoveGalleryImage = (urlToRemove: string) => {
    const currentList = editingArticle.gallery_urls || [];
    setEditingArticle({
      ...editingArticle,
      gallery_urls: currentList.filter((u) => u !== urlToRemove),
    });
  };

  // Insert image markdown into content
  const handleInsertGalleryImageIntoText = (url: string, caption?: string) => {
    const markdown = `\n\n![${caption || t('admOpsAExt.nw_defaultImageAlt')}](${url})\n\n`;
    insertTextAtCursor(markdown);
    onShowToast(t('admOpsAExt.nw_toastImgInsertedTitle'), t('admOpsAExt.nw_toastImgInsertedDesc'), 'success');
  };

  // Toolbar markdown action
  const handleToolbarAction = async (type: 'bold' | 'h2' | 'h3' | 'list' | 'quote' | 'image') => {
    const textarea = contentTextareaRef.current;
    const start = textarea?.selectionStart || 0;
    const end = textarea?.selectionEnd || 0;
    const selected = (editingArticle.content || '').substring(start, end).trim();

    switch (type) {
      case 'bold': {
        const text = selected || (await appPrompt(t('admOpsAExt.nw_promptBold')))?.trim() || '';
        if (text) insertTextAtCursor(`**${text}**`);
        break;
      }
      case 'h2': {
        const text = selected || (await appPrompt(t('admOpsAExt.nw_promptH2')))?.trim() || '';
        if (text) insertTextAtCursor(`\n\n## ${text}\n\n`);
        break;
      }
      case 'h3': {
        const text = selected || (await appPrompt(t('admOpsAExt.nw_promptH3')))?.trim() || '';
        if (text) insertTextAtCursor(`\n\n### ${text}\n\n`);
        break;
      }
      case 'list': {
        if (selected) {
          const listText = selected
            .split('\n')
            .map((l) => `- ${l.replace(/^[-*•]\s*/, '').trim()}`)
            .filter((l) => l.length > 2)
            .join('\n');
          insertTextAtCursor(`\n\n${listText}\n\n`);
        } else {
          const item = (await appPrompt(t('admOpsAExt.nw_promptListItem')))?.trim() || '';
          if (item) insertTextAtCursor(`\n- ${item}\n`);
        }
        break;
      }
      case 'quote': {
        const text = selected || (await appPrompt(t('admOpsAExt.nw_promptQuote')))?.trim() || '';
        if (text) insertTextAtCursor(`\n\n> 💡 **${t('admOpsAExt.nw_markdownNoteLabel')}** ${text}\n\n`);
        break;
      }
      case 'image': {
        const url = await appPrompt(t('admOpsAExt.nw_promptImageUrl'));
        if (url?.trim()) {
          const cap = (await appPrompt(t('admOpsAExt.nw_promptImageCaption'))) || t('admOpsAExt.nw_defaultImageAlt');
          insertTextAtCursor(`\n\n![${cap.trim()}](${url.trim()})\n\n`);
        }
        break;
      }
    }
  };

  // Handle Save article
  const handleSaveArticle = async () => {
    if (!editingArticle.title?.trim()) {
      onShowToast(t('admOpsAExt.nw_errMissingTitleTitle'), t('admOpsAExt.nw_errMissingTitleDesc'), 'error');
      return;
    }
    if (!editingArticle.content?.trim()) {
      onShowToast(t('admOpsAExt.nw_errMissingContentTitle'), t('admOpsAExt.nw_errMissingContentDesc'), 'error');
      return;
    }

    if (coverValidation.status === 'invalid') {
      onShowToast(t('admOpsAExt.nw_errInvalidCoverTitle'), coverValidation.message || t('admOpsAExt.nw_errInvalidCoverDesc'), 'error');
      return;
    }

    const slug =
      editingArticle.slug?.trim() ||
      editingArticle.title
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

    const parsedTags = tagInputValue
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);

    const status = editingArticle.status || 'PUBLISHED';
    let scheduledPublishAt = editingArticle.scheduled_publish_at;

    if (status === 'SCHEDULED') {
      if (!scheduledPublishAt) {
        onShowToast(t('admOpsAExt.nw_errMissingScheduleTitle'), t('admOpsAExt.nw_errMissingScheduleDesc'), 'error');
        return;
      }
      const schedTime = new Date(scheduledPublishAt).getTime();
      if (isNaN(schedTime)) {
        onShowToast(t('admOpsAExt.nw_errInvalidScheduleTitle'), t('admOpsAExt.nw_errInvalidScheduleDesc'), 'error');
        return;
      }
    } else {
      scheduledPublishAt = undefined;
    }

    const articleToSave: NewsArticle = {
      id: editingArticle.id || `news_${Date.now()}`,
      slug,
      title: editingArticle.title.trim(),
      excerpt: editingArticle.excerpt?.trim() || editingArticle.content.slice(0, 180) + '...',
      content: editingArticle.content,
      cover_url:
        (editingArticle.cover_url && !editingArticle.cover_url.startsWith('/game_icons/'))
          ? editingArticle.cover_url
          : '/news_covers/thi-truong-game-viet-nam.webp',
      gallery_urls: editingArticle.gallery_urls || [],
      virtual_views: Number(editingArticle.virtual_views) || 0,
      views_growth_rate: editingArticle.views_growth_rate !== undefined ? Number(editingArticle.views_growth_rate) : 1.0,
      game_id: editingArticle.game_id,
      game_slug: editingArticle.game_slug,
      game_name: editingArticle.game_name,
      tags: parsedTags,
      codes: editingArticle.codes || [],
      author: 'Pine Universal Mall',
      source_name: 'Pine Universal Mall',
      source_url: editingArticle.source_url || 'https://universal-mall-shop.pages.dev',
      views: editingArticle.views || 0,
      read_time_minutes: editingArticle.read_time_minutes || 3,
      is_featured: Boolean(editingArticle.is_featured),
      is_hot: Boolean(editingArticle.is_hot),
      status,
      published_at: editingArticle.published_at || (status === 'SCHEDULED' && scheduledPublishAt ? scheduledPublishAt : new Date().toISOString()),
      scheduled_publish_at: scheduledPublishAt,
    };

    newsService.saveArticle(articleToSave);
    setArticles(newsService.getAllArticles());
    setIsEditorOpen(false);
    onShowToast(
      status === 'SCHEDULED' ? t('admOpsAExt.nw_toastScheduledTitle') : t('admOpsAExt.common_success'),
      status === 'SCHEDULED'
        ? t('admOpsAExt.nw_toastScheduledDesc', { time: new Date(scheduledPublishAt!).toLocaleString(localeTag) })
        : t('admOpsAExt.nw_toastSavedArticleDesc'),
      'success'
    );

    // Trigger background cloud sync
    newsService.syncArticlesToCloudflare();
  };

  // Handle Delete article
  const handleDeleteArticle = async (articleId: string, title: string) => {
    if (await appConfirm(t('admOpsAExt.nw_confirmDeleteArticle', { title }), { tone: 'danger' })) {
      await newsService.deleteArticle(articleId);
      setArticles(newsService.getAllArticles());
      onShowToast(t('admOpsAExt.nw_toastDeletedPermTitle'), t('admOpsAExt.nw_toastDeletedArticleDesc', { title }), 'info');
    }
  };

  // Toggle Featured
  const handleToggleFeatured = (article: NewsArticle) => {
    const updated: NewsArticle = { ...article, is_featured: !article.is_featured };
    newsService.saveArticle(updated);
    setArticles(newsService.getAllArticles());
    onShowToast(
      updated.is_featured ? t('admOpsAExt.nw_toastPinnedFeatured') : t('admOpsAExt.nw_toastUnpinnedFeatured'),
      article.title,
      'success'
    );
  };

  // Toggle Hot
  const handleToggleHot = (article: NewsArticle) => {
    const updated: NewsArticle = { ...article, is_hot: !article.is_hot };
    newsService.saveArticle(updated);
    setArticles(newsService.getAllArticles());
    onShowToast(updated.is_hot ? t('admOpsAExt.nw_toastEnabledHot') : t('admOpsAExt.nw_toastDisabledHot'), article.title, 'success');
  };

  // Sync to Cloudflare D1
  const handleManualSync = async () => {
    setIsSyncing(true);
    try {
      await newsService.syncFromServer();
      const list = newsService.getAllArticles();
      setArticles(list);

      const ok = await newsService.syncArticlesToCloudflare();
      const finalList = newsService.getAllArticles();
      setArticles(finalList);

      if (ok) {
        onShowToast(t('admOpsAExt.nw_toastSyncD1Title'), t('admOpsAExt.nw_toastSyncD1Desc', { count: finalList.length }), 'success');
      } else {
        onShowToast(t('admOpsAExt.nw_toastRefreshedDataTitle'), t('admOpsAExt.nw_toastPulledD1Desc', { count: finalList.length }), 'info');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.ug_toastSyncErrorTitle'), e?.message, 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  // AI Generator: Run draft generation
  const handleRunAiGenerator = () => {
    if (!aiSelectedGame) {
      onShowToast(t('admOpsAExt.nw_errSelectGameTitle'), t('admOpsAExt.nw_errSelectGameDesc'), 'error');
      return;
    }

    setIsGeneratingAi(true);

    try {
      let gameCodes: string[] = [];
      try {
        const found = dataService.getCodesForGame(aiSelectedGame as any);
        if (Array.isArray(found) && found.length > 0) {
          gameCodes = found.map((c) => c.code);
        } else {
          const adminFound = adminDataService.getFreeCodes({ gameSlug: aiSelectedGame.slug });
          if (Array.isArray(adminFound) && adminFound.length > 0) {
            gameCodes = adminFound.map((c) => c.code);
          }
        }
      } catch (err) {
        console.warn('Cannot fetch codes for game:', err);
      }

      const rawGameLogo =
        aiSelectedGame.cover_image_url ||
        aiSelectedGame.icon_url ||
        aiSelectedGame.bannerUrl ||
        '';
      const gameLogo = rawGameLogo.startsWith('/game_icons/') ? '/og-image.jpg' : rawGameLogo;

      const draft = newsService.generateAiArticleDraft({
        game: {
          id: aiSelectedGame.id,
          name: aiSelectedGame.name,
          slug: aiSelectedGame.slug,
          cover_image_url: gameLogo,
          banner_url: gameLogo,
          icon_url: gameLogo,
        },
        topicType: aiTopicType,
        availableCodes: gameCodes,
      });

      const slug =
        draft.slug ||
        (draft.title || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[đĐ]/g, 'd')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '');

      setEditingArticle({ ...draft, slug });
      setCodeInputValue('');
      setTagInputValue(draft.tags?.join(', ') || '');
      setIsAiModalOpen(false);
      setIsEditorOpen(true);

      onShowToast(
        t('admOpsAExt.nw_toastAiCreatedTitle'),
        t('admOpsAExt.nw_toastAiCreatedDesc', { name: aiSelectedGame.name }),
        'success'
      );
    } catch (err: any) {
      onShowToast(t('admOpsAExt.nw_toastAiErrTitle'), err?.message || t('admOpsAExt.common_genericError'), 'error');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  // AI Generator: Extract article from URL
  const handleCrawlUrl = async () => {
    const url = crawlUrlInput.trim();
    if (!url || !url.startsWith('http')) {
      onShowToast(t('admOpsAExt.nw_errInvalidUrlTitle'), t('admOpsAExt.nw_errInvalidUrlDesc'), 'error');
      return;
    }

    setIsCrawlingUrl(true);
    try {
      const res = await fetch('/api/crawl-article', {
        method: 'POST',
        headers: getAdminAuthHeaders(),
        body: JSON.stringify({ url }),
      });

      const data = await res.json();
      if (!data.success) {
        onShowToast(
          data.isSocial ? t('admOpsAExt.nw_toastSocialTipTitle') : t('admOpsAExt.common_notice'),
          data.error || t('admOpsAExt.nw_errCrawlBlockedDesc'),
          data.isSocial ? 'info' : 'error'
        );
        return;
      }

      setCrawledData(data);
      if (data.content) {
        setCrawlRawContent(data.content);
      }

      if (data.title) {
        const normTitle = normalizeVietnamese(data.title);
        const candidates = games
          .map((g) => {
            const normName = normalizeVietnamese(g.name);
            let score = 0;
            if (normTitle.includes(normName)) {
              score = normName.length * 100;
            } else if (normTitle.includes(normalizeVietnamese(g.slug))) {
              score = normalizeVietnamese(g.slug).length * 80;
            }
            return { game: g, score };
          })
          .filter((c) => c.score > 0)
          .sort((a, b) => b.score - a.score);

        if (candidates.length > 0) {
          setAiSelectedGame(candidates[0].game);
        }
      }

      const spamCheck = isSpamOrAdArticle(data.title || '', data.content || '', url);
      if (spamCheck.isSpam) {
        onShowToast(
          t('admOpsAExt.nw_toastSpamWarnTitle'),
          t('admOpsAExt.nw_toastSpamWarnDesc', { reason: spamCheck.reason }),
          'error'
        );
      } else {
        onShowToast(
          t('admOpsAExt.nw_toastCrawlSuccessTitle'),
          t('admOpsAExt.nw_toastCrawlSuccessDesc', { codes: data.codes?.length || 0, images: data.images?.length || 0 }),
          'success'
        );
      }
    } catch (err: any) {
      onShowToast(t('admOpsAExt.common_connError'), t('admOpsAExt.nw_errCrawlServerDesc'), 'error');
    } finally {
      setIsCrawlingUrl(false);
    }
  };

  // AI Generator: Paste from Clipboard
  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        const clean = text
          .replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u00A0]/g, ' ')
          .replace(/[»«►◄▲▼■◆●★☆❖✓✔✕✖]/g, ' ')
          .trim();
        setCrawlRawContent(clean);

        const norm = normalizeVietnamese(clean);
        const candidates = games
          .map((g) => {
            const normName = normalizeVietnamese(g.name);
            let score = 0;
            if (norm.includes(normName)) score = normName.length * 100;
            return { game: g, score };
          })
          .filter((c) => c.score > 0)
          .sort((a, b) => b.score - a.score);

        if (candidates.length > 0) {
          setAiSelectedGame(candidates[0].game);
        }

        onShowToast(t('admOpsAExt.nw_toastPastedTitle'), t('admOpsAExt.nw_toastPastedCharsDesc', { count: clean.length }), 'success');
      } else {
        onShowToast(t('admOpsAExt.nw_toastClipboardEmptyTitle'), t('admOpsAExt.nw_toastClipboardEmptyFbDesc'), 'info');
      }
    } catch {
      onShowToast(t('admOpsAExt.common_notice'), t('admOpsAExt.nw_toastClipboardBlockedDesc'), 'info');
    }
  };

  // AI Generator: Rewrite from link/raw content
  const handleRunAiRewrite = () => {
    const rawText = crawlRawContent.trim();
    if (!rawText) {
      onShowToast(t('admOpsAExt.nw_errMissingContentTitle'), t('admOpsAExt.nw_errRewriteEmptyDesc'), 'error');
      return;
    }

    setIsGeneratingAi(true);
    try {
      const rewritten = newsService.rewriteArticleWithAi({
        rawTitle: crawledData?.title,
        rawContent: rawText,
        sourceUrl: crawlUrlInput.trim(),
        game: aiSelectedGame
          ? {
              id: aiSelectedGame.id,
              name: aiSelectedGame.name,
              slug: aiSelectedGame.slug,
              banner_url: aiSelectedGame.bannerUrl,
              icon_url: aiSelectedGame.iconUrl,
            }
          : null,
        foundCodes: crawledData?.codes || [],
        foundImages: crawledData?.images || [],
      });

      const slug =
        rewritten.slug ||
        (rewritten.title || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[đĐ]/g, 'd')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '');

      setEditingArticle({ ...rewritten, slug });
      setCodeInputValue('');
      setTagInputValue(rewritten.tags?.join(', ') || '');
      setIsAiModalOpen(false);
      setIsEditorOpen(true);

      onShowToast(
        t('admOpsAExt.nw_toastRewriteSuccessTitle'),
        t('admOpsAExt.nw_toastRewriteSuccessDesc', { count: rewritten.codes?.length || 0 }),
        'success'
      );
    } catch (err: any) {
      onShowToast(t('admOpsAExt.nw_toastRewriteErrTitle'), err?.message || t('admOpsAExt.nw_errRewriteGeneric'), 'error');
    } finally {
      setIsGeneratingAi(false);
    }
  };

  // Tìm kiếm tựa game phù hợp nhất cho bài viết khi quét hàng loạt
  const findMatchingGameForBulk = (url: string, title?: string, content?: string): GameAdminRecord | null => {
    if (!games || games.length === 0) return null;
    const combinedText = normalizeVietnamese(`${url} ${title || ''} ${(content || '').slice(0, 1000)}`);

    const matches = games
      .map((g) => {
        const normName = normalizeVietnamese(g.name || '');
        const normSlug = normalizeVietnamese(g.slug || '').replace(/-/g, ' ');
        let score = 0;

        if (normName.length >= 3 && combinedText.includes(normName)) {
          score = normName.length * 15;
        } else if (normSlug.length >= 4 && combinedText.includes(normSlug)) {
          score = normSlug.length * 10;
        }
        return { game: g, score };
      })
      .filter((m) => m.score > 0)
      .sort((a, b) => b.score - a.score);

    return matches.length > 0 ? matches[0].game : null;
  };

  // Dán danh sách link từ Clipboard
  const handlePasteBulkUrlsFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text && text.trim()) {
        const clean = text.trim();
        setBulkUrlsInput((prev) => (prev.trim() ? `${prev.trim()}\n${clean}` : clean));
        onShowToast(t('admOpsAExt.nw_toastPastedClipTitle'), t('admOpsAExt.nw_toastPastedUrlsDesc'), 'success');
      } else {
        onShowToast(t('admOpsAExt.nw_toastClipboardEmptyTitle'), t('admOpsAExt.nw_toastClipboardEmptyUrlsDesc'), 'info');
      }
    } catch {
      onShowToast(t('admOpsAExt.common_notice'), t('admOpsAExt.nw_toastPressCtrlV'), 'info');
    }
  };

  const handleInsertSampleUrls = () => {
    const samples = [
      'https://cellphones.com.vn/sforum/code-blox-fruit',
      'https://vietnamnet.vn/vn/cong-nghe/tin-game',
    ].join('\n');
    setBulkUrlsInput(samples);
    onShowToast(t('admOpsAExt.nw_toastSampleUrlsTitle'), t('admOpsAExt.nw_toastSampleUrlsDesc'), 'info');
  };

  const handleStartBulkGeneration = async () => {
    const rawLines = bulkUrlsInput
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && /^https?:\/\//i.test(l));

    const uniqueUrls = Array.from(new Set(rawLines));

    if (uniqueUrls.length === 0) {
      onShowToast(
        t('admOpsAExt.nw_errNoValidUrlTitle'),
        t('admOpsAExt.nw_errNoValidUrlDesc'),
        'error'
      );
      return;
    }

    bulkAbortRef.current = false;
    setIsBulkRunning(true);

    const initialItems: BulkResultItem[] = uniqueUrls.map((url, idx) => ({
      id: `bulk_${Date.now()}_${idx}`,
      url,
      status: 'pending',
    }));

    setBulkResults(initialItems);
    setBulkProgress({
      current: 0,
      total: uniqueUrls.length,
      successCount: 0,
      errorCount: 0,
    });

    let success = 0;
    let error = 0;

    for (let i = 0; i < initialItems.length; i++) {
      if (bulkAbortRef.current) {
        onShowToast(
          t('admOpsAExt.nw_toastBulkPausedTitle'),
          t('admOpsAExt.nw_toastBulkPausedDesc', { success, total: uniqueUrls.length }),
          'info'
        );
        break;
      }

      const item = initialItems[i];

      setBulkResults((prev) =>
        prev.map((it, idx) => (idx === i ? { ...it, status: 'crawling' } : it))
      );
      setBulkProgress((prev) => ({ ...prev, current: i + 1 }));

      try {
        const res = await fetch('/api/crawl-article', {
          method: 'POST',
          headers: getAdminAuthHeaders(),
          body: JSON.stringify({ url: item.url }),
        });

        const data = await res.json();

        if (!data.success) {
          error++;
          setBulkResults((prev) =>
            prev.map((it, idx) =>
              idx === i
                ? {
                    ...it,
                    status: 'error',
                    errorMsg: data.isSocial
                      ? t('admOpsAExt.nw_errFbLoginBlocked')
                      : data.error || t('admOpsAExt.nw_errPageLoad404'),
                  }
                : it
            )
          );
          setBulkProgress((prev) => ({ ...prev, errorCount: error }));
          continue;
        }

        const spamCheck = isSpamOrAdArticle(data.title || '', data.content || '', item.url);
        if (spamCheck.isSpam) {
          error++;
          setBulkResults((prev) =>
            prev.map((it, idx) =>
              idx === i
                ? {
                    ...it,
                    status: 'error',
                    title: data.title,
                    errorMsg: t('admOpsAExt.nw_errAutoSkippedSpam', { reason: spamCheck.reason }),
                  }
                : it
            )
          );
          setBulkProgress((prev) => ({ ...prev, errorCount: error }));
          continue;
        }

        const matchedGame = bulkAutoDetectGame
          ? findMatchingGameForBulk(item.url, data.title, data.content)
          : null;

        if (!matchedGame && (!data.codes || data.codes.length === 0)) {
          error++;
          setBulkResults((prev) =>
            prev.map((it, idx) =>
              idx === i
                ? {
                    ...it,
                    status: 'error',
                    title: data.title,
                    errorMsg: t('admOpsAExt.nw_errNoGameAndCodes'),
                  }
                : it
            )
          );
          setBulkProgress((prev) => ({ ...prev, errorCount: error }));
          continue;
        }

        setBulkResults((prev) =>
          prev.map((it, idx) =>
            idx === i
              ? {
                  ...it,
                  status: 'rewriting',
                  title: data.title,
                  codesCount: data.codes?.length || 0,
                }
              : it
          )
        );

        const rewritten = newsService.rewriteArticleWithAi({
          rawTitle: data.title,
          rawContent: data.content,
          sourceUrl: item.url,
          game: matchedGame
            ? {
                id: matchedGame.id,
                name: matchedGame.name,
                slug: matchedGame.slug,
                banner_url: matchedGame.bannerUrl || matchedGame.cover_image_url,
                icon_url: matchedGame.iconUrl || matchedGame.icon_url,
              }
            : null,
          foundCodes: data.codes || [],
          foundImages: data.images || [],
        });

        const rawGameLogo = matchedGame
          ? matchedGame.cover_image_url ||
            matchedGame.icon_url ||
            matchedGame.bannerUrl ||
            ''
          : '';
        const gameLogo = rawGameLogo.startsWith('/game_icons/') ? '' : rawGameLogo;

        const finalCover =
          bulkUseGameLogo && gameLogo
            ? gameLogo
            : rewritten.cover_url || data.cover_url || gameLogo || '';

        const newArticle: NewsArticle = {
          id: `news_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          slug: rewritten.slug || `tin-tuc-${Date.now().toString(36)}`,
          title: rewritten.title || data.title || t('admOpsAExt.nw_defaultLatestNewsTitle'),
          excerpt: rewritten.excerpt || '',
          content: rewritten.content || '',
          cover_url: finalCover,
          gallery_urls: rewritten.gallery_urls || [],
          virtual_views: Math.floor(Math.random() * 200) + 150,
          views_growth_rate: 1.0,
          game_id: matchedGame?.id,
          game_slug: matchedGame?.slug,
          game_name: matchedGame?.name,
          tags: rewritten.tags || ['Giftcode', 'GameMobile'],
          codes: rewritten.codes || [],
          author: 'Pine Universal Mall Editorial',
          views: 0,
          read_time_minutes: rewritten.read_time_minutes || 3,
          is_featured: false,
          is_hot: false,
          status: bulkPostStatus,
          published_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

        await newsService.saveArticle(newArticle, { skipSync: true });
        success++;

        setBulkResults((prev) =>
          prev.map((it, idx) =>
            idx === i
              ? {
                  ...it,
                  status: 'success',
                  title: newArticle.title,
                  gameName: matchedGame?.name,
                  gameSlug: matchedGame?.slug,
                  gameIcon: gameLogo,
                  codesCount: newArticle.codes?.length || 0,
                  createdArticleId: newArticle.id,
                  createdArticleSlug: newArticle.slug,
                }
              : it
          )
        );
        setBulkProgress((prev) => ({ ...prev, successCount: success }));

        await new Promise((r) => setTimeout(r, 350));
      } catch (err: any) {
        error++;
        setBulkResults((prev) =>
          prev.map((it, idx) =>
            idx === i
              ? {
                  ...it,
                  status: 'error',
                  errorMsg: err?.message || t('admOpsAExt.nw_errNetworkTimeout'),
                }
              : it
          )
        );
        setBulkProgress((prev) => ({ ...prev, errorCount: error }));
      }
    }

    setIsBulkRunning(false);

    if (success > 0) {
      await newsService.syncArticlesToCloudflare();
      setArticles(newsService.getAllArticles());
      onShowToast(
        t('admOpsAExt.nw_toastBulkDoneTitle'),
        t('admOpsAExt.nw_toastBulkDoneDesc', { success, total: uniqueUrls.length }),
        'success'
      );
    }
  };

  const handleStopBulk = () => {
    bulkAbortRef.current = true;
    setIsBulkRunning(false);
    onShowToast(t('admOpsAExt.nw_toastStoppingTitle'), t('admOpsAExt.nw_toastStoppingDesc'), 'info');
  };

  const handleOpenCreatedArticle = (articleId?: string) => {
    if (!articleId) return;
    const all = newsService.getAllArticles();
    const found = all.find((a) => a.id === articleId || a.slug === articleId);
    if (found) {
      setIsAiModalOpen(false);
      handleOpenEdit(found);
    }
  };

  const handleToggleSourceStatus = async (sourceId: string) => {
    const updated = autoSources.map((s) =>
      s.id === sourceId
        ? { ...s, status: (s.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE') as any }
        : s
    );
    setAutoSources(updated);
    await newsService.saveAutoSources(updated);
    onShowToast(t('admOpsAExt.pc_toastStatusChangedTitle'), t('admOpsAExt.nw_toastSourceStatusUpdated'), 'info');
  };

  const handleDeleteSource = async (sourceId: string, name: string) => {
    if (await appConfirm(t('admOpsAExt.nw_confirmDeleteSource', { name }), { tone: 'danger' })) {
      const updated = autoSources.filter((s) => s.id !== sourceId);
      setAutoSources(updated);
      await newsService.saveAutoSources(updated);
      onShowToast(t('admOpsAExt.nw_toastSourceDeletedTitle'), t('admOpsAExt.nw_toastSourceDeletedDesc', { name }), 'info');
    }
  };

  const handleSaveNewSource = async () => {
    if (!newSourceForm.name?.trim()) {
      onShowToast(t('admOpsAExt.common_missingInfo'), t('admOpsAExt.nw_errEnterSourceName'), 'error');
      return;
    }
    if (!newSourceForm.url?.trim() || !newSourceForm.url.startsWith('http')) {
      onShowToast(t('admOpsAExt.nw_errInvalidSourceUrlTitle'), t('admOpsAExt.nw_errInvalidSourceUrlDesc'), 'error');
      return;
    }

    const keywords = newSourceKeywordsInput
      .split(',')
      .map((k) => k.trim())
      .filter((k) => k.length > 0);

    const sourceToAdd: NewsAutoSource = {
      id: `src_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: newSourceForm.name.trim(),
      url: newSourceForm.url.trim(),
      type: newSourceForm.type || 'website',
      crawlFrequencyMinutes: Number(newSourceForm.crawlFrequencyMinutes) || 60,
      filterKeywords: keywords.length > 0 ? keywords : ['code', 'giftcode'],
      autoDetectGame: Boolean(newSourceForm.autoDetectGame !== false),
      useGameLogoAsCover: Boolean(newSourceForm.useGameLogoAsCover !== false),
      status: 'ACTIVE',
      articlesFoundCount: 0,
    };

    const updated = [...autoSources, sourceToAdd];
    setAutoSources(updated);
    await newsService.saveAutoSources(updated);
    setIsAddingSource(false);
    setNewSourceForm({
      name: '',
      url: '',
      type: 'website',
      crawlFrequencyMinutes: 60,
      autoDetectGame: true,
      useGameLogoAsCover: true,
      status: 'ACTIVE',
    });
    setNewSourceKeywordsInput(t('admOpsAExt.nw_defaultSourceKeywords'));
    onShowToast(t('admOpsAExt.nw_toastSourceAddedTitle'), t('admOpsAExt.nw_toastSourceAddedDesc', { name: sourceToAdd.name }), 'success');
  };

  const handleResetToDefaultSources = async () => {
    if (await appConfirm(t('admOpsAExt.nw_confirmResetDefaultSources'), { tone: 'danger' })) {
      const resetList = await newsService.resetToDefaultAutoSources();
      setAutoSources(resetList);
      onShowToast(t('admOpsAExt.nw_toastDefaultSourcesLoadedTitle'), t('admOpsAExt.nw_toastDefaultSourcesLoadedDesc', { count: resetList.length }), 'success');
    }
  };

  const handleSaveScheduleConfig = async (changes: Partial<NewsScheduleConfig>) => {
    const next = { ...scheduleConfig, ...changes };
    setScheduleConfig(next);
    await newsService.saveScheduleConfig(next);
    onShowToast(t('admOpsAExt.nw_toastConfigSavedTitle'), t('admOpsAExt.nw_toastConfigSavedDesc'), 'success');
  };

  const handleTriggerAllSourcesNow = async () => {
    const active = autoSources.filter((s) => s.status === 'ACTIVE');
    if (active.length === 0) {
      onShowToast(t('admOpsAExt.nw_errNoActiveSourcesTitle'), t('admOpsAExt.nw_errNoActiveSourcesDesc'), 'error');
      return;
    }

    setIsTriggeringAutoCrawl(true);
    onShowToast(t('admOpsAExt.nw_toastScanningAllSourcesTitle'), t('admOpsAExt.nw_toastScanningAllSourcesDesc', { count: active.length }), 'info');

    let totalCreated = 0;
    const nowIso = new Date().toISOString();
    const updatedSources = [...autoSources];

    try {
      for (const source of active) {
        try {
          const res = await fetch('/api/crawl-article', {
            method: 'POST',
            headers: getAdminAuthHeaders(),
            body: JSON.stringify({ url: source.url }),
          });
          const data = await res.json();

          if (data && data.success && (data.title || data.content)) {
            const existing = articles.some(
              (a) =>
                (data.title && a.title.toLowerCase().trim() === data.title.toLowerCase().trim()) ||
                (a.source_url && a.source_url.toLowerCase().trim() === source.url.toLowerCase().trim())
            );

            if (!existing) {
              const matchedGame = source.autoDetectGame
                ? findMatchingGameForBulk(source.url, data.title, data.content)
                : null;

              const rewritten = newsService.rewriteArticleWithAi({
                rawTitle: data.title,
                rawContent: data.content,
                sourceUrl: source.url,
                game: matchedGame
                  ? {
                      id: matchedGame.id,
                      name: matchedGame.name,
                      slug: matchedGame.slug,
                      banner_url: matchedGame.bannerUrl || matchedGame.cover_image_url,
                      icon_url: matchedGame.iconUrl || matchedGame.icon_url,
                    }
                  : null,
                foundCodes: data.codes || [],
                foundImages: data.images || [],
              });

              const rawGameLogo = matchedGame
                ? matchedGame.cover_image_url || matchedGame.icon_url || ''
                : '';
              const gameLogo = rawGameLogo.startsWith('/game_icons/') ? '' : rawGameLogo;

              const finalCover = source.useGameLogoAsCover && gameLogo ? gameLogo : (rewritten.cover_url || data.cover_url || gameLogo || '');

              const newArt: NewsArticle = {
                id: `news_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                slug: rewritten.slug || `tin-tuc-${Date.now().toString(36)}`,
                title: rewritten.title || data.title || t('admOpsAExt.nw_defaultLatestNewsTitle'),
                excerpt: rewritten.excerpt || '',
                content: rewritten.content || '',
                cover_url: finalCover,
                gallery_urls: rewritten.gallery_urls || [],
                virtual_views: Math.floor(Math.random() * 200) + 150,
                views_growth_rate: 1.0,
                game_id: matchedGame?.id,
                game_slug: matchedGame?.slug,
                game_name: matchedGame?.name,
                tags: rewritten.tags || ['Giftcode', 'GameMobile'],
                codes: rewritten.codes || [],
                author: 'Pine Universal Mall Editorial',
                views: 0,
                read_time_minutes: 3,
                is_featured: false,
                is_hot: true,
                status: scheduleConfig.defaultPublishStatus || 'PUBLISHED',
                published_at: nowIso,
                updated_at: nowIso,
                source_url: source.url,
              };

              await newsService.saveArticle(newArt, { skipSync: true });
              totalCreated++;

              newsService.addCrawlLog({
                id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                timestamp: nowIso,
                sourceName: source.name,
                sourceUrl: source.url,
                articleTitle: newArt.title,
                gameName: newArt.game_name,
                codesCount: newArt.codes?.length || 0,
                status: 'SUCCESS',
                message: t('admOpsAExt.nw_logAutoCreated', { title: newArt.title, count: newArt.codes?.length || 0 }),
              });
            } else {
              newsService.addCrawlLog({
                id: `log_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                timestamp: nowIso,
                sourceName: source.name,
                sourceUrl: source.url,
                codesCount: 0,
                status: 'SKIPPED_EXISTING',
                message: t('admOpsAExt.nw_logSkippedExisting'),
              });
            }

            const srcIdx = updatedSources.findIndex((s) => s.id === source.id);
            if (srcIdx >= 0) {
              updatedSources[srcIdx] = {
                ...updatedSources[srcIdx],
                lastCrawledAt: nowIso,
                articlesFoundCount: (updatedSources[srcIdx].articlesFoundCount || 0) + (existing ? 0 : 1),
              };
            }
          }
        } catch (itemErr) {
          console.warn('[Auto crawl error]:', itemErr);
        }
      }

      await newsService.saveAutoSources(updatedSources);
      setAutoSources(updatedSources);
      setCrawlLogs(newsService.getCrawlLogs());

      if (totalCreated > 0) {
        await newsService.syncArticlesToCloudflare();
        setArticles(newsService.getAllArticles());
        onShowToast(t('admOpsAExt.nw_toastAutoCrawlDoneTitle'), t('admOpsAExt.nw_toastAutoCrawlDoneDesc', { count: totalCreated }), 'success');
      } else {
        onShowToast(t('admOpsAExt.nw_toastCrawlDoneTitle'), t('admOpsAExt.nw_toastCrawlAllUpToDateDesc'), 'info');
      }
    } catch (err: any) {
      onShowToast(t('admOpsAExt.nw_toastCrawlErrTitle'), err?.message || t('admOpsAExt.common_genericError'), 'error');
    } finally {
      setIsTriggeringAutoCrawl(false);
    }
  };

  // Editor: Add code pill
  const handleAddCodeToArticle = () => {
    if (!codeInputValue.trim()) return;
    const currentCodes = editingArticle.codes || [];
    const newCode = codeInputValue.trim().toUpperCase();
    if (!currentCodes.includes(newCode)) {
      setEditingArticle({ ...editingArticle, codes: [...currentCodes, newCode] });
    }
    setCodeInputValue('');
  };

  // Editor: Remove code pill
  const handleRemoveCodeFromArticle = (codeToRemove: string) => {
    const currentCodes = editingArticle.codes || [];
    setEditingArticle({
      ...editingArticle,
      codes: currentCodes.filter((c) => c !== codeToRemove),
    });
  };

  return (
    <div className="space-y-6 animate-fade-in p-4 sm:p-6 lg:p-8">
      {/* 1. Header Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card/60 border border-border/80 p-6 rounded-3xl backdrop-blur-xl">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary-light text-xs font-bold">
            <Newspaper className="w-3.5 h-3.5" />
            <span>{t('admOpsAExt.nw_headerBadge')}</span>
          </div>
          <h1 className="text-2xl font-black text-foreground tracking-tight">
            {t('admOpsAExt.nw_headerTitle')}
          </h1>
          <p className="text-xs text-muted-foreground">
            {t('admOpsAExt.nw_headerDesc')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setIsAutomationModalOpen(true)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 text-white font-black text-xs shadow-lg hover:shadow-emerald-500/25 transition-all active:scale-95 cursor-pointer"
            title={t('admOpsAExt.nw_btnAutomationTitle')}
          >
            <Bot className="w-4 h-4 text-emerald-200 animate-pulse" />
            <span>{t('admOpsAExt.nw_btnAutomation')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAiMode('bulk');
              setIsAiModalOpen(true);
            }}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-purple-600 via-pink-600 to-rose-600 text-white font-black text-xs shadow-lg hover:shadow-purple-500/25 transition-all active:scale-95 cursor-pointer"
          >
            <Layers className="w-4 h-4 text-pink-200" />
            <span>{t('admOpsAExt.nw_btnBulkLinks')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAiSelectedGame(null);
              setIsAiModalOpen(true);
            }}
            className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-amber-500 to-rose-500 text-white font-black text-xs shadow-lg hover:shadow-amber-500/25 transition-all active:scale-95 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-200 animate-pulse" />
            <span>{t('admOpsAExt.nw_btnAiWrite')}</span>
          </button>

          <button
            type="button"
            onClick={handleOpenCreate}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-primary text-white font-bold text-xs hover:bg-primary-dark transition-all active:scale-95 cursor-pointer shadow-md"
          >
            <Plus className="w-4 h-4" />
            <span>{t('admOpsAExt.nw_btnCreateArticle')}</span>
          </button>

          <button
            type="button"
            disabled={isSyncing}
            onClick={handleManualSync}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-muted hover:bg-muted/80 text-foreground font-semibold text-xs border border-border/80 transition-all active:scale-95 cursor-pointer"
            title={t('admOpsAExt.nw_btnSyncD1Title')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-primary' : ''}`} />
            <span>{isSyncing ? t('admOpsAExt.common_syncing') : t('admOpsAExt.nw_btnSyncD1')}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (detectedSpamArticles.length === 0) {
                onShowToast(
                  t('admOpsAExt.nw_toastCleanNewsTitle'),
                  t('admOpsAExt.nw_toastCleanNewsDesc'),
                  'success'
                );
                return;
              }
              setIsSpamConfirmModalOpen(true);
            }}
            className={`flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl font-bold text-xs border transition-all active:scale-95 cursor-pointer shadow-sm ${
              detectedSpamArticles.length > 0
                ? 'bg-rose-500/15 border-rose-500/35 text-rose-300 hover:bg-rose-500/25'
                : 'bg-muted hover:bg-muted/80 text-muted-foreground border-border/80'
            }`}
            title={t('admOpsAExt.nw_btnCleanSpamTitle')}
          >
            <Trash2 className={`w-3.5 h-3.5 ${detectedSpamArticles.length > 0 ? 'text-rose-400' : 'text-muted-foreground'}`} />
            <span>{t('admOpsAExt.nw_btnCleanSpam')}</span>
            {detectedSpamArticles.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white font-mono text-[10px] font-black">
                {detectedSpamArticles.length}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Sub-Tab Navigation */}
      <div className="flex items-center gap-2 p-1.5 bg-card/60 border border-border/80 rounded-2xl backdrop-blur-md overflow-x-auto">
        <button
          type="button"
          onClick={() => handleSelectSubTab('news')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black whitespace-nowrap transition-all cursor-pointer ${
            mainSubTab === 'news'
              ? 'bg-primary text-white shadow-md'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Newspaper className="w-4 h-4" />
          <span>{t('admOpsAExt.nw_subtabSeoNews', { count: articles.length })}</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectSubTab('events')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black whitespace-nowrap transition-all cursor-pointer ${
            mainSubTab === 'events'
              ? 'bg-gradient-to-r from-amber-500 to-rose-500 text-white shadow-md'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Zap className="w-4 h-4 text-amber-300" />
          <span>{t('admOpsAExt.nw_subtabGameEvents', { count: gameEventsCount.published })}</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectSubTab('pending')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black whitespace-nowrap transition-all cursor-pointer ${
            mainSubTab === 'pending'
              ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-md'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Clock className="w-4 h-4 text-purple-300" />
          <span>{t('admOpsAExt.nw_subtabPendingEvents', { count: gameEventsCount.pending })}</span>
          {gameEventsCount.pending > 0 && (
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
          )}
        </button>
      </div>

      {mainSubTab !== 'news' ? (
        <AdminGameEventsSubModule
          games={games}
          onShowToast={onShowToast}
          subTab={mainSubTab}
          onSwitchSubTab={handleSelectSubTab}
        />
      ) : (
        <>
          {/* 2. Stats Overview */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="p-4 rounded-2xl bg-card border border-border/80 space-y-1">
          <div className="text-xs text-muted-foreground font-medium flex items-center justify-between">
            <span>{t('admOpsAExt.nw_statTotalTitle')}</span>
            <FileText className="w-4 h-4 text-primary" />
          </div>
          <div className="text-2xl font-black text-foreground font-mono">{stats.total}</div>
          <div className="text-[11px] text-emerald-400 font-semibold">
            {t('admOpsAExt.nw_statPublishedSub', { count: stats.publishedCount })}
          </div>
        </div>

        <div className="p-4 rounded-2xl bg-card border border-border/80 space-y-1">
          <div className="text-xs text-muted-foreground font-medium flex items-center justify-between">
            <span>{t('admOpsAExt.nw_statViewsTitle')}</span>
            <Eye className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-2xl font-black text-sky-400 font-mono">
            {formatNumber(stats.totalViews)}
          </div>
          <div className="text-[11px] text-muted-foreground">{t('admOpsAExt.nw_statViewsSub')}</div>
        </div>

        <div className="p-4 rounded-2xl bg-card border border-border/80 space-y-1">
          <div className="text-xs text-muted-foreground font-medium flex items-center justify-between">
            <span>{t('admOpsAExt.nw_statCodesTitle')}</span>
            <Gift className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-black text-amber-400 font-mono">{stats.totalCodes}</div>
          <div className="text-[11px] text-muted-foreground">{t('admOpsAExt.nw_statCodesSub')}</div>
        </div>

        <div className="p-4 rounded-2xl bg-card border border-border/80 space-y-1">
          <div className="text-xs text-muted-foreground font-medium flex items-center justify-between">
            <span>{t('admOpsAExt.nw_statFeaturedTitle')}</span>
            <Flame className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-black text-rose-400 font-mono">{stats.featuredCount}</div>
          <div className="text-[11px] text-muted-foreground">{t('admOpsAExt.nw_statFeaturedSub')}</div>
        </div>
      </div>

      {/* 3. Filters & Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-card p-3 rounded-2xl border border-border/80">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('admOpsAExt.nw_searchPlaceholder')}
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-muted/60 border border-border/60 text-xs text-foreground placeholder:text-muted-foreground outline-none focus:border-primary"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              statusFilter === 'all'
                ? 'bg-primary text-white shadow-sm'
                : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('admOpsAExt.pc_filterAllCount', { count: articles.length })}
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('PUBLISHED')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              statusFilter === 'PUBLISHED'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('admOpsAExt.nw_filterPublishedCount', { count: stats.publishedCount })}
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('SCHEDULED')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              statusFilter === 'SCHEDULED'
                ? 'bg-purple-600 text-white shadow-sm'
                : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{t('admOpsAExt.nw_filterScheduledCount', { count: stats.scheduledCount })}</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('DRAFT')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              statusFilter === 'DRAFT'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'bg-muted text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('admOpsAExt.nw_filterDraftCount', { count: stats.draftCount })}
          </button>
        </div>
      </div>

      {/* 4. Articles Table */}
      <div className="overflow-hidden rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] lg:min-w-0 table-fixed text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
              <tr>
                <th className="py-2 px-2.5 w-[25%]">{t('admOpsAExt.nw_thArticle')}</th>
                <th className="py-2 px-2 w-[13%] whitespace-nowrap">{t('admOpsAExt.nw_thLinkedGame')}</th>
                <th className="py-2 px-1.5 text-center w-[7%] whitespace-nowrap">{t('admOpsAExt.nw_thCodes', { defaultValue: 'Codes' })}</th>
                <th className="py-2 px-1.5 text-center w-[8%] whitespace-nowrap">{t('admOpsAExt.nw_thViews')}</th>
                <th className="py-2 px-1.5 text-center w-[10%] whitespace-nowrap">{t('admOpsAExt.nw_thPinHot')}</th>
                <th className="py-2 px-1.5 text-center w-[10%] whitespace-nowrap">{t('admOpsAExt.common_status')}</th>
                <th className="py-2 px-1.5 text-center w-[10%] whitespace-nowrap">{t('admOpsAExt.nw_thPublishDate')}</th>
                <th className="sticky right-0 z-20 bg-slate-50/95 dark:bg-slate-800/95 backdrop-blur-md py-2 px-2.5 text-right font-semibold shadow-[-6px_0_12px_rgba(0,0,0,0.08)] dark:shadow-[-6px_0_12px_rgba(0,0,0,0.28)] border-l border-slate-200 dark:border-slate-800 whitespace-nowrap w-[17%]">
                  {t('admOpsAExt.common_actions')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {filteredArticles.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    {t('admOpsAExt.nw_emptyTable')}
                  </td>
                </tr>
              ) : (
                filteredArticles.map((art) => (
                  <tr key={art.id} className="group hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                    {/* Article */}
                    <td className="py-2 px-2.5 overflow-hidden">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative shrink-0">
                          <img
                            src={(art.cover_url && !art.cover_url.startsWith('/game_icons/')) ? art.cover_url : '/og-image.jpg'}
                            alt={art.title}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700 shadow-xs cursor-pointer"
                            onClick={() => handleOpenEdit(art)}
                            onError={(e) => {
                              const el = e.currentTarget as HTMLImageElement;
                              el.onerror = null;
                              el.src = '/og-image.jpg';
                            }}
                          />
                          <img
                            src="/og-image.jpg"
                            alt="Pine Universal Mall"
                            className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full ring-1 ring-background shadow-xs object-cover pointer-events-none"
                            title={t('admOpsAExt.nw_pubSourceTitle')}
                          />
                        </div>
                        <div className="space-y-0.5 min-w-0 flex-1 overflow-hidden">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className="font-bold text-foreground truncate text-xs hover:text-primary transition-colors cursor-pointer"
                              title={art.title}
                              onClick={() => handleOpenEdit(art)}
                            >
                              {art.title}
                            </span>
                            {isSpamOrAdArticle(art.title, `${art.excerpt || ''} ${art.content || ''}`, art.slug).isSpam && (
                              <span
                                className="shrink-0 px-1.5 py-0.2 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold border border-rose-500/35"
                                title={t('admOpsAExt.nw_spamBadgeTitle')}
                              >
                                {t('admOpsAExt.nw_spamBadge')}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-[10px] text-muted-foreground truncate">
                            <span className="text-primary-light font-semibold">{t('admOpsAExt.nw_sourceMallLabel')}</span>
                            <span>•</span>
                            <span className="font-mono">/news/{art.slug}</span>
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Linked Game */}
                    <td className="py-2 px-2.5 max-w-[140px]">
                      {art.game_name ? (
                        <span
                          className="inline-block max-w-[130px] truncate px-2 py-0.5 rounded-lg bg-primary/10 text-primary-light font-bold text-[11px] border border-primary/20 align-middle"
                          title={art.game_name}
                        >
                          {art.game_name}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>

                    {/* Attached Giftcodes */}
                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      {art.codes && art.codes.length > 0 ? (
                        <span className="inline-block px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 font-mono font-bold text-[11px]">
                          {t('admOpsAExt.pc_codesCount', { count: art.codes.length })}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">0</span>
                      )}
                    </td>

                    {/* Views */}
                    <td className="py-2 px-2 font-mono text-muted-foreground text-center whitespace-nowrap">
                      <div className="flex flex-col items-center gap-0.5">
                        <span className="flex items-center gap-1 font-bold text-foreground text-xs">
                          <Eye className="w-3.5 h-3.5 text-primary" />
                          {newsService.getDisplayViews(art)}
                        </span>
                        {(art.virtual_views !== undefined || art.views_growth_rate !== undefined) && (
                          <span className="text-[10px] text-muted-foreground flex items-center gap-0.5">
                            <TrendingUp className="w-2.5 h-2.5 text-emerald-400" />
                            {art.virtual_views || 0} ({art.views_growth_rate ?? 1}x)
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Pin / HOT */}
                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1 justify-center">
                        <button
                          type="button"
                          onClick={() => handleToggleFeatured(art)}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-bold cursor-pointer transition-all ${
                            art.is_featured
                              ? 'bg-amber-500 text-black shadow-xs font-black'
                              : 'bg-muted text-muted-foreground hover:text-foreground'
                          }`}
                          title={art.is_featured ? t('admOpsAExt.nw_btnUnpinFeaturedTitle') : t('admOpsAExt.nw_btnPinFeaturedTitle')}
                        >
                          {t('admOpsAExt.nw_btnPinShort')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleHot(art)}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-bold cursor-pointer transition-all ${
                            art.is_hot
                              ? 'bg-rose-500 text-white shadow-xs font-black'
                              : 'bg-muted text-muted-foreground hover:text-foreground'
                          }`}
                          title={art.is_hot ? t('admOpsAExt.nw_btnDisableHotTitle') : t('admOpsAExt.nw_btnEnableHotTitle')}
                        >
                          HOT
                        </button>
                      </div>
                    </td>

                    {/* Status */}
                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      {art.status === 'PUBLISHED' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-400 font-bold text-[11px]">
                          <CheckCircle2 className="w-3 h-3" />
                          {t('admOpsAExt.nw_statusPublished')}
                        </span>
                      ) : art.status === 'SCHEDULED' ? (
                        <span
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-300 font-bold text-[11px] border border-purple-500/30"
                          title={art.scheduled_publish_at ? t('admOpsAExt.nw_scheduledAtTitle', { time: new Date(art.scheduled_publish_at).toLocaleString(localeTag) }) : t('admOpsAExt.nw_scheduledFallbackTitle')}
                        >
                          <Clock className="w-3 h-3 text-purple-400" />
                          {t('admOpsAExt.nw_statusScheduled')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-400 font-bold text-[11px]">
                          <FileText className="w-3 h-3" />
                          {t('admOpsAExt.nw_statusDraft')}
                        </span>
                      )}
                    </td>

                    {/* Publish Date */}
                    <td className="py-2 px-2 text-muted-foreground whitespace-nowrap text-center text-[11px]">
                      {art.status === 'SCHEDULED' && art.scheduled_publish_at ? (
                        <span className="text-purple-300 font-mono" title={t('admOpsAExt.nw_scheduledTimeTitle', { time: new Date(art.scheduled_publish_at).toLocaleString(localeTag) })}>
                          {new Date(art.scheduled_publish_at).toLocaleDateString(localeTag)} {new Date(art.scheduled_publish_at).toLocaleTimeString(localeTag, { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      ) : (
                        new Date(art.published_at).toLocaleDateString(localeTag)
                      )}
                    </td>

                    {/* Actions */}
                    <td className="sticky right-0 z-10 bg-white dark:bg-slate-900 group-hover:bg-slate-50 dark:group-hover:bg-slate-800/80 backdrop-blur-md py-2 px-2 text-right whitespace-nowrap shadow-[-6px_0_12px_rgba(0,0,0,0.08)] dark:shadow-[-6px_0_12px_rgba(0,0,0,0.28)] border-l border-slate-200 dark:border-slate-800">
                      <div className="inline-flex items-center gap-1 justify-end">
                        {art.status === 'SCHEDULED' && (
                          <button
                            type="button"
                            onClick={() => handlePublishScheduledNow(art)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 dark:bg-purple-500/20 dark:hover:bg-purple-500/30 text-purple-700 dark:text-purple-200 font-bold text-[11px] cursor-pointer transition-all border border-purple-200 dark:border-purple-500/40 active:scale-95 shadow-xs"
                            title={t('admOpsAExt.nw_btnPublishNowTitle')}
                          >
                            <Zap className="w-3.5 h-3.5 text-purple-600 dark:text-purple-300" />
                            <span className="hidden xl:inline">{t('admOpsAExt.nw_btnPublishNow')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(art)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-400 hover:text-indigo-800 dark:hover:text-indigo-300 font-bold text-[11px] cursor-pointer transition-all border border-indigo-200 dark:border-indigo-500/30 active:scale-95"
                          title={t('admOpsAExt.nw_btnEditArticleTitle')}
                        >
                          <Edit className="w-3.5 h-3.5" />
                          <span className="hidden xl:inline">{t('admOpsAExt.common_edit')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteArticle(art.id, art.title)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 text-rose-700 dark:text-rose-400 hover:text-rose-800 dark:hover:text-rose-300 font-bold text-[11px] cursor-pointer transition-all border border-rose-200 dark:border-rose-500/30 active:scale-95"
                          title={t('admOpsAExt.nw_btnDeleteArticleTitle')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span className="hidden xl:inline">{t('admOpsAExt.common_delete')}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )}

  {/* 5. Modal: AI Tự Động Viết Bài & Viết Lại Từ Link */}
      {isAiModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md animate-fade-in">
            <div className={`relative w-full ${aiMode === 'bulk' ? 'max-w-4xl' : 'max-w-2xl'} bg-slate-900 border border-slate-700/80 rounded-3xl p-5 sm:p-7 shadow-2xl space-y-4 text-slate-100 max-h-[92vh] overflow-y-auto custom-scrollbar transition-all duration-300`}>
              {/* Header */}
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 flex items-center justify-center text-white shadow-md">
                    <Sparkles className="w-5 h-5 animate-spin" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-white">
                      {t('admOpsAExt.nw_aiModalTitle')}
                    </h3>
                    <p className="text-xs text-slate-400">
                      {t('admOpsAExt.nw_aiModalSubtitle')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAiModalOpen(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-all cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Mode Switch Tabs */}
              <div className="grid grid-cols-3 p-1 rounded-2xl bg-slate-800 border border-slate-700 shadow-inner">
                <button
                  type="button"
                  onClick={() => setAiMode('bulk')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    aiMode === 'bulk'
                      ? 'bg-gradient-to-r from-purple-600 via-pink-600 to-rose-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Layers className="w-4 h-4 text-pink-200" />
                  <span>{t('admOpsAExt.nw_aiTabBulk')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAiMode('rewrite')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    aiMode === 'rewrite'
                      ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Globe className="w-4 h-4" />
                  <span>{t('admOpsAExt.nw_aiTabRewrite')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAiMode('template');
                    if (!aiSelectedGame) setAiSelectedGame(games[0] || null);
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    aiMode === 'template'
                      ? 'bg-gradient-to-r from-amber-500 to-rose-500 text-white shadow-md'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{t('admOpsAExt.nw_aiTabTemplate')}</span>
                </button>
              </div>

              {/* MODE 1: QUÉT HÀNG LOẠT LINK & TẠO HÀNG LOẠT BÀI VIẾT */}
              {aiMode === 'bulk' && (
                <div className="space-y-4 animate-fade-in">
                  {/* Banner hướng dẫn */}
                  <div className="p-3.5 rounded-2xl bg-gradient-to-r from-purple-950/50 via-slate-900 to-indigo-950/50 border border-purple-500/30 flex items-start gap-3">
                    <div className="w-8 h-8 rounded-xl bg-purple-500/20 text-purple-300 flex items-center justify-center shrink-0 mt-0.5">
                      <Layers className="w-4 h-4" />
                    </div>
                    <div className="space-y-1 text-xs">
                      <div className="font-bold text-white flex items-center gap-2">
                        <span>{t('admOpsAExt.nw_bulkBannerTitle')}</span>
                        <span className="px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 text-[10px] font-mono font-bold">
                          {t('admOpsAExt.nw_bulkBannerBadge')}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed">
                        {t('admOpsAExt.nw_bulkBannerDesc')}
                      </p>
                    </div>
                  </div>

                  {/* Khung Nhập Danh Sách Link */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-bold text-slate-200 flex items-center gap-2">
                        <FileText className="w-4 h-4 text-purple-400" />
                        <span>{t('admOpsAExt.nw_bulkUrlListLabel')}</span>
                        {(() => {
                          const count = bulkUrlsInput
                            .split('\n')
                            .map((l) => l.trim())
                            .filter((l) => /^https?:\/\//i.test(l)).length;
                          return (
                            <span className="px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-300 text-[11px] font-mono font-bold">
                              {count > 0 ? t('admOpsAExt.nw_bulkValidCount', { count }) : t('admOpsAExt.nw_bulkNoUrls')}
                            </span>
                          );
                        })()}
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handlePasteBulkUrlsFromClipboard}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-600/20 text-purple-300 border border-purple-500/30 hover:bg-purple-600/30 text-[11px] font-bold transition-all cursor-pointer"
                          title={t('admOpsAExt.nw_bulkPasteTitle')}
                        >
                          <ClipboardPaste className="w-3.5 h-3.5" />
                          <span>{t('admOpsAExt.nw_bulkPasteBtn')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleInsertSampleUrls}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-600/30 text-[11px] font-bold transition-all cursor-pointer"
                          title={t('admOpsAExt.nw_bulkSampleTitle')}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{t('admOpsAExt.nw_bulkSampleBtn')}</span>
                        </button>
                        {bulkUrlsInput && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (await appConfirm(t('admOpsAExt.nw_bulkConfirmClear'), { tone: 'danger' })) {
                                setBulkUrlsInput('');
                              }
                            }}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-400 transition-all cursor-pointer"
                            title={t('admOpsAExt.nw_bulkClearTitle')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <textarea
                      rows={5}
                      value={bulkUrlsInput}
                      onChange={(e) => setBulkUrlsInput(e.target.value)}
                      disabled={isBulkRunning}
                      placeholder={`https://cellphones.com.vn/sforum/code-blox-fruit\nhttps://b.download.com.vn/tong-hop-code-game-pirate-legends-huyen-thoai-hai-tac-2026.html\nhttps://gamek.vn/tong-hop-giftcode-moi-nhat-2026.chn`}
                      className="w-full p-3.5 rounded-2xl bg-slate-800/90 border border-slate-700 text-xs text-white font-mono leading-relaxed outline-none focus:border-purple-500 resize-y custom-scrollbar placeholder:text-slate-500 disabled:opacity-60"
                    />
                  </div>

                  {/* Cấu hình tùy chọn hàng loạt (Settings) */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3.5 rounded-2xl bg-slate-800/50 border border-slate-700/80 text-xs">
                    <label className="flex items-center gap-2 text-slate-200 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={bulkAutoDetectGame}
                        disabled={isBulkRunning}
                        onChange={(e) => setBulkAutoDetectGame(e.target.checked)}
                        className="rounded text-purple-600 focus:ring-purple-500"
                      />
                      <div>
                        <div className="font-bold flex items-center gap-1">
                          <Gamepad2 className="w-3.5 h-3.5 text-purple-400" />
                          <span>{t('admOpsAExt.nw_bulkAutoMatchGame')}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">{t('admOpsAExt.nw_bulkAutoMatchDesc')}</div>
                      </div>
                    </label>

                    <label className="flex items-center gap-2 text-slate-200 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={bulkUseGameLogo}
                        disabled={isBulkRunning}
                        onChange={(e) => setBulkUseGameLogo(e.target.checked)}
                        className="rounded text-purple-600 focus:ring-purple-500"
                      />
                      <div>
                        <div className="font-bold flex items-center gap-1">
                          <Image className="w-3.5 h-3.5 text-emerald-400" />
                          <span>{t('admOpsAExt.nw_bulkUseLogo')}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">{t('admOpsAExt.nw_bulkUseLogoDesc')}</div>
                      </div>
                    </label>

                    <div className="flex flex-col justify-center">
                      <label className="text-[10px] font-bold text-slate-400 mb-0.5">{t('admOpsAExt.nw_bulkPostStatusLabel')}</label>
                      <select
                        value={bulkPostStatus}
                        disabled={isBulkRunning}
                        onChange={(e) => setBulkPostStatus(e.target.value as any)}
                        className="px-2.5 py-1 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white font-bold outline-none focus:border-purple-500 cursor-pointer disabled:opacity-60"
                      >
                        <option value="PUBLISHED">{t('admOpsAExt.nw_bulkOptPublished')}</option>
                        <option value="DRAFT">{t('admOpsAExt.nw_bulkOptDraft')}</option>
                      </select>
                    </div>
                  </div>

                  {/* Nút Thực Thi */}
                  <div className="flex items-center justify-between pt-1">
                    <div className="text-[11px] text-slate-400">
                      {isBulkRunning ? (
                        <span className="text-purple-300 font-bold flex items-center gap-1.5 animate-pulse">
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-purple-400" />
                          <span>{t('admOpsAExt.nw_bulkProcessingLink', { current: bulkProgress.current, total: bulkProgress.total })}</span>
                        </span>
                      ) : (
                        <span>{t('admOpsAExt.nw_bulkIdleHint')}</span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {isBulkRunning ? (
                        <button
                          type="button"
                          onClick={handleStopBulk}
                          className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs shadow-lg transition-all cursor-pointer active:scale-95"
                        >
                          <StopCircle className="w-4 h-4" />
                          <span>{t('admOpsAExt.nw_bulkStopBtn')}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={
                            bulkUrlsInput
                              .split('\n')
                              .map((l) => l.trim())
                              .filter((l) => /^https?:\/\//i.test(l)).length === 0
                          }
                          onClick={handleStartBulkGeneration}
                          className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-purple-600 via-pink-600 to-rose-600 text-white font-black text-xs shadow-lg hover:shadow-purple-500/25 transition-all disabled:opacity-50 cursor-pointer active:scale-95"
                        >
                          <Play className="w-4 h-4 fill-white" />
                          <span>
                            {t('admOpsAExt.nw_bulkStartBtn', {
                              count: bulkUrlsInput
                                .split('\n')
                                .map((l) => l.trim())
                                .filter((l) => /^https?:\/\//i.test(l)).length,
                            })}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* TIẾN TRÌNH & BẢNG KẾT QUẢ THỜI GIAN THỰC */}
                  {bulkResults.length > 0 && (
                    <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3 pt-3">
                      {/* Progress summary bar */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-200">
                            {t('admOpsAExt.nw_bulkProgressHeader', { current: bulkProgress.current, total: bulkProgress.total })}
                          </span>
                          <span className="font-mono text-purple-300 font-bold">
                            {Math.round((bulkProgress.current / Math.max(1, bulkProgress.total)) * 100)}%
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-purple-500 via-pink-500 to-emerald-500 transition-all duration-300"
                            style={{
                              width: `${(bulkProgress.current / Math.max(1, bulkProgress.total)) * 100}%`,
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] pt-1">
                          <span className="px-2 py-0.5 rounded-md bg-slate-800 text-slate-300">
                            {t('admOpsAExt.nw_bulkSummaryTotal', { count: bulkProgress.total })}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300">
                            {t('admOpsAExt.nw_bulkSummarySuccess', { count: bulkProgress.successCount })}
                          </span>
                          {bulkProgress.errorCount > 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-rose-500/20 text-rose-300">
                              {t('admOpsAExt.nw_bulkSummaryError', { count: bulkProgress.errorCount })}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Danh sách kết quả chi tiết */}
                      <div className="max-h-64 overflow-y-auto space-y-2 pr-1 custom-scrollbar">
                        {bulkResults.map((item, idx) => (
                          <div
                            key={item.id}
                            className={`p-3 rounded-xl border text-xs transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                              item.status === 'success'
                                ? 'bg-emerald-950/20 border-emerald-700/40'
                                : item.status === 'error'
                                ? 'bg-rose-950/20 border-rose-700/40'
                                : item.status === 'crawling' || item.status === 'rewriting'
                                ? 'bg-purple-950/30 border-purple-600/50 shadow-sm'
                                : 'bg-slate-900/60 border-slate-800 text-slate-400'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              <span className="w-5 h-5 rounded-full bg-slate-800 text-[10px] font-mono font-bold flex items-center justify-center shrink-0 text-slate-300 mt-0.5">
                                {idx + 1}
                              </span>
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="font-bold text-white truncate text-xs flex items-center gap-2">
                                  {item.title ? (
                                    <span>{item.title}</span>
                                  ) : (
                                    <span className="font-mono text-slate-400">{item.url}</span>
                                  )}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-[10px]">
                                  {item.gameName && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-300 font-bold">
                                      {item.gameIcon && (
                                        <img
                                          src={item.gameIcon}
                                          alt=""
                                          className="w-3.5 h-3.5 rounded object-cover"
                                        />
                                      )}
                                      <span>{item.gameName}</span>
                                    </span>
                                  )}
                                  {item.codesCount !== undefined && item.codesCount > 0 && (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold font-mono">
                                      {t('admOpsAExt.nw_bulkCodesBadge', { count: item.codesCount })}
                                    </span>
                                  )}
                                  <span className="font-mono text-slate-400 truncate max-w-[240px]">
                                    {item.url}
                                  </span>
                                </div>
                              </div>
                            </div>

                            {/* Status badge & action */}
                            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                              {item.status === 'pending' && (
                                <span className="px-2 py-1 rounded-lg bg-slate-800 text-slate-400 text-[11px]">
                                  {t('admOpsAExt.nw_bulkStatusPending')}
                                </span>
                              )}
                              {item.status === 'crawling' && (
                                <span className="px-2 py-1 rounded-lg bg-sky-500/20 text-sky-300 text-[11px] font-bold flex items-center gap-1 animate-pulse">
                                  <RefreshCw className="w-3 h-3 animate-spin" />
                                  <span>{t('admOpsAExt.nw_bulkStatusCrawling')}</span>
                                </span>
                              )}
                              {item.status === 'rewriting' && (
                                <span className="px-2 py-1 rounded-lg bg-purple-500/20 text-purple-300 text-[11px] font-bold flex items-center gap-1 animate-pulse">
                                  <Sparkles className="w-3 h-3 animate-spin text-purple-300" />
                                  <span>{t('admOpsAExt.nw_bulkStatusRewriting')}</span>
                                </span>
                              )}
                              {item.status === 'success' && (
                                <div className="flex items-center gap-1.5">
                                  <span className="px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[11px] font-bold flex items-center gap-1">
                                    <Check className="w-3 h-3 text-emerald-400" />
                                    <span>{t('admOpsAExt.nw_bulkStatusDone')}</span>
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenCreatedArticle(item.createdArticleId)}
                                    className="px-2 py-1 rounded-lg bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-200 border border-indigo-500/30 text-[11px] font-bold transition-all cursor-pointer"
                                    title={t('admOpsAExt.nw_bulkEditArticleTitle')}
                                  >
                                    {t('admOpsAExt.nw_bulkEditArticleBtn')}
                                  </button>
                                </div>
                              )}
                              {item.status === 'error' && (
                                <span
                                  className="px-2 py-1 rounded-lg bg-rose-500/20 text-rose-300 text-[11px] font-bold truncate max-w-[160px]"
                                  title={item.errorMsg}
                                >
                                  ❌ {item.errorMsg || t('admOpsAExt.nw_bulkStatusErrorFallback')}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* MODE 2: REWRITE TỪ LINK HOẶC NỘI DUNG GỐC */}
              {aiMode === 'rewrite' && (
                <div className="space-y-4 animate-fade-in">
                  {/* Nhập link bài viết */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-200 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Globe className="w-4 h-4 text-indigo-400" />
                        <span>{t('admOpsAExt.nw_rewriteStep1Label')}</span>
                      </span>
                      <span className="text-[11px] text-indigo-400">{t('admOpsAExt.nw_rewriteStep1Badge')}</span>
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={crawlUrlInput}
                        onChange={(e) => setCrawlUrlInput(e.target.value)}
                        placeholder={t('admOpsAExt.nw_rewriteUrlPlaceholder')}
                        className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-800/90 border border-slate-700 text-xs text-white outline-none focus:border-indigo-500 font-mono"
                      />
                      <button
                        type="button"
                        disabled={isCrawlingUrl}
                        onClick={handleCrawlUrl}
                        className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-md transition-all disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isCrawlingUrl ? 'animate-spin' : ''}`} />
                        <span>{isCrawlingUrl ? t('admOpsAExt.nw_btnScanning') : t('admOpsAExt.nw_rewriteScanBtn')}</span>
                      </button>
                    </div>

                    {/* Social Media Hint */}
                    {/facebook\.com|fb\.com|fb\.watch|instagram\.com|tiktok\.com|threads\.net|twitter\.com|x\.com/i.test(crawlUrlInput) && (
                      <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2.5 text-xs text-amber-200 mt-2">
                        <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <p className="font-bold text-amber-300">{t('admOpsAExt.nw_rewriteSocialNoteTitle')}</p>
                          <p className="text-[11px] text-slate-300 leading-relaxed">
                            {t('admOpsAExt.nw_rewriteSocialNoteDesc')}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Thông tin quét được nếu có */}
                  {crawledData && (
                    <div className="p-3 rounded-2xl bg-indigo-950/40 border border-indigo-700/50 space-y-1.5 text-xs">
                      <div className="font-bold text-indigo-300 truncate">
                        📰 {crawledData.title || t('admOpsAExt.nw_rewriteReadSuccessFallback')}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 font-bold font-mono">
                          {t('admOpsAExt.nw_rewriteCodesFound', { count: crawledData.codes?.length || 0 })}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-bold">
                          {t('admOpsAExt.nw_rewriteImagesFound', { count: crawledData.images?.length || 0 })}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Nội dung bài viết thô (có thể paste trực tiếp) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                        <FileText className="w-4 h-4 text-indigo-400" />
                        <span>{t('admOpsAExt.nw_rewriteStep2Label')}</span>
                      </label>
                      <button
                        type="button"
                        onClick={handlePasteFromClipboard}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-200 border border-indigo-500/40 text-[11px] font-bold transition-all cursor-pointer shadow-sm active:scale-95"
                        title={t('admOpsAExt.nw_rewritePasteTitle')}
                      >
                        <ClipboardPaste className="w-3.5 h-3.5 text-indigo-300" />
                        <span>{t('admOpsAExt.nw_rewritePasteBtn')}</span>
                      </button>
                    </div>
                    <textarea
                      rows={5}
                      value={crawlRawContent}
                      onChange={(e) => setCrawlRawContent(e.target.value)}
                      placeholder={t('admOpsAExt.nw_rewriteRawPlaceholder')}
                      className="w-full p-3 rounded-xl bg-slate-800/80 border border-slate-700 text-xs text-white font-mono leading-relaxed outline-none focus:border-indigo-500 resize-y"
                    />
                    {crawlRawContent.length > 0 && (
                      <div className="flex justify-between items-center text-[10px] text-slate-400 px-1">
                        <span>{t('admOpsAExt.nw_rewriteCharLength', { count: crawlRawContent.length })}</span>
                        <button
                          type="button"
                          onClick={() => setCrawlRawContent('')}
                          className="text-rose-400 hover:underline cursor-pointer"
                        >
                          {t('admOpsAExt.nw_rewriteClearContent')}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Chọn Game liên kết */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      <Gamepad2 className="w-4 h-4 text-indigo-400" />
                      <span>{t('admOpsAExt.nw_rewriteStep3Label')}</span>
                    </label>
                    <SearchableGameSelect
                      games={games}
                      selectedGameSlug={aiSelectedGame?.slug || ''}
                      onSelectGame={(g) => setAiSelectedGame(g)}
                      placeholder={t('admOpsAExt.nw_searchGamePlaceholder')}
                      allowClear
                    />
                  </div>

                  {/* Action buttons */}
                  <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => setIsAiModalOpen(false)}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white"
                    >
                      {t('admOpsAExt.common_cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={isGeneratingAi || !crawlRawContent.trim()}
                      onClick={handleRunAiRewrite}
                      className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-600 text-white font-black text-xs shadow-lg hover:shadow-indigo-500/25 transition-all disabled:opacity-50 cursor-pointer active:scale-95"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>{isGeneratingAi ? t('admOpsAExt.nw_rewriteRunningBtn') : t('admOpsAExt.nw_rewriteRunBtn')}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* MODE 2: TẠO BÀI THEO TỰA GAME CÓ SẴN */}
              {aiMode === 'template' && (
                <div className="space-y-4 animate-fade-in">
                  {/* Step 1: Chọn Game */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      <Gamepad2 className="w-4 h-4 text-amber-400" />
                      <span>{t('admOpsAExt.nw_tplStep1Label')}</span>
                    </label>
                    <SearchableGameSelect
                      games={games}
                      selectedGameSlug={aiSelectedGame?.slug || ''}
                      onSelectGame={(g) => setAiSelectedGame(g)}
                      placeholder={t('admOpsAExt.nw_searchGamePlaceholder')}
                    />
                  </div>

                  {/* Step 2: Chọn Chủ Đề */}
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                      <FileText className="w-4 h-4 text-amber-400" />
                      <span>{t('admOpsAExt.nw_tplStep2Label')}</span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {[
                        {
                          id: 'codes',
                          label: t('admOpsAExt.nw_tplTopicCodesLabel'),
                          desc: t('admOpsAExt.nw_tplTopicCodesDesc'),
                        },
                        {
                          id: 'update',
                          label: t('admOpsAExt.nw_tplTopicUpdateLabel'),
                          desc: t('admOpsAExt.nw_tplTopicUpdateDesc'),
                        },
                        {
                          id: 'guide',
                          label: t('admOpsAExt.nw_tplTopicGuideLabel'),
                          desc: t('admOpsAExt.nw_tplTopicGuideDesc'),
                        },
                        {
                          id: 'event',
                          label: t('admOpsAExt.nw_tplTopicEventLabel'),
                          desc: t('admOpsAExt.nw_tplTopicEventDesc'),
                        },
                      ].map((topic) => (
                        <button
                          key={topic.id}
                          type="button"
                          onClick={() => setAiTopicType(topic.id as any)}
                          className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                            aiTopicType === topic.id
                              ? 'border-amber-500 bg-amber-500/15 shadow-sm'
                              : 'border-slate-800 bg-slate-800/40 hover:bg-slate-800'
                          }`}
                        >
                          <div className="text-xs font-bold text-white">{topic.label}</div>
                          <div className="text-[10px] text-slate-400 mt-0.5">{topic.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => setIsAiModalOpen(false)}
                      className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white"
                    >
                      {t('admOpsAExt.common_cancel')}
                    </button>
                    <button
                      type="button"
                      disabled={isGeneratingAi || !aiSelectedGame}
                      onClick={handleRunAiGenerator}
                      className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-rose-500 text-white font-bold text-xs shadow-lg hover:shadow-amber-500/25 transition-all disabled:opacity-50 cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>{isGeneratingAi ? t('admOpsAExt.nw_tplGeneratingBtn') : t('admOpsAExt.nw_tplGenerateBtn')}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* 6. Modal: Biên Tập / Tạo Mới Bài Viết (Portal ra document.body chống bị đè sidebar & layout 2 cột tối ưu) */}
      {isEditorOpen &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-5 md:p-6 bg-black/85 backdrop-blur-md animate-fade-in">
            {/* Hidden file inputs for auto-compression upload */}
            <input
              type="file"
              ref={coverFileInputRef}
              onChange={handleCoverFileUpload}
              accept="image/*"
              className="hidden"
            />
            <input
              type="file"
              ref={galleryFileInputRef}
              onChange={handleGalleryFileUpload}
              accept="image/*"
              className="hidden"
            />

            <div className="relative w-full max-w-6xl h-[92vh] max-h-[890px] bg-slate-900 border border-slate-700/80 rounded-3xl shadow-2xl flex flex-col overflow-hidden text-slate-100">
              {/* Header: Cố định trên cùng */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0 bg-slate-900/95">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center font-bold">
                    <Newspaper className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-lg font-black text-white">
                      {editingArticle.id ? t('admOpsAExt.nw_editorModalEditTitle') : t('admOpsAExt.nw_editorModalCreateTitle')}
                    </h3>
                    <p className="text-[11px] text-slate-400 hidden sm:block">
                      {t('admOpsAExt.nw_editorModalSubtitle')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditorOpen(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-all cursor-pointer"
                  title={t('admOpsAExt.nw_editorCloseTitle')}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Body: 2 Cột (Cột Trái 5 / Cột Phải 7) */}
              <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
                {/* CỘT TRÁI: Thông tin, Ảnh, Views & Cấu hình (Cuộn độc lập) */}
                <div className="lg:col-span-5 h-full overflow-y-auto p-4 sm:p-5 space-y-4 border-b lg:border-b-0 lg:border-r border-slate-800 custom-scrollbar">
                  {/* Tiêu đề */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-200">{t('admOpsAExt.nw_editorTitleLabel')}</label>
                    <input
                      type="text"
                      value={editingArticle.title || ''}
                      onChange={(e) => {
                        const newTitle = e.target.value;
                        const autoSlug = newTitle
                          .toLowerCase()
                          .normalize('NFD')
                          .replace(/[\u0300-\u036f]/g, '')
                          .replace(/[đĐ]/g, 'd')
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-+|-+$/g, '');
                        setEditingArticle({
                          ...editingArticle,
                          title: newTitle,
                          slug: editingArticle.slug && editingArticle.id ? editingArticle.slug : autoSlug,
                        });
                      }}
                      placeholder={t('admOpsAExt.nw_editorTitlePlaceholder')}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800/80 border border-slate-700 text-xs text-white outline-none focus:border-indigo-500 font-medium"
                    />
                  </div>

                  {/* Game liên kết */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-200">{t('admOpsAExt.nw_editorLinkedGameLabel')}</label>
                    <SearchableGameSelect
                      games={games}
                      selectedGameSlug={editingArticle.game_slug || ''}
                      onSelectGame={(g) => {
                        const rawLogo = g ? (g.cover_image_url || g.icon_url || '') : '';
                        const gameLogo = rawLogo.startsWith('/game_icons/') ? '' : rawLogo;
                        const isDefaultOrEmptyCover = !editingArticle.cover_url || editingArticle.cover_url.includes('images.unsplash.com');
                        setEditingArticle({
                          ...editingArticle,
                          game_id: g?.id,
                          game_slug: g?.slug,
                          game_name: g?.name,
                          cover_url: gameLogo || editingArticle.cover_url || '',
                          slug: (!editingArticle.slug || editingArticle.slug.startsWith('tin-tuc-game-')) && g?.slug
                            ? `${g.slug}-2026`
                            : editingArticle.slug,
                        });
                      }}
                      placeholder={t('admOpsAExt.nw_editorLinkedGamePlaceholder')}
                      allowClear
                    />
                  </div>

                  {/* URL Slug */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-200">{t('admOpsAExt.nw_editorSlugLabel')}</label>
                    <input
                      type="text"
                      value={editingArticle.slug || ''}
                      onChange={(e) =>
                        setEditingArticle({ ...editingArticle, slug: e.target.value })
                      }
                      placeholder="seo-article-url-slug"
                      className="w-full px-3 py-2 rounded-xl bg-slate-800/80 border border-slate-700 text-xs text-white font-mono outline-none focus:border-indigo-500"
                    />
                  </div>

                  {/* Ảnh bìa chính (Cover URL) kèm nút Nén tự động & Nút Dùng logo game */}
                  <div className="p-3.5 rounded-2xl bg-slate-800/50 border border-slate-700/80 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                        <Image className="w-4 h-4 text-indigo-400" />
                        <span>{t('admOpsAExt.nw_editorCoverLabel')}</span>
                      </label>
                      <div className="flex items-center gap-2">
                        {editingArticle.game_slug && (
                          <button
                            type="button"
                            onClick={() => {
                              const foundGame = games.find((g) => g.slug === editingArticle.game_slug || g.id === editingArticle.game_slug);
                              const rawLogo = foundGame?.cover_image_url || foundGame?.icon_url || '';
                              const gameLogo = (rawLogo && !rawLogo.startsWith('/game_icons/')) ? rawLogo : '/og-image.jpg';
                              setEditingArticle({ ...editingArticle, cover_url: gameLogo });
                              onShowToast(t('admOpsAExt.nw_toastCoverChangedTitle'), t('admOpsAExt.nw_toastCoverChangedMsg'), 'success');
                            }}
                            className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-600/30 text-[11px] font-bold cursor-pointer transition-all"
                            title={t('admOpsAExt.nw_editorUseLogoTitle')}
                          >
                            <Gamepad2 className="w-3 h-3" />
                            <span>{t('admOpsAExt.nw_editorUseLogoBtn')}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isCompressingCover}
                          onClick={() => coverFileInputRef.current?.click()}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-600/30 text-[11px] font-bold cursor-pointer disabled:opacity-50 transition-all"
                          title={t('admOpsAExt.nw_editorUploadCoverTitle')}
                        >
                          <Upload className="w-3 h-3" />
                          <span>{isCompressingCover ? t('admOpsAExt.nw_compressingBtn') : t('admOpsAExt.nw_editorUploadCoverBtn')}</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex gap-2 items-center">
                      <input
                        type="text"
                        value={editingArticle.cover_url || ''}
                        onChange={(e) =>
                          setEditingArticle({
                            ...editingArticle,
                            cover_url: optimizeImageUrl(e.target.value, 1200),
                          })
                        }
                        placeholder={editingArticle.game_slug ? t('admOpsAExt.nw_editorCoverPlaceholderGame', { slug: editingArticle.game_slug }) : t('admOpsAExt.nw_editorCoverPlaceholderDefault')}
                        className={`flex-1 px-3 py-2 rounded-xl bg-slate-900 border text-xs text-white outline-none font-mono ${
                          coverValidation.status === 'invalid'
                            ? 'border-rose-500 focus:border-rose-400'
                            : 'border-slate-700 focus:border-indigo-500'
                        }`}
                      />
                      {editingArticle.cover_url && (
                        <div className="relative w-12 h-9 rounded-lg overflow-hidden border border-slate-600 shrink-0 bg-black/40">
                          <img
                            src={editingArticle.cover_url}
                            alt="Cover"
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.target as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        </div>
                      )}
                    </div>

                    {/* Báo lỗi trực tiếp nếu ảnh 404 hoặc bị lỗi */}
                    {coverValidation.status === 'invalid' && (
                      <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                        <span>{coverValidation.message}</span>
                      </div>
                    )}

                    {/* Hộp chọn ảnh bìa chuyên đề có sẵn (Preset selector) */}
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1 border-t border-slate-700/50">
                      <span className="text-[11px] text-slate-400 font-medium shrink-0">{t('admOpsAExt.nw_editorPresetCoverLabel')}</span>
                      <select
                        onChange={(e) => {
                          if (e.target.value) {
                            setEditingArticle({ ...editingArticle, cover_url: e.target.value });
                          }
                        }}
                        value={editingArticle.cover_url?.startsWith('/news_covers/') ? editingArticle.cover_url : ''}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-xs outline-none focus:border-indigo-500 cursor-pointer"
                      >
                        <option value="">{t('admOpsAExt.nw_presetCoverDefaultOpt')}</option>
                        <option value="/news_covers/thi-truong-game-viet-nam.webp">{t('admOpsAExt.nw_presetCoverMarket')}</option>
                        <option value="/news_covers/cktg-2026-esports.webp">{t('admOpsAExt.nw_presetCoverEsports')}</option>
                        <option value="/news_covers/apple-arcade-games.webp">{t('admOpsAExt.nw_presetCoverMobile')}</option>
                        <option value="/news_covers/game-offline-hay.webp">{t('admOpsAExt.nw_presetCoverOffline')}</option>
                        <option value="/news_covers/qua-tang-giftcode-vip.webp">{t('admOpsAExt.nw_presetCoverGiftcode')}</option>
                        <option value="/news_covers/xac-thuc-tai-khoan-game.webp">{t('admOpsAExt.nw_presetCoverSecurity')}</option>
                        <option value="/news_covers/nhan-luc-nganh-game.webp">{t('admOpsAExt.nw_presetCoverIndustry')}</option>
                        <option value="/news_covers/blv-esports-viet-nam.webp">{t('admOpsAExt.nw_presetCoverCommunity')}</option>
                        <option value="/news_covers/board-game-van-hoa-viet.webp">{t('admOpsAExt.nw_presetCoverBoardgame')}</option>
                        <option value="/news_covers/xbox-games-collection.webp">{t('admOpsAExt.nw_presetCoverXbox')}</option>
                      </select>
                    </div>
                  </div>

                  {/* THƯ VIỆN HÌNH ẢNH (Ảnh Minh Họa / Phụ) KÈM NÉN TỰ ĐỘNG */}
                  <div className="p-3.5 rounded-2xl bg-slate-800/50 border border-slate-700/80 space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
                        <ImageIcon className="w-4 h-4 text-emerald-400" />
                        <span>{t('admOpsAExt.nw_galleryTitle', { count: editingArticle.gallery_urls?.length || 0 })}</span>
                      </label>
                      <button
                        type="button"
                        disabled={isCompressingGallery}
                        onClick={() => galleryFileInputRef.current?.click()}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/30 text-[11px] font-bold cursor-pointer disabled:opacity-50 transition-all"
                        title={t('admOpsAExt.nw_galleryUploadTitle')}
                      >
                        <Upload className="w-3 h-3" />
                        <span>{isCompressingGallery ? t('admOpsAExt.nw_compressingBtn') : t('admOpsAExt.nw_galleryUploadBtn')}</span>
                      </button>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={galleryInputValue}
                        onChange={(e) => setGalleryInputValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (e.isComposing || e.keyCode === 229) return;
                            e.preventDefault();
                            handleAddGalleryImage();
                          }
                        }}
                        placeholder={t('admOpsAExt.nw_galleryUrlPlaceholder')}
                        className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={handleAddGalleryImage}
                        className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition-all cursor-pointer whitespace-nowrap"
                      >
                        {t('admOpsAExt.nw_galleryAddLinkBtn')}
                      </button>
                    </div>

                    {/* Danh sách ảnh trong Gallery */}
                    {editingArticle.gallery_urls && editingArticle.gallery_urls.length > 0 ? (
                      <div className="grid grid-cols-2 gap-2 pt-1 max-h-56 overflow-y-auto pr-1 custom-scrollbar">
                        {editingArticle.gallery_urls.map((imgUrl, idx) => (
                          <div
                            key={idx}
                            className="relative group rounded-xl overflow-hidden border border-slate-700 bg-slate-900 p-1.5 flex flex-col gap-1.5 shadow-sm"
                          >
                            <div className="aspect-video w-full rounded-lg overflow-hidden bg-black/40">
                              <img
                                src={imgUrl}
                                alt={`Gallery ${idx + 1}`}
                                className="w-full h-full object-cover"
                                loading="lazy"
                                onError={(e) => {
                                  (e.target as HTMLImageElement).src =
                                    'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=300&q=80';
                                }}
                              />
                            </div>
                            <div className="flex items-center justify-between gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  handleInsertGalleryImageIntoText(imgUrl, t('admOpsAExt.nw_galleryIllustrationAlt', { index: idx + 1 }))
                                }
                                className="flex-1 px-1.5 py-1 rounded-md bg-indigo-500/20 hover:bg-indigo-600 text-indigo-300 hover:text-white font-bold text-[10px] transition-all cursor-pointer truncate"
                                title={t('admOpsAExt.nw_galleryInsertTitle')}
                              >
                                {t('admOpsAExt.nw_galleryInsertBtn')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSetGalleryAsCover(imgUrl)}
                                className="px-1.5 py-1 rounded-md bg-amber-500/20 hover:bg-amber-600 text-amber-300 hover:text-white font-bold text-[10px] transition-all cursor-pointer"
                                title={t('admOpsAExt.nw_gallerySetCoverTitle')}
                              >
                                {t('admOpsAExt.nw_gallerySetCoverBtn')}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveGalleryImage(imgUrl)}
                                className="p-1 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/20 transition-all cursor-pointer"
                                title={t('admOpsAExt.nw_galleryRemoveTitle')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-400 italic">
                        {t('admOpsAExt.nw_galleryEmptyHint')}
                      </p>
                    )}
                  </div>

                  {/* CÀI ĐẶT LƯỢT XEM & TĂNG TRƯỞNG */}
                  <div className="p-3.5 rounded-2xl bg-indigo-950/40 border border-indigo-700/50 space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-indigo-300 flex items-center gap-1.5">
                        <TrendingUp className="w-4 h-4 text-indigo-400" />
                        <span>{t('admOpsAExt.nw_viewsSettingsTitle')}</span>
                      </label>
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-mono font-bold">
                        {t('admOpsAExt.nw_viewsCurrentBadge', { count: formatNumber(newsService.getDisplayViews(editingArticle)) })}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-300 flex items-center gap-1">
                          <Eye className="w-3 h-3 text-slate-400" />
                          <span>{t('admOpsAExt.nw_viewsBaseLabel')}</span>
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={10}
                          value={
                            editingArticle.virtual_views !== undefined
                              ? editingArticle.virtual_views
                              : 120
                          }
                          onChange={(e) =>
                            setEditingArticle({
                              ...editingArticle,
                              virtual_views: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          placeholder={t('admOpsAExt.nw_viewsBasePlaceholder')}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono font-bold text-white outline-none focus:border-indigo-400"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-300 flex items-center gap-1">
                          <TrendingUp className="w-3 h-3 text-slate-400" />
                          <span>{t('admOpsAExt.nw_viewsGrowthRateLabel')}</span>
                        </label>
                        <select
                          value={
                            editingArticle.views_growth_rate !== undefined
                              ? editingArticle.views_growth_rate
                              : 1.0
                          }
                          onChange={(e) =>
                            setEditingArticle({
                              ...editingArticle,
                              views_growth_rate: Number(e.target.value),
                            })
                          }
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-white outline-none focus:border-indigo-400"
                        >
                          <option value={0}>{t('admOpsAExt.nw_viewsGrowth0')}</option>
                          <option value={0.5}>{t('admOpsAExt.nw_viewsGrowth05')}</option>
                          <option value={1.0}>{t('admOpsAExt.nw_viewsGrowth10')}</option>
                          <option value={1.5}>{t('admOpsAExt.nw_viewsGrowth15')}</option>
                          <option value={2.0}>{t('admOpsAExt.nw_viewsGrowth20')}</option>
                          <option value={3.0}>{t('admOpsAExt.nw_viewsGrowth30')}</option>
                        </select>
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-400">
                      {t('admOpsAExt.nw_viewsGrowthHint')}
                    </p>
                  </div>

                  {/* Tóm tắt ngắn (Excerpt) */}
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-200">{t('admOpsAExt.nw_editorExcerptLabel')}</label>
                    <textarea
                      rows={2}
                      value={editingArticle.excerpt || ''}
                      onChange={(e) =>
                        setEditingArticle({ ...editingArticle, excerpt: e.target.value })
                      }
                      placeholder={t('admOpsAExt.nw_editorExcerptPlaceholder')}
                      className="w-full px-3.5 py-2 rounded-xl bg-slate-800/80 border border-slate-700 text-xs text-white outline-none focus:border-indigo-500 resize-none"
                    />
                  </div>

                  {/* Danh sách Giftcode đính kèm */}
                  <div className="space-y-2 p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25">
                    <label className="text-xs font-bold text-amber-300 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <Gift className="w-4 h-4 text-amber-400" />
                        <span>{t('admOpsAExt.nw_editorCodesLabel')}</span>
                      </span>
                      <span className="text-[10px] text-slate-400">{t('admOpsAExt.nw_editorCodesOneTap')}</span>
                    </label>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={codeInputValue}
                        onChange={(e) => setCodeInputValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (e.isComposing || e.keyCode === 229) return;
                            e.preventDefault();
                            handleAddCodeToArticle();
                          }
                        }}
                        placeholder={t('admOpsAExt.nw_editorCodesPlaceholder')}
                        className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-mono uppercase text-white outline-none focus:border-amber-400"
                      />
                      <button
                        type="button"
                        onClick={handleAddCodeToArticle}
                        className="px-3 py-2 rounded-xl bg-amber-500 text-black font-bold text-xs hover:bg-amber-400 transition-all cursor-pointer whitespace-nowrap"
                      >
                        {t('admOpsAExt.nw_editorAddCodeBtn')}
                      </button>
                    </div>

                    {editingArticle.codes && editingArticle.codes.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {editingArticle.codes.map((c) => (
                          <span
                            key={c}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 border border-amber-500/40 font-mono font-bold text-[11px] text-amber-300"
                          >
                            {c}
                            <button
                              type="button"
                              onClick={() => handleRemoveCodeFromArticle(c)}
                              className="text-slate-400 hover:text-rose-400 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Tags & Thời gian đọc */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-200">{t('admOpsAExt.nw_editorTagsLabel')}</label>
                      <input
                        type="text"
                        value={tagInputValue}
                        onChange={(e) => setTagInputValue(e.target.value)}
                        placeholder={t('admOpsAExt.nw_editorTagsPlaceholder')}
                        className="w-full px-3 py-2 rounded-xl bg-slate-800/80 border border-slate-700 text-xs text-white outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-200">{t('admOpsAExt.nw_editorReadTimeLabel')}</label>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={editingArticle.read_time_minutes || 3}
                        onChange={(e) =>
                          setEditingArticle({
                            ...editingArticle,
                            read_time_minutes: Number(e.target.value) || 3,
                          })
                        }
                        className="w-full px-3 py-2 rounded-xl bg-slate-800/80 border border-slate-700 text-xs text-white outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>

                  {/* Trạng thái & Ghim */}
                  <div className="flex flex-wrap items-center gap-3 p-3 rounded-2xl bg-slate-800/50 border border-slate-700/60">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-200">
                      <input
                        type="checkbox"
                        checked={editingArticle.is_featured || false}
                        onChange={(e) =>
                          setEditingArticle({
                            ...editingArticle,
                            is_featured: e.target.checked,
                          })
                        }
                        className="rounded text-indigo-500 focus:ring-indigo-500"
                      />
                      <span>{t('admOpsAExt.nw_editorPinFeatured')}</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-200">
                      <input
                        type="checkbox"
                        checked={editingArticle.is_hot || false}
                        onChange={(e) =>
                          setEditingArticle({ ...editingArticle, is_hot: e.target.checked })
                        }
                        className="rounded text-rose-500 focus:ring-rose-500"
                      />
                      <span>{t('admOpsAExt.nw_editorHotLabel')}</span>
                    </label>

                    <div className="ml-auto flex items-center gap-2">
                      <select
                        value={editingArticle.status || 'PUBLISHED'}
                        onChange={(e) => {
                          const newSt = e.target.value as 'PUBLISHED' | 'DRAFT' | 'SCHEDULED';
                          setEditingArticle({
                            ...editingArticle,
                            status: newSt,
                            scheduled_publish_at:
                              newSt === 'SCHEDULED' && !editingArticle.scheduled_publish_at
                                ? new Date(Date.now() + 60 * 60 * 1000).toISOString()
                                : editingArticle.scheduled_publish_at,
                          });
                        }}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-bold outline-none cursor-pointer transition-colors ${
                          editingArticle.status === 'SCHEDULED'
                            ? 'bg-purple-950 border-purple-500 text-purple-200'
                            : editingArticle.status === 'DRAFT'
                            ? 'bg-amber-950 border-amber-500 text-amber-200'
                            : 'bg-slate-900 border-slate-700 text-white'
                        }`}
                      >
                        <option value="PUBLISHED">{t('admOpsAExt.nw_editorStatusPublishedOpt')}</option>
                        <option value="SCHEDULED">{t('admOpsAExt.nw_editorStatusScheduledOpt')}</option>
                        <option value="DRAFT">{t('admOpsAExt.nw_editorStatusDraftOpt')}</option>
                      </select>
                    </div>
                  </div>

                  {/* Khung cấu hình Lịch Hẹn Đăng khi chọn status SCHEDULED */}
                  {editingArticle.status === 'SCHEDULED' && (
                    <div className="p-3 rounded-xl bg-purple-950/40 border border-purple-500/40 space-y-2 animate-fade-in">
                      <div className="flex items-center justify-between text-xs font-bold text-purple-300">
                        <span className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-purple-400" />
                          {t('admOpsAExt.nw_editorScheduleLabel')}
                        </span>
                        {editingArticle.scheduled_publish_at && (
                          <span className="text-[10px] font-mono text-purple-200 font-semibold bg-purple-900/60 px-2 py-0.5 rounded">
                            {new Date(editingArticle.scheduled_publish_at).toLocaleString(localeTag)}
                          </span>
                        )}
                      </div>
                      <input
                        type="datetime-local"
                        value={formatForDatetimeLocal(editingArticle.scheduled_publish_at)}
                        onChange={(e) => {
                          const val = e.target.value;
                          const iso = val ? new Date(val).toISOString() : '';
                          setEditingArticle({
                            ...editingArticle,
                            scheduled_publish_at: iso,
                          });
                        }}
                        className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-purple-500/50 text-xs font-mono text-white outline-none focus:border-purple-400"
                      />
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[10px] text-slate-400 font-medium">{t('admOpsAExt.nw_editorQuickScheduleLabel')}</span>
                        <button
                          type="button"
                          onClick={() => setScheduledPresetHours(1)}
                          className="px-2 py-0.5 rounded-md bg-purple-900/60 hover:bg-purple-800 text-purple-200 text-[10px] font-bold border border-purple-500/30 transition-all cursor-pointer"
                        >
                          {t('admOpsAExt.nw_editorPresetPlus1h')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setScheduledPresetHours(3)}
                          className="px-2 py-0.5 rounded-md bg-purple-900/60 hover:bg-purple-800 text-purple-200 text-[10px] font-bold border border-purple-500/30 transition-all cursor-pointer"
                        >
                          {t('admOpsAExt.nw_editorPresetPlus3h')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setScheduledPresetHours(6)}
                          className="px-2 py-0.5 rounded-md bg-purple-900/60 hover:bg-purple-800 text-purple-200 text-[10px] font-bold border border-purple-500/30 transition-all cursor-pointer"
                        >
                          {t('admOpsAExt.nw_editorPresetPlus6h')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setScheduledPresetMorning()}
                          className="px-2 py-0.5 rounded-md bg-purple-900/60 hover:bg-purple-800 text-purple-200 text-[10px] font-bold border border-purple-500/30 transition-all cursor-pointer"
                        >
                          {t('admOpsAExt.nw_editorPresetTomorrowMorning')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setScheduledPresetEvening()}
                          className="px-2 py-0.5 rounded-md bg-purple-900/60 hover:bg-purple-800 text-purple-200 text-[10px] font-bold border border-purple-500/30 transition-all cursor-pointer"
                        >
                          {t('admOpsAExt.nw_editorPresetTomorrowEvening')}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* CỘT PHẢI: Khung Soạn Thảo & Xem Trước Live Preview */}
                <div className="lg:col-span-7 h-full flex flex-col p-4 sm:p-5 min-h-0 bg-slate-950/40">
                  {/* Header Cột Phải & Toolbar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800 shrink-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black text-white uppercase tracking-wider">
                        {t('admOpsAExt.nw_editorContentTitle')}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono">
                        {t('admOpsAExt.nw_editorCharCount', { count: editingArticle.content?.length || 0 })}
                      </span>
                    </div>

                    {/* Tab Switch: Soạn Thảo vs Xem Trước */}
                    <div className="inline-flex p-1 rounded-xl bg-slate-800 border border-slate-700 shadow-inner">
                      <button
                        type="button"
                        onClick={() => setActiveEditorTab('edit')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          activeEditorTab === 'edit'
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {t('admOpsAExt.nw_editorTabWrite')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveEditorTab('preview')}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          activeEditorTab === 'preview'
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {t('admOpsAExt.nw_editorTabPreview')}
                      </button>
                    </div>
                  </div>

                  {/* Toolbar các nút định dạng nhanh khi ở Tab Soạn Thảo */}
                  {activeEditorTab === 'edit' && (
                    <div className="flex flex-wrap items-center gap-1.5 py-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToolbarAction('bold')}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        title={t('admOpsAExt.nw_tbBoldTitle')}
                      >
                        <Bold className="w-3.5 h-3.5" />
                        <span>{t('admOpsAExt.nw_tbBold')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToolbarAction('h2')}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        title={t('admOpsAExt.nw_tbH2Title')}
                      >
                        <Heading2 className="w-3.5 h-3.5" />
                        <span>H2</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToolbarAction('h3')}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        title={t('admOpsAExt.nw_tbH3Title')}
                      >
                        <Heading3 className="w-3.5 h-3.5" />
                        <span>H3</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToolbarAction('list')}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        title={t('admOpsAExt.nw_tbListTitle')}
                      >
                        <List className="w-3.5 h-3.5" />
                        <span>{t('admOpsAExt.nw_tbList')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToolbarAction('quote')}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1 cursor-pointer"
                        title={t('admOpsAExt.nw_tbQuoteTitle')}
                      >
                        <Quote className="w-3.5 h-3.5" />
                        <span>{t('admOpsAExt.nw_tbQuote')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToolbarAction('image')}
                        className="px-2.5 py-1 rounded-lg bg-indigo-500/20 border border-indigo-500/40 hover:bg-indigo-500/30 text-indigo-300 text-xs font-bold flex items-center gap-1 cursor-pointer ml-auto"
                        title={t('admOpsAExt.nw_tbImageTitle')}
                      >
                        <Image className="w-3.5 h-3.5" />
                        <span>{t('admOpsAExt.nw_tbImage')}</span>
                      </button>
                    </div>
                  )}

                  {/* Khu Vực Soạn Thảo hoặc Live Preview */}
                  <div className="flex-1 min-h-0 relative flex flex-col pt-1">
                    {activeEditorTab === 'edit' ? (
                      <div className="flex-1 min-h-0 flex flex-col">
                        <textarea
                          ref={contentTextareaRef}
                          value={editingArticle.content || ''}
                          onChange={(e) =>
                            setEditingArticle({ ...editingArticle, content: e.target.value })
                          }
                          placeholder={t('admOpsAExt.nw_editorContentPlaceholder')}
                          className="flex-1 min-h-[300px] w-full p-4 rounded-2xl bg-slate-900 border border-slate-700 text-xs text-slate-100 font-mono leading-relaxed outline-none focus:border-indigo-500 resize-none overflow-y-auto"
                        />
                        <div className="pt-2 text-[11px] text-slate-400 flex items-center justify-between">
                          <span>
                            {t('admOpsAExt.nw_editorInsertImgHint')}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="flex-1 min-h-[300px] w-full p-5 rounded-2xl bg-slate-900 border border-slate-700 overflow-y-auto space-y-3.5 text-xs text-slate-200 leading-relaxed custom-scrollbar">
                        {editingArticle.cover_url && (
                          <div className="mb-4 rounded-2xl overflow-hidden border border-slate-700 bg-black/40">
                            <img
                              src={editingArticle.cover_url}
                              alt="Cover"
                              className="w-full max-h-56 object-cover"
                              loading="lazy"
                            />
                          </div>
                        )}
                        <h2 className="text-base sm:text-lg font-black text-white">
                          {editingArticle.title || t('admOpsAExt.nw_previewUntitled')}
                        </h2>
                        {editingArticle.excerpt && (
                          <p className="text-xs text-slate-400 italic border-l-2 border-indigo-500 pl-3 py-1 bg-slate-800/40 rounded-r-lg">
                            {editingArticle.excerpt}
                          </p>
                        )}
                        <div className="space-y-3 pt-2">
                          {(editingArticle.content || t('admOpsAExt.nw_previewNoContent')).split('\n\n').map((block, idx) => {
                            const trimmed = block.trim();
                            if (!trimmed) return null;
                            if (trimmed.startsWith('## ')) {
                              return (
                                <h3
                                  key={idx}
                                  className="text-sm font-black text-white pt-2 border-b border-slate-800 pb-1"
                                >
                                  {trimmed.replace(/^##\s+/, '')}
                                </h3>
                              );
                            }
                            if (trimmed.startsWith('### ')) {
                              return (
                                <h4
                                  key={idx}
                                  className="text-xs font-bold text-indigo-400 pt-1"
                                >
                                  {trimmed.replace(/^###\s+/, '')}
                                </h4>
                              );
                            }
                            if (trimmed.startsWith('> ')) {
                              return (
                                <blockquote
                                  key={idx}
                                  className="p-3 rounded-xl bg-amber-500/10 border-l-4 border-amber-400 text-amber-200 text-xs"
                                >
                                  {trimmed.replace(/^>\s+/, '')}
                                </blockquote>
                              );
                            }
                            const imgMatch = trimmed.match(/^!\[(.*?)\]\((.*?)\)$/);
                            if (imgMatch) {
                              return (
                                <figure key={idx} className="my-3 text-center">
                                  <img
                                    src={imgMatch[2]}
                                    alt={imgMatch[1]}
                                    className="w-full max-h-72 object-cover rounded-xl border border-slate-700 shadow-md mx-auto"
                                    loading="lazy"
                                  />
                                  {imgMatch[1] && (
                                    <figcaption className="text-[11px] text-slate-400 italic mt-1">
                                      {imgMatch[1]}
                                    </figcaption>
                                  )}
                                </figure>
                              );
                            }
                            return (
                              <p key={idx} className="text-xs text-slate-300 leading-relaxed">
                                {trimmed}
                              </p>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Footer: Cố định dưới đáy */}
              <div className="px-5 py-3.5 border-t border-slate-800 shrink-0 bg-slate-900/95 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  {editingArticle.id && (
                    <button
                      type="button"
                      onClick={() => {
                        if (editingArticle.id) {
                          handleDeleteArticle(editingArticle.id, editingArticle.title || t('admOpsAExt.nw_articleNounFallback'));
                          setIsEditorOpen(false);
                        }
                      }}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 hover:text-rose-300 border border-rose-500/30 font-bold text-xs transition-all active:scale-95 cursor-pointer shadow-xs"
                      title={t('admOpsAExt.nw_btnDeleteArticleTitle')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t('admOpsAExt.nw_editorDeleteBtn')}</span>
                    </button>
                  )}
                  <div className="text-[11px] text-slate-400 hidden sm:flex items-center gap-2">
                    <span className="font-mono">/news/{editingArticle.slug || 'slug'}</span>
                    <span>•</span>
                    <span
                      className={
                        editingArticle.status === 'PUBLISHED'
                          ? 'text-emerald-400 font-bold'
                          : editingArticle.status === 'SCHEDULED'
                          ? 'text-purple-400 font-bold'
                          : 'text-amber-400 font-bold'
                      }
                    >
                      {editingArticle.status === 'PUBLISHED'
                        ? t('admOpsAExt.nw_editorFooterStatusPublished')
                        : editingArticle.status === 'SCHEDULED'
                        ? t('admOpsAExt.nw_editorFooterStatusScheduled', {
                            time: editingArticle.scheduled_publish_at
                              ? new Date(editingArticle.scheduled_publish_at).toLocaleString(localeTag)
                              : t('admOpsAExt.nw_editorScheduleUnset'),
                          })
                        : t('admOpsAExt.nw_editorFooterStatusDraft')}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3 ml-auto">
                  <button
                    type="button"
                    onClick={() => setIsEditorOpen(false)}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition-all cursor-pointer"
                  >
                    {t('admOpsAExt.common_cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPreviewOpen(true)}
                    className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-sky-300 font-bold text-xs transition-all cursor-pointer shadow-sm active:scale-95"
                    title={t('admOpsAExt.nw_editorFullPreviewTitle')}
                  >
                    <Eye className="w-4 h-4 text-sky-400" />
                    <span>{t('admOpsAExt.nw_editorFullPreviewBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveArticle}
                    disabled={coverValidation.status === 'invalid'}
                    className={`flex items-center gap-1.5 px-6 py-2.5 rounded-xl font-black text-xs transition-all shadow-md active:scale-95 ${
                      coverValidation.status === 'invalid'
                        ? 'bg-slate-700 text-slate-400 cursor-not-allowed opacity-60'
                        : 'bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer'
                    }`}
                  >
                    <Save className="w-4 h-4" />
                    <span>{t('admOpsAExt.nw_editorSavePublishBtn')}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Modal Xem Trước Đầy Đủ (NewsDetailModal) */}
      {isPreviewOpen &&
        createPortal(
          <div className="fixed inset-0 z-[10000] overflow-y-auto bg-slate-950 p-2 sm:p-6 animate-fade-in">
            <div className="max-w-5xl mx-auto">
              <div className="mb-4 flex items-center justify-between p-3 rounded-2xl bg-slate-900 border border-slate-800 text-white shadow-xl">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-400">
                  <Eye className="w-4 h-4" />
                  <span>{t('admOpsAExt.nw_fullPreviewBanner')}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPreviewOpen(false)}
                  className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white transition-all cursor-pointer"
                >
                  {t('admOpsAExt.nw_fullPreviewCloseBtn')}
                </button>
              </div>
              <NewsDetailModal
                article={
                  {
                    ...editingArticle,
                    id: editingArticle.id || 'preview_id',
                    slug: editingArticle.slug || 'preview-slug',
                    title: editingArticle.title || t('admOpsAExt.nw_fullPreviewTitleFallback'),
                    content: editingArticle.content || t('admOpsAExt.nw_fullPreviewContentFallback'),
                    cover_url:
                      (editingArticle.cover_url && !editingArticle.cover_url.startsWith('/game_icons/'))
                        ? editingArticle.cover_url
                        : '/news_covers/thi-truong-game-viet-nam.webp',
                    status: editingArticle.status || 'PUBLISHED',
                    published_at: editingArticle.published_at || new Date().toISOString(),
                    author: editingArticle.author || 'Pine Universal Mall',
                    source_name: editingArticle.source_name || 'Pine Universal Mall',
                  } as NewsArticle
                }
                onClose={() => setIsPreviewOpen(false)}
                onShowToast={onShowToast}
              />
            </div>
          </div>,
          document.body
        )}

      {/* 6. Modal: Trung Tâm Tự Động Hóa 24/7 & Lập Lịch */}
      {isAutomationModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-5 bg-black/85 backdrop-blur-md animate-fade-in">
            <div className="relative w-full max-w-4xl bg-slate-900 border border-slate-700/80 rounded-3xl p-5 sm:p-7 shadow-2xl space-y-5 text-slate-100 max-h-[92vh] overflow-y-auto custom-scrollbar flex flex-col">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-emerald-500 via-teal-500 to-cyan-600 flex items-center justify-center text-white shadow-lg shrink-0">
                    <Bot className="w-6 h-6 animate-pulse" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-black text-white tracking-tight">
                        {t('admOpsAExt.nw_autoModalTitle')}
                      </h2>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                        Autopilot
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      {t('admOpsAExt.nw_autoModalSubtitle')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-auto">
                  <button
                    type="button"
                    disabled={isTriggeringAutoCrawl}
                    onClick={handleTriggerAllSourcesNow}
                    className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs shadow-md transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                    title={t('admOpsAExt.nw_autoScanAllTitle')}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isTriggeringAutoCrawl ? 'animate-spin' : ''}`} />
                    <span>{isTriggeringAutoCrawl ? t('admOpsAExt.nw_btnScanning') : t('admOpsAExt.nw_autoScanAllBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAutomationModalOpen(false)}
                    className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-all cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="flex items-center gap-2 p-1.5 bg-slate-800/80 rounded-2xl border border-slate-700/60 shrink-0">
                <button
                  type="button"
                  onClick={() => setAutomationActiveTab('sources')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    automationActiveTab === 'sources'
                      ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-white hover:bg-slate-700/50'
                  }`}
                >
                  <Radio className="w-4 h-4" />
                  <span>{t('admOpsAExt.nw_autoTabSources', { count: autoSources.length })}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAutomationActiveTab('schedule')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    automationActiveTab === 'schedule'
                      ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-white hover:bg-slate-700/50'
                  }`}
                >
                  <Sliders className="w-4 h-4" />
                  <span>{t('admOpsAExt.nw_autoTabSchedule')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAutomationActiveTab('logs')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer ${
                    automationActiveTab === 'logs'
                      ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md'
                      : 'text-slate-400 hover:text-white hover:bg-slate-700/50'
                  }`}
                >
                  <History className="w-4 h-4" />
                  <span>{t('admOpsAExt.nw_autoTabLogs', { count: crawlLogs.length })}</span>
                </button>
              </div>

              {/* Tab 1: Nguồn Tin Cố Định */}
              {automationActiveTab === 'sources' && (
                <div className="space-y-4">
                  {/* Action Bar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-slate-800/50 border border-slate-700/60">
                    <div className="text-xs text-slate-300">
                      {t('admOpsAExt.nw_autoSourcesBanner')}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={handleResetToDefaultSources}
                        className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-700/80 hover:bg-slate-700 text-slate-200 hover:text-white font-bold text-xs transition-all active:scale-95 cursor-pointer border border-slate-600/60 shadow-sm"
                        title={t('admOpsAExt.nw_autoResetSourcesTitle')}
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-indigo-400" />
                        <span>{t('admOpsAExt.nw_autoResetSourcesBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsAddingSource(!isAddingSource)}
                        className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition-all active:scale-95 cursor-pointer shrink-0 shadow-sm"
                      >
                        <Plus className="w-4 h-4" />
                        <span>{isAddingSource ? t('admOpsAExt.nw_autoCloseFormBtn') : t('admOpsAExt.nw_autoAddSourceBtn')}</span>
                      </button>
                    </div>
                  </div>

                  {/* Form thêm nguồn mới */}
                  {isAddingSource && (
                    <div className="p-5 rounded-2xl bg-slate-800 border border-indigo-500/40 space-y-4 animate-fade-in shadow-xl">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-black text-indigo-300 flex items-center gap-2">
                          <Plus className="w-4 h-4" />
                          <span>{t('admOpsAExt.nw_autoNewSourceTitle')}</span>
                        </h4>
                        <button
                          type="button"
                          onClick={() => setIsAddingSource(false)}
                          className="text-slate-400 hover:text-white p-1 rounded-lg"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-300">{t('admOpsAExt.nw_autoSrcNameLabel')}</label>
                          <input
                            type="text"
                            placeholder={t('admOpsAExt.nw_autoSrcNamePlaceholder')}
                            value={newSourceForm.name || ''}
                            onChange={(e) => setNewSourceForm({ ...newSourceForm, name: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-300">{t('admOpsAExt.nw_autoSrcTypeLabel')}</label>
                          <select
                            value={newSourceForm.type || 'website'}
                            onChange={(e) => setNewSourceForm({ ...newSourceForm, type: e.target.value as any })}
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-indigo-500"
                          >
                            <option value="website">{t('admOpsAExt.nw_autoSrcTypeWebsite')}</option>
                            <option value="social">{t('admOpsAExt.nw_autoSrcTypeSocial')}</option>
                            <option value="giftcode_hub">{t('admOpsAExt.nw_autoSrcTypeGiftcodeHub')}</option>
                          </select>
                        </div>

                        <div className="sm:col-span-2 space-y-1">
                          <label className="text-[11px] font-bold text-slate-300">{t('admOpsAExt.nw_autoSrcUrlLabel')}</label>
                          <input
                            type="url"
                            placeholder={t('admOpsAExt.nw_autoSrcUrlPlaceholder')}
                            value={newSourceForm.url || ''}
                            onChange={(e) => setNewSourceForm({ ...newSourceForm, url: e.target.value })}
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-300">{t('admOpsAExt.nw_autoSrcFreqLabel')}</label>
                          <select
                            value={newSourceForm.crawlFrequencyMinutes || 60}
                            onChange={(e) => setNewSourceForm({ ...newSourceForm, crawlFrequencyMinutes: Number(e.target.value) })}
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-indigo-500"
                          >
                            <option value={30}>{t('admOpsAExt.nw_freq30m')}</option>
                            <option value={60}>{t('admOpsAExt.nw_freq1hRec')}</option>
                            <option value={120}>{t('admOpsAExt.nw_freq2h')}</option>
                            <option value={360}>{t('admOpsAExt.nw_freq6h')}</option>
                            <option value={720}>{t('admOpsAExt.nw_freq12h')}</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-bold text-slate-300">{t('admOpsAExt.nw_autoSrcKeywordsLabel')}</label>
                          <input
                            type="text"
                            placeholder={t('admOpsAExt.nw_autoSrcKeywordsPlaceholder')}
                            value={newSourceKeywordsInput}
                            onChange={(e) => setNewSourceKeywordsInput(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
                          />
                        </div>
                      </div>

                      {/* Tùy chọn khớp game */}
                      <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-700/80">
                        <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300">
                          <input
                            type="checkbox"
                            checked={newSourceForm.autoDetectGame !== false}
                            onChange={(e) => setNewSourceForm({ ...newSourceForm, autoDetectGame: e.target.checked })}
                            className="w-4 h-4 rounded border-slate-700 text-indigo-600 focus:ring-0 cursor-pointer"
                          />
                          <span>{t('admOpsAExt.nw_autoSrcAutoDetectOpt')}</span>
                        </label>

                        <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300">
                          <input
                            type="checkbox"
                            checked={newSourceForm.useGameLogoAsCover !== false}
                            onChange={(e) => setNewSourceForm({ ...newSourceForm, useGameLogoAsCover: e.target.checked })}
                            className="w-4 h-4 rounded border-slate-700 text-indigo-600 focus:ring-0 cursor-pointer"
                          />
                          <span>{t('admOpsAExt.nw_autoSrcUseLogoOpt')}</span>
                        </label>
                      </div>

                      <div className="flex items-center justify-end gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setIsAddingSource(false)}
                          className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-700/50"
                        >
                          {t('admOpsAExt.common_cancel')}
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveNewSource}
                          className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shadow-md active:scale-95 cursor-pointer"
                        >
                          <Check className="w-4 h-4" />
                          <span>{t('admOpsAExt.nw_autoSrcSaveActivateBtn')}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Danh sách các nguồn */}
                  <div className="space-y-3">
                    {autoSources.length === 0 ? (
                      <div className="p-8 text-center bg-slate-800/30 rounded-2xl border border-slate-800 text-slate-400 text-xs">
                        {t('admOpsAExt.nw_autoSourcesEmpty')}
                      </div>
                    ) : (
                      autoSources.map((src) => {
                        const isActive = src.status === 'ACTIVE';
                        return (
                          <div
                            key={src.id}
                            className={`p-4 rounded-2xl border transition-all ${
                              isActive
                                ? 'bg-slate-800/70 border-slate-700 hover:border-slate-600'
                                : 'bg-slate-900/60 border-slate-800 opacity-60'
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="space-y-1.5 min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-black text-sm text-white">{src.name}</span>
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                      src.type === 'social'
                                        ? 'bg-sky-500/15 text-sky-400'
                                        : src.type === 'giftcode_hub'
                                        ? 'bg-amber-500/15 text-amber-400'
                                        : 'bg-indigo-500/15 text-indigo-400'
                                    }`}
                                  >
                                    {src.type === 'social'
                                      ? t('admOpsAExt.nw_autoSrcBadgeSocial')
                                      : src.type === 'giftcode_hub'
                                      ? t('admOpsAExt.nw_autoSrcBadgeGiftcode')
                                      : t('admOpsAExt.nw_autoSrcBadgeWebsite')}
                                  </span>

                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                      isActive
                                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                                        : 'bg-slate-700/40 text-slate-400'
                                    }`}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-400 animate-ping' : 'bg-slate-500'}`} />
                                    {isActive ? t('admOpsAExt.nw_autoSrcStatusRunning') : t('admOpsAExt.nw_autoSrcStatusPaused')}
                                  </span>
                                </div>

                                <a
                                  href={src.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-xs text-slate-400 hover:text-emerald-400 flex items-center gap-1 font-mono truncate"
                                >
                                  <span className="truncate">{src.url}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>

                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                                  <span>{t('admOpsAExt.nw_autoSrcMetaCycle')}: <strong className="text-slate-200">{t('admOpsAExt.nw_minutesUnit', { count: src.crawlFrequencyMinutes })}</strong></span>
                                  <span>•</span>
                                  <span>{t('admOpsAExt.nw_autoSrcMetaCreated')}: <strong className="text-emerald-400">{t('admOpsAExt.nw_articlesCountUnit', { count: src.articlesFoundCount || 0 })}</strong></span>
                                  <span>•</span>
                                  <span>{t('admOpsAExt.nw_autoSrcMetaLastCrawl')}: <strong className="text-slate-300">{src.lastCrawledAt ? new Date(src.lastCrawledAt).toLocaleString(localeTag) : t('admOpsAExt.nw_autoSrcNeverCrawled')}</strong></span>
                                </div>

                                {src.filterKeywords && src.filterKeywords.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1 pt-1">
                                    <span className="text-[10px] text-slate-400">{t('admOpsAExt.nw_autoSrcFilterKeywordsPrefix')}</span>
                                    {src.filterKeywords.map((kw, idx) => (
                                      <span key={idx} className="px-1.5 py-0.2 rounded bg-slate-700/60 text-[10px] text-slate-300 font-mono">
                                        {kw}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {/* Thao tác */}
                              <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleToggleSourceStatus(src.id)}
                                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                                    isActive
                                      ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300'
                                      : 'bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300'
                                  }`}
                                >
                                  {isActive ? t('admOpsAExt.nw_autoSrcPauseBtn') : t('admOpsAExt.nw_autoSrcActivateBtn')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSource(src.id, src.name)}
                                  className="p-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 transition-all cursor-pointer"
                                  title={t('admOpsAExt.nw_autoSrcDeleteTitle')}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Tab 2: Lập Lịch & Quy Tắc Đăng */}
              {automationActiveTab === 'schedule' && (
                <div className="space-y-4">
                  {/* Banner hướng dẫn GitHub Actions 24/7 */}
                  <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-950/60 to-teal-950/40 border border-emerald-500/30 space-y-2">
                    <div className="flex items-center gap-2 text-emerald-300 font-black text-sm">
                      <Zap className="w-4 h-4 text-emerald-400" />
                      <span>{t('admOpsAExt.nw_autoGhaBannerTitle')}</span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {t('admOpsAExt.nw_autoGhaDescBefore')}{' '}
                      <code className="text-emerald-300 font-mono px-1 bg-black/40 rounded">.github/workflows/auto-news-publisher.yml</code>.{' '}
                      {t('admOpsAExt.nw_autoGhaDescAfter')}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-emerald-400 font-mono">
                      <span>{t('admOpsAExt.nw_autoGhaCronMeta')}</span>
                      <span>{t('admOpsAExt.nw_autoGhaEndpointMeta')}</span>
                    </div>
                  </div>

                  {/* Form Cấu hình Lập Lịch */}
                  <div className="p-5 rounded-2xl bg-slate-800/70 border border-slate-700/80 space-y-4">
                    <h4 className="text-sm font-black text-white flex items-center gap-2">
                      <Sliders className="w-4 h-4 text-emerald-400" />
                      <span>{t('admOpsAExt.nw_autoRulesTitle')}</span>
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Bật/Tắt toàn hệ thống */}
                      <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between">
                        <div>
                          <div className="text-xs font-bold text-white">{t('admOpsAExt.nw_autoToggleLabel')}</div>
                          <div className="text-[11px] text-slate-400">{t('admOpsAExt.nw_autoToggleDesc')}</div>
                        </div>
                        <input
                          type="checkbox"
                          checked={scheduleConfig.enabled}
                          onChange={(e) => handleSaveScheduleConfig({ enabled: e.target.checked })}
                          className="w-5 h-5 rounded border-slate-700 text-emerald-600 focus:ring-0 cursor-pointer"
                        />
                      </div>

                      {/* Trạng thái xuất bản mặc định */}
                      <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                        <label className="text-xs font-bold text-white">{t('admOpsAExt.nw_autoDefaultStatusLabel')}</label>
                        <select
                          value={scheduleConfig.defaultPublishStatus || 'PUBLISHED'}
                          onChange={(e) => handleSaveScheduleConfig({ defaultPublishStatus: e.target.value as any })}
                          className="w-full px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                        >
                          <option value="PUBLISHED">{t('admOpsAExt.nw_autoStatusPublishedOpt')}</option>
                          <option value="DRAFT">{t('admOpsAExt.nw_autoStatusDraftOpt')}</option>
                        </select>
                      </div>

                      {/* Giới hạn bài mỗi lần quét */}
                      <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                        <label className="text-xs font-bold text-white">{t('admOpsAExt.nw_autoMaxPerRunLabel')}</label>
                        <select
                          value={scheduleConfig.maxArticlesPerRun || 2}
                          onChange={(e) => handleSaveScheduleConfig({ maxArticlesPerRun: Number(e.target.value) })}
                          className="w-full px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                        >
                          <option value={1}>{t('admOpsAExt.nw_autoMax1')}</option>
                          <option value={2}>{t('admOpsAExt.nw_autoMax2Rec')}</option>
                          <option value={3}>{t('admOpsAExt.nw_autoMax3')}</option>
                          <option value={5}>{t('admOpsAExt.nw_autoMax5')}</option>
                        </select>
                      </div>

                      {/* Khoảng cách quét */}
                      <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                        <label className="text-xs font-bold text-white">{t('admOpsAExt.nw_autoIntervalLabel')}</label>
                        <select
                          value={scheduleConfig.intervalMinutes || 120}
                          onChange={(e) => handleSaveScheduleConfig({ intervalMinutes: Number(e.target.value) })}
                          className="w-full px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-white focus:outline-none focus:border-emerald-500"
                        >
                          <option value={30}>{t('admOpsAExt.nw_freq30m')}</option>
                          <option value={60}>{t('admOpsAExt.nw_freq1h')}</option>
                          <option value={120}>{t('admOpsAExt.nw_freq2hGha')}</option>
                          <option value={360}>{t('admOpsAExt.nw_freq6h')}</option>
                        </select>
                      </div>
                    </div>

                    {/* Tùy chọn nâng cao */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-700">
                      <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300">
                        <input
                          type="checkbox"
                          checked={scheduleConfig.autoAttachCodes}
                          onChange={(e) => handleSaveScheduleConfig({ autoAttachCodes: e.target.checked })}
                          className="w-4 h-4 rounded border-slate-700 text-emerald-600 focus:ring-0 cursor-pointer"
                        />
                        <span>{t('admOpsAExt.nw_autoAttachCodesOpt')}</span>
                      </label>

                      <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300">
                        <input
                          type="checkbox"
                          checked={scheduleConfig.useGameLogoAsCover}
                          onChange={(e) => handleSaveScheduleConfig({ useGameLogoAsCover: e.target.checked })}
                          className="w-4 h-4 rounded border-slate-700 text-emerald-600 focus:ring-0 cursor-pointer"
                        />
                        <span>{t('admOpsAExt.nw_autoUseLogoCoverOpt')}</span>
                      </label>
                    </div>
                  </div>

                  {/* Cấu hình Thông Báo Telegram */}
                  <div className="p-5 rounded-2xl bg-slate-800/70 border border-slate-700/80 space-y-3.5">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-black text-white flex items-center gap-2">
                        <Send className="w-4 h-4 text-sky-400" />
                        <span>{t('admOpsAExt.nw_autoTgTitle')}</span>
                      </h4>
                      <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-300">
                        <input
                          type="checkbox"
                          checked={scheduleConfig.notifyTelegram}
                          onChange={(e) => handleSaveScheduleConfig({ notifyTelegram: e.target.checked })}
                          className="w-4 h-4 rounded border-slate-700 text-sky-500 focus:ring-0 cursor-pointer"
                        />
                        <span className="font-bold">{t('admOpsAExt.nw_autoTgEnableLabel')}</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-300">{t('admOpsAExt.nw_autoTgTokenLabel')}</label>
                        <input
                          type="password"
                          placeholder="CHANGE_ME_TELEGRAM_BOT_TOKEN"
                          value={scheduleConfig.telegramBotToken || ''}
                          onChange={(e) => handleSaveScheduleConfig({ telegramBotToken: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 font-mono"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-300">{t('admOpsAExt.nw_autoTgChatIdLabel')}</label>
                        <input
                          type="text"
                          placeholder={t('admOpsAExt.nw_autoTgChatIdPlaceholder')}
                          value={scheduleConfig.telegramChatId || ''}
                          onChange={(e) => handleSaveScheduleConfig({ telegramChatId: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 font-mono"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 3: Nhật Ký Hoạt Động */}
              {automationActiveTab === 'logs' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-400 pb-1">
                    <span>{t('admOpsAExt.nw_autoLogsHeading')}</span>
                    <span className="font-mono">{t('admOpsAExt.nw_autoLogsCount', { count: crawlLogs.length })}</span>
                  </div>

                  {crawlLogs.length === 0 ? (
                    <div className="p-8 text-center bg-slate-800/30 rounded-2xl border border-slate-800 text-slate-400 text-xs">
                      {t('admOpsAExt.nw_autoLogsEmpty')}
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[50vh] overflow-y-auto custom-scrollbar pr-1">
                      {crawlLogs.map((log) => {
                        const isSuccess = log.status === 'SUCCESS';
                        const isSkipped = log.status === 'SKIPPED_EXISTING';
                        return (
                          <div
                            key={log.id}
                            className="p-3 rounded-xl bg-slate-800/60 border border-slate-700/60 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold ${
                                    isSuccess
                                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                      : isSkipped
                                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                      : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                  }`}
                                >
                                  {isSuccess && <CheckCircle2 className="w-3 h-3 text-emerald-400" />}
                                  {isSkipped && <Info className="w-3 h-3 text-amber-400" />}
                                  {!isSuccess && !isSkipped && <AlertCircle className="w-3 h-3 text-rose-400" />}
                                  <span>{isSuccess ? t('admOpsAExt.nw_autoLogStatusPosted') : isSkipped ? t('admOpsAExt.nw_autoLogStatusExists') : t('admOpsAExt.nw_autoLogStatusError')}</span>
                                </span>
                                <span className="font-bold text-white">{log.sourceName}</span>
                                {log.gameName && (
                                  <span className="px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-300 text-[10px] font-semibold">
                                    🎮 {log.gameName}
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] font-mono text-slate-400">
                                {new Date(log.timestamp).toLocaleTimeString(localeTag)} {new Date(log.timestamp).toLocaleDateString(localeTag)}
                              </span>
                            </div>

                            {log.articleTitle && (
                              <div className="font-semibold text-slate-200">
                                📰 {log.articleTitle}
                              </div>
                            )}

                            <div className="text-slate-400 text-[11px]">{log.message}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Footer */}
              <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>{t('admOpsAExt.nw_autoFooterReady')}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAutomationModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-bold text-xs transition-all cursor-pointer"
                >
                  {t('admOpsAExt.common_close')}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 5. Spam Cleanup Confirmation Modal */}
      {isSpamConfirmModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
            <div className="bg-slate-900 border border-slate-700/80 rounded-3xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl animate-scale-up">
              {/* Header */}
              <div className="p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/50">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400">
                    <Trash2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-black text-white flex items-center gap-2">
                      <span>{t('admOpsAExt.nw_spamModalTitle')}</span>
                      <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white font-mono text-xs">
                        {t('admOpsAExt.nw_articlesCountUnit', { count: detectedSpamArticles.length })}
                      </span>
                    </h2>
                    <p className="text-xs text-slate-400">
                      {t('admOpsAExt.nw_spamModalSubtitle')}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSpamConfirmModalOpen(false)}
                  className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-5 overflow-y-auto space-y-4 flex-1">
                <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
                  <div>
                    <div className="font-bold text-rose-200">{t('admOpsAExt.nw_spamTombstoneNoteTitle')}</div>
                    <div className="mt-1 text-slate-300">
                      {t('admOpsAExt.nw_spamTombstoneNoteDesc')}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-300 flex items-center justify-between">
                    <span>{t('admOpsAExt.nw_spamListHeading', { count: detectedSpamArticles.length })}</span>
                  </div>

                  <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1">
                    {detectedSpamArticles.map(({ article, reason }) => (
                      <div
                        key={article.id}
                        className="p-3 rounded-2xl bg-slate-800/60 border border-slate-700/60 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="font-bold text-white truncate" title={article.title}>
                            {article.title}
                          </div>
                          <div className="flex items-center gap-2 flex-wrap text-[11px]">
                            <span className="text-rose-400 font-semibold">
                              {t('admOpsAExt.nw_spamReasonPrefix', { reason })}
                            </span>
                            <span className="text-slate-500 font-mono">
                              /news/{article.slug}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            void handleDeleteArticle(article.id, article.title);
                          }}
                          className="px-2.5 py-1 rounded-xl bg-slate-700 hover:bg-rose-600 text-slate-300 hover:text-white text-[11px] font-bold transition-all shrink-0 cursor-pointer"
                        >
                          {t('admOpsAExt.nw_spamDeleteOneBtn')}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="p-4 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={isCleaningSpam}
                  onClick={() => setIsSpamConfirmModalOpen(false)}
                  className="px-4 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white font-bold text-xs transition-all cursor-pointer"
                >
                  {t('admOpsAExt.common_cancel')}
                </button>
                <button
                  type="button"
                  disabled={isCleaningSpam || detectedSpamArticles.length === 0}
                  onClick={handleConfirmCleanupSpam}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-500 hover:to-red-500 text-white font-black text-xs shadow-lg hover:shadow-rose-600/30 transition-all active:scale-95 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>
                    {isCleaningSpam
                      ? t('admOpsAExt.nw_spamCleaningBtn')
                      : t('admOpsAExt.nw_spamConfirmBtn', { count: detectedSpamArticles.length })}
                  </span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

