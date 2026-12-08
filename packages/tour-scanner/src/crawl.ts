import { ScanRefusedError, assertScannableUrl, isCrawlableLink } from './guard.js';
import { redactText } from './redact.js';
import { scoreSelector } from './selectors.js';
import type { InteractionProbe, RawPageFacts, ScanResult, ScannedPage } from './types.js';

/**
 * What the crawl needs from a browser. Keeping it this small is what lets the
 * crawl be tested without Chrome; the Playwright implementation is one adapter.
 */
export interface ScannerPage {
  visit(url: string): Promise<void>;
  collect(): Promise<RawPageFacts>;
  screenshot(path: string): Promise<void>;
  /** Request methods seen since the page opened, for the never-non-GET check. */
  requestLog?(): { total: number; nonGet: string[] };
  /**
   * Click one control and report what it did. Optional: a page that cannot probe
   * simply produces no interaction facts, which the result then says.
   */
  probe?(candidate: { selector: string; name: string }): Promise<{ outcome: InteractionProbe['outcome']; detail: string }>;
  /** Recording hooks, present only when the browser can record. */
  startRecording?(): Promise<void>;
  stopRecording?(): Promise<unknown[]>;
}

export interface ScanOptions {
  baseUrl: string;
  page: ScannerPage;
  screenshotDir?: string | null;
  maxPages?: number;
  maxDepth?: number;
  allowLocal?: boolean;
  /** Click the safe controls on each page and record what happened. */
  probeInteractions?: boolean;
  /** How many controls per page may be clicked. Small on purpose. */
  maxProbes?: number;
  viewport?: { width: number; height: number };
  /** Record the crawl with rrweb, for a recorded demonstration. */
  recordReplay?: boolean;
  now?: () => Date;
}

const DEFAULTS = { maxPages: 25, maxDepth: 2 };

function pathOf(url: URL): string {
  return url.pathname === '' ? '/' : url.pathname;
}

function normalize(url: URL): string {
  const copy = new URL(url.toString());
  copy.hash = '';
  if (copy.pathname !== '/') copy.pathname = copy.pathname.replace(/\/+$/, '');
  return copy.toString();
}

/**
 * Crawl from the base URL, same origin only, and turn what it finds into
 * evidence: pages, elements, stable selectors and screenshots. The result says
 * whether it was truncated, so a cap is never mistaken for a complete scan.
 */
export async function scanSite(options: ScanOptions): Promise<ScanResult> {
  const startedAt = (options.now ?? (() => new Date()))().toISOString();
  const maxPages = options.maxPages ?? DEFAULTS.maxPages;
  const maxDepth = options.maxDepth ?? DEFAULTS.maxDepth;

  let base: URL;
  try {
    base = assertScannableUrl(options.baseUrl, { allowLocal: options.allowLocal });
  } catch (error) {
    if (!(error instanceof ScanRefusedError)) throw error;
    return {
      status: 'BLOCKED',
      reason: error.message,
      baseUrl: options.baseUrl,
      startedAt,
      finishedAt: startedAt,
      pages: [],
      pageCount: 0,
      elementCount: 0,
      truncated: false,
      skipped: [],
      requests: { total: 0, nonGet: [] },
      viewport: { width: 0, height: 0 },
      ...(options.recordReplay ? { recording: null } : {}),
    };
  }

  const queue: Array<{ url: URL; depth: number }> = [{ url: base, depth: 0 }];
  const seen = new Set<string>([normalize(base)]);
  const pages: ScannedPage[] = [];
  const skipped: ScanResult['skipped'] = [];
  const recorded: unknown[] = [];
  let recordingStartedAt: string | null = null;
  let truncated = false;

  while (queue.length > 0) {
    if (pages.length >= maxPages) {
      truncated = true;
      break;
    }
    const next = queue.shift()!;
    await options.page.visit(next.url.toString());

    const isRecording = Boolean(options.recordReplay && options.page.startRecording);
    if (isRecording) {
      recordingStartedAt = recordingStartedAt ?? (options.now ?? (() => new Date()))().toISOString();
      try {
        await options.page.startRecording!();
      } catch {
        // A page that refuses the recorder is still crawled; the result says how much was recorded.
      }
    }

    const facts = await options.page.collect();
    const pageUrl = new URL(facts.url || next.url.toString());

    let screenshotPath: string | null = null;
    let screenshotError: string | null = null;
    if (options.screenshotDir) {
      const name = `${pathOf(pageUrl).replace(/[^\w-]+/g, '_') || 'root'}.png`;
      screenshotPath = `${options.screenshotDir}/${name}`;
      try {
        await options.page.screenshot(screenshotPath);
      } catch (error) {
        screenshotPath = null;
        screenshotError = error instanceof Error ? error.message : String(error);
      }
    }

    let interactions: InteractionProbe[] = [];
    if (options.probeInteractions && options.page.probe) {
      const limit = options.maxProbes ?? 5;
      const candidates = facts.elements
        .map((element) => ({ element, scored: scoreSelector(element) }))
        .filter((entry) => entry.element.destructive !== true && ['button', 'a', 'input', 'summary'].includes(entry.element.tag))
        .slice(0, limit);
      for (const candidate of candidates) {
        try {
          const probed = await options.page.probe({ selector: candidate.scored.selector.selector, name: candidate.element.name });
          interactions.push({
            name: redactText(candidate.element.name),
            selector: candidate.scored.selector.selector,
            outcome: probed.outcome,
            detail: redactText(probed.detail),
          });
        } catch (error) {
          interactions.push({
            name: redactText(candidate.element.name),
            selector: candidate.scored.selector.selector,
            outcome: 'no-change',
            detail: redactText(`the click could not be observed: ${error instanceof Error ? error.message : String(error)}`),
          });
        }
      }
    }

    // Collected before the next navigation, because a recording lives in the page
    // that made it.
    if (isRecording && options.page.stopRecording) {
      try {
        recorded.push(...(await options.page.stopRecording()));
      } catch {
        // The page lost its recorder; what was already collected still counts.
      }
    }

    pages.push({
      url: pageUrl.toString(),
      path: pathOf(pageUrl),
      title: redactText(facts.title),
      headings: facts.headings.map(redactText),
      landmarks: facts.landmarks.map(redactText),
      navItems: facts.navItems.map(redactText),
      forms: facts.forms.map((form) => ({
        name: redactText(form.name),
        fields: form.fields.map((field) => ({ label: redactText(field.label), type: field.type, name: field.name })),
      })),
      dialogs: facts.dialogs.map(redactText),
      tables: facts.tables,
      cardRegions: facts.cardRegions,
      elements: facts.elements.map((element) => {
        const scored = scoreSelector(element);
        return {
          tag: element.tag,
          role: element.role,
          name: redactText(element.name),
          selector: scored.selector,
          fallbacks: scored.fallbacks,
          stability: scored.stability,
          type: element.type,
          fieldName: element.fieldName,
          inDialog: element.inDialog,
          destructive: element.destructive,
        };
      }),
      interactions,
      screenshotPath,
      screenshotError,
    });

    if (next.depth >= maxDepth) continue;
    for (const link of facts.links) {
      const url = new URL(link, pageUrl);
      if (!isCrawlableLink(link, base)) {
        const key = url.toString();
        if (!skipped.some((entry) => entry.url === key)) skipped.push({ url: key, reason: 'outside the origin or not a page link' });
        continue;
      }
      const key = normalize(url);
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push({ url, depth: next.depth + 1 });
    }
  }

  const elementCount = pages.reduce((total, page) => total + page.elements.length, 0);
  const requestLog = options.page.requestLog?.() ?? { total: 0, nonGet: [] };

  return {
    status: 'PASSED',
    reason: null,
    baseUrl: base.toString(),
    startedAt,
    finishedAt: (options.now ?? (() => new Date()))().toISOString(),
    pages,
    pageCount: pages.length,
    elementCount,
    truncated,
    skipped,
    requests: requestLog,
    viewport: options.viewport ?? { width: 1440, height: 900 },
    ...(options.recordReplay
      ? {
          recording: recordingStartedAt
            ? { startedAt: recordingStartedAt, endedAt: (options.now ?? (() => new Date()))().toISOString(), events: recorded }
            : null,
        }
      : {}),
  };
}
