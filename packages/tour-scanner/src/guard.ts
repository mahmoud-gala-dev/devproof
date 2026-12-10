/**
 * The scanner may only point a browser at something the project has authorized.
 * Loopback and private networks are refused unless the project source itself is
 * a localhost address, because a scan of 169.254.169.254 is a credential grab,
 * not a tour.
 */
export class ScanRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScanRefusedError';
  }
}

const PRIVATE_V4 = [
  { prefix: '10.', label: 'a private (RFC 1918) address' },
  { prefix: '192.168.', label: 'a private (RFC 1918) address' },
  { prefix: '169.254.', label: 'a link-local address (cloud metadata lives there)' },
  { prefix: '127.', label: 'a loopback address' },
  { prefix: '0.', label: 'an unspecified address' },
];

function privateV4(host: string): string | null {
  for (const entry of PRIVATE_V4) if (host.startsWith(entry.prefix)) return entry.label;
  const match = /^172\.(\d{1,3})\./.exec(host);
  if (match) {
    const second = Number(match[1]);
    if (second >= 16 && second <= 31) return 'a private (RFC 1918) address';
  }
  return null;
}

export function isPrivateHost(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || host === '0:0:0:0:0:0:0:1') {
    return 'a loopback address';
  }
  if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return 'a private network address';
  return privateV4(host);
}

export interface ScanTargetOptions {
  /** True when the project's own source row points at a local address. */
  allowLocal?: boolean;
}

/** Returns the URL to scan, or throws with a reason the job can report as BLOCKED. */
export function assertScannableUrl(rawUrl: string, options: ScanTargetOptions = {}): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new ScanRefusedError(`"${rawUrl}" is not a valid URL`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ScanRefusedError(`the scanner only visits http and https pages, not ${url.protocol.replace(':', '')}`);
  }
  const privateReason = isPrivateHost(url.hostname);
  if (privateReason && !options.allowLocal) {
    throw new ScanRefusedError(`${url.hostname} is ${privateReason}, so the scan was refused before a browser was opened`);
  }
  if (url.pathname.replace(/\/+$/, '').toLowerCase().endsWith('/logout')) {
    throw new ScanRefusedError('the scanner never visits a logout path');
  }
  return url;
}

/** Same origin, http(s), and not a download, mail or phone link. */
export function isCrawlableLink(href: string, base: URL): boolean {
  if (!href) return false;
  if (/^(mailto:|tel:|javascript:|data:|blob:)/i.test(href)) return false;
  let url: URL;
  try {
    url = new URL(href, base);
  } catch {
    return false;
  }
  if (url.origin !== base.origin) return false;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (/\.(pdf|zip|png|jpe?g|gif|svg|webp|mp4|mov|csv|xlsx?|docx?)$/i.test(url.pathname)) return false;
  if (url.pathname.replace(/\/+$/, '').toLowerCase().endsWith('/logout')) return false;
  return true;
}

/** The click policy: only clearly non-destructive controls may be probed. */
const PROBE_ALLOW = /open|show|expand|next|tab|filter|search|more|details/i;
const PROBE_DENY = /delete|remove|pay|buy|submit|send|publish|logout|sign out|deactivate|cancel|archive|upgrade|checkout/i;

export function isSafeToProbe(name: string, type: string | null): boolean {
  if (type && type !== 'button') return false;
  if (PROBE_DENY.test(name)) return false;
  return PROBE_ALLOW.test(name);
}
