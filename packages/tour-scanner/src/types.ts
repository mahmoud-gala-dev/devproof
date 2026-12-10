/** One element the scanner found, before redaction and before selector scoring. */
export interface RawElement {
  tag: string;
  role: string | null;
  name: string;
  testId: string | null;
  id: string | null;
  ariaLabel: string | null;
  cssPath: string;
  text: string;
  type: string | null;
  fieldName: string | null;
  inDialog: boolean;
  destructive: boolean;
}

/** Everything one page yields. Text is redacted by the crawl before it is stored. */
export interface RawPageFacts {
  url: string;
  title: string;
  headings: string[];
  landmarks: string[];
  navItems: string[];
  elements: RawElement[];
  /** Raw hrefs the page offered, before any policy is applied. */
  links: string[];
  forms: Array<{ name: string; fields: Array<{ label: string; type: string; name: string | null }> }>;
  dialogs: string[];
  tables: number;
  cardRegions: number;
}

export interface SelectorCandidate {
  selector: string;
  kind: 'test-id' | 'id' | 'aria-label' | 'role-name' | 'css-path';
}

export interface ScannedElement {
  tag: string;
  role: string | null;
  name: string;
  selector: SelectorCandidate;
  fallbacks: SelectorCandidate[];
  stability: 'stable' | 'fair' | 'fragile';
  type: string | null;
  fieldName: string | null;
  inDialog: boolean;
  destructive: boolean;
}

export interface ScannedPage {
  url: string;
  path: string;
  title: string;
  headings: string[];
  landmarks: string[];
  navItems: string[];
  forms: RawPageFacts['forms'];
  dialogs: string[];
  tables: number;
  cardRegions: number;
  elements: ScannedElement[];
  interactions: InteractionProbe[];
  screenshotPath: string | null;
  screenshotError: string | null;
}

/**
 * What one control did when it was clicked. Recorded only when the job asked for
 * probing, and never for a destructive control.
 */
export interface InteractionProbe {
  name: string;
  selector: string;
  outcome: 'dialog' | 'navigated' | 'changed' | 'no-change';
  detail: string;
}

export interface ScanResult {
  status: 'PASSED' | 'BLOCKED';
  reason: string | null;
  baseUrl: string;
  startedAt: string;
  finishedAt: string;
  pages: ScannedPage[];
  pageCount: number;
  elementCount: number;
  /** True when the crawl stopped at maxPages with routes still queued. */
  truncated: boolean;
  skipped: Array<{ url: string; reason: string }>;
  requests: { total: number; nonGet: string[] };
  viewport: { width: number; height: number };
  /** Present only when the scan was asked to record; events from every visited page, in order. */
  recording?: { startedAt: string; endedAt: string; events: unknown[] } | null;
}
