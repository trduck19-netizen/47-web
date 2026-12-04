/**
 * Helper to resolve bilingual display names for both built-in and dynamically created crawl sources.
 */
export function getSourceDisplayName(
  sourceKey: string | null | undefined,
  sources: Array<{ source_key: string; display_name?: string; display_name_en?: string }> | undefined,
  language: 'vi' | 'en',
  t: (key: string) => string
): string {
  const key = String(sourceKey || '').trim();
  if (!key) return '—';

  if (Array.isArray(sources) && sources.length > 0) {
    const found = sources.find((s) => s.source_key === key);
    if (found) {
      if (language === 'en' && found.display_name_en) return found.display_name_en;
      if (found.display_name) return found.display_name;
    }
  }

  const translated = t(`sources.${key}`);
  if (translated && translated !== `sources.${key}`) {
    return translated;
  }
  return key;
}
