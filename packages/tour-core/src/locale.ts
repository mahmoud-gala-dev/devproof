/**
 * Picking text out of a locale map. It lives apart from canonical.ts because the
 * player needs it in a browser and canonical.ts hashes with node:crypto.
 */
export function pickLocale(text: Record<string, string>, locale: string, defaultLocale: string): string {
  const direct = text[locale];
  if (typeof direct === 'string' && direct.trim().length > 0) return direct;
  const fallback = text[defaultLocale];
  if (typeof fallback === 'string' && fallback.trim().length > 0) return fallback;
  const first = Object.values(text).find((value) => typeof value === 'string' && value.trim().length > 0);
  return first ?? '';
}
