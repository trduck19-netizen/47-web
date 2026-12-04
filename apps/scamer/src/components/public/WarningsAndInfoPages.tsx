import React, { useEffect, useState } from 'react';
import { BookOpen, Bot, ShieldCheck, Terminal, Pin, ExternalLink, Sparkles, Copy } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { apiFetch } from '../../utils/apiClient';
import { getSourceDisplayName } from '../../utils/sourceLabel';

export const WarningsPage: React.FC = () => {
  const { t, language } = useLanguage();
  const { bootstrap } = useBrand();
  const sources = bootstrap?.sources || [];
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch('/api/warnings?limit=30')
      .then((res) => {
        if (res?.ok) setItems(res.items || []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500 text-white">
          <BookOpen className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-2xl font-extrabold">{t('warnings.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{t('warnings.subtitle')}</p>
        </div>
      </div>

      <div className="mt-6 space-y-4">
        {loading ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
            {t('common.loading')}
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
            {t('common.noData')}
          </div>
        ) : (
          items.map((w) => (
            <article
              key={w.id}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-blue-50 px-2.5 py-0.5 font-bold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                    {t(`warnings.cat${w.category}`)}
                  </span>
                  {w.source_key && w.source_key !== 'SCAMER_OFFICIAL' && (
                    <span className="rounded-md bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      {t('warnings.sourceRefLabel')} {getSourceDisplayName(w.source_key, sources, language, t)}
                    </span>
                  )}
                  {w.is_pinned_banner && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-red-100 px-2 py-0.5 font-bold text-red-700 dark:bg-red-950 dark:text-red-300">
                      <Pin className="h-3 w-3" /> {t('warnings.pinned')}
                    </span>
                  )}
                </div>
                <span className="text-slate-400">{w.published_at}</span>
              </div>
              <h2 className="mt-2.5 text-lg font-extrabold">
                {language === 'en' ? w.title_en : w.title_vi}
              </h2>
              <p className="mt-2 text-sm font-medium text-slate-600 dark:text-slate-300">
                {language === 'en' ? w.summary_en : w.summary_vi}
              </p>
              <div className="mt-3 whitespace-pre-wrap border-t border-slate-100 pt-3 text-sm leading-relaxed text-slate-700 dark:border-slate-800 dark:text-slate-400">
                {language === 'en' ? w.content_en : w.content_vi}
              </div>
              {w.source_url && (
                <div className="mt-4 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                  <a
                    href={w.source_url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex items-center gap-1.5 font-bold text-blue-600 hover:underline dark:text-blue-400"
                  >
                    <span>{t('warnings.sourceRefLabel')}</span>
                    <span className="truncate max-w-md">{w.source_url}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  </a>
                </div>
              )}
            </article>
          ))
        )}
      </div>
    </div>
  );
};

export const BotCheckPage: React.FC = () => {
  const { t, language } = useLanguage();
  const { brand } = useBrand();
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://scamer.pages.dev';
  const openApiUrl = `${origin}/api/v1/openapi.json`;
  const aiPromptUrl = `${origin}/api/v1/ai-prompt.txt?lang=${language}`;

  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-600 text-white">
          <Bot className="h-6 w-6" />
        </div>
        <div>
          <h1 className="text-2xl font-extrabold">{t('bot.title')}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{t('bot.subtitle')}</p>
        </div>
      </div>

      <div className="mt-6 grid gap-5 md:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-bold">{t('bot.commandsTitle')}</h2>
          <p className="mt-1 font-mono text-xs font-bold text-sky-600 dark:text-sky-400">
            @{brand.telegramBotUsername || 'scamer_check_bot'}
          </p>
          <ul className="mt-4 space-y-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
            <li className="rounded-xl bg-slate-50 p-3 font-mono dark:bg-slate-800">{t('bot.cmdCheck')}</li>
            <li className="rounded-xl bg-slate-50 p-3 font-mono dark:bg-slate-800">{t('bot.cmdGdv')}</li>
            <li className="rounded-xl bg-slate-50 p-3 font-mono dark:bg-slate-800">{t('bot.cmdHelp')}</li>
          </ul>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-2">
            <Terminal className="h-5 w-5 text-blue-600" />
            <h2 className="text-base font-bold">{t('bot.apiTitle')}</h2>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{t('bot.apiDesc')}</p>
          <pre className="mt-4 overflow-x-auto whitespace-pre-wrap break-words rounded-xl bg-slate-950 p-3.5 text-[11px] leading-relaxed text-emerald-300">
{`curl.exe -H "Authorization: Bearer CHANGE_ME_SCM_API_KEY" \\
  "${origin}/api/v1/lookup?q=0900000001"`}
          </pre>
        </div>
      </div>

      {/* External AI OpenAPI 3.1 Discovery Card */}
      <div className="mt-6 rounded-2xl border border-indigo-200 bg-white p-6 shadow-sm dark:border-indigo-900/60 dark:bg-slate-900">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-indigo-600" />
          <h2 className="text-base font-bold">{t('bot.aiHubTitle')}</h2>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{t('bot.aiHubDesc')}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 text-xs">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800">
            <div className="font-semibold text-slate-500">{t('bot.openApiLabel')}</div>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <a
                href={openApiUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate font-mono font-bold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {openApiUrl}
              </a>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(openApiUrl)}
                aria-label={t('common.copy')}
                className="shrink-0 rounded-lg p-1.5 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800">
            <div className="font-semibold text-slate-500">{t('bot.aiPromptLabel')}</div>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <a
                href={aiPromptUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate font-mono font-bold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {aiPromptUrl}
              </a>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(aiPromptUrl)}
                aria-label={t('common.copy')}
                className="shrink-0 rounded-lg p-1.5 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const PolicyDisclaimerPage: React.FC = () => {
  const { t } = useLanguage();
  return (
    <div className="mx-auto max-w-4xl px-4 py-8">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-800 text-white">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-extrabold">{t('policy.title')}</h1>
      </div>

      <div className="mt-6 space-y-4">
        {[
          { title: t('policy.disclaimerTitle'), body: t('policy.disclaimerBody') },
          { title: t('policy.piiTitle'), body: t('policy.piiBody') },
          { title: t('policy.takedownTitle'), body: t('policy.takedownBody') },
          { title: t('policy.sourceEthicsTitle'), body: t('policy.sourceEthicsBody') },
        ].map((sec, idx) => (
          <section
            key={idx}
            className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-base font-bold">{sec.title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{sec.body}</p>
          </section>
        ))}
      </div>
    </div>
  );
};
