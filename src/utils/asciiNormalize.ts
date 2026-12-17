/**
 * Shared ASCII / Vietnamese diacritic normalizer.
 * Converts accented Latin/Vietnamese strings into plain ASCII for case-insensitive
 * search, shipping province matching, bank lookup, and category slug matching
 * without embedding literal Vietnamese diacritics in application source code.
 */
export function stripVietnameseDiacritics(input: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0110/g, 'D')
    .replace(/\u0111/g, 'd');
}

export function normalizeAsciiLower(input: string): string {
  return stripVietnameseDiacritics(input).toLowerCase().trim();
}
