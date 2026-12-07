const RESERVED = new Set(['new', 'api', 'admin', 'settings', 'projects', 'clients']);

/** Latin slug; non-Latin names fall back to a readable prefix plus a short suffix. */
export function slugify(input: string): string {
  const base = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  if (base.length >= 3 && !RESERVED.has(base)) return base;
  const suffix = Math.random().toString(36).slice(2, 6);
  return base.length > 0 ? `${base}-${suffix}` : `project-${suffix}`;
}

export function uniqueKey(desired: string, taken: Set<string>): string {
  if (!taken.has(desired)) return desired;
  for (let i = 2; i < 200; i += 1) {
    const candidate = `${desired.slice(0, 35)}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${desired.slice(0, 30)}-${Math.random().toString(36).slice(2, 7)}`;
}
