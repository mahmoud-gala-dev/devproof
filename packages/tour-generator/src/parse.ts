import { TOUR_KIND_PROFILES } from './kinds.js';
import type { ReducedScan } from './reduce.js';

export class GenerationError extends Error {
  constructor(
    readonly code: 'INVALID_JSON' | 'NO_STEPS',
    message: string,
  ) {
    super(message);
    this.name = 'GenerationError';
  }
}

export interface DraftStep {
  position: number;
  route: string;
  selector: string;
  kind: 'EXPLAIN' | 'ACTION';
  title: Record<string, string>;
  description: Record<string, string>;
}

export interface DropRecord {
  position: number;
  selector: string;
  reason: 'DROPPED_SELECTOR' | 'DROPPED_ROUTE' | 'MISSING_TITLE' | 'OVER_BUDGET';
}

export interface ParsedDraft {
  steps: DraftStep[];
  dropped: DropRecord[];
  /** Steps the model answered without Arabic copy; the UI says so rather than translating. */
  missingArabic: number[];
}

export interface ParseOptions {
  /** The tour's default locale: a step without a title in it cannot be saved. */
  defaultLocale: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The text between the first { and the last }, because models add prose around JSON. */
function jsonSlice(text: string): string {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new GenerationError('INVALID_JSON', 'The model did not answer with a JSON object.');
  return text.slice(start, end + 1);
}

/**
 * Parse, then keep only what the evidence supports. A step whose selector is not
 * in the scan is dropped with a reason: a weak model then produces fewer steps,
 * never a tour pointing at something that does not exist.
 */
export function parseDraft(
  text: string,
  scan: ReducedScan,
  kind: keyof typeof TOUR_KIND_PROFILES,
  options: ParseOptions,
): ParsedDraft {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonSlice(text));
  } catch (error) {
    throw new GenerationError(
      'INVALID_JSON',
      `The model's answer was not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const stepsRaw = isRecord(raw) && Array.isArray(raw.steps) ? raw.steps : null;
  if (!stepsRaw) throw new GenerationError('NO_STEPS', 'The model answered without a steps array.');

  const selectors = new Set<string>();
  const routes = new Set<string>();
  for (const page of scan.pages) {
    routes.add(page.path);
    for (const element of page.elements) selectors.add(element.selector);
  }

  const budget = TOUR_KIND_PROFILES[kind].maxSteps;
  const steps: DraftStep[] = [];
  const dropped: DropRecord[] = [];
  const missingArabic: number[] = [];

  stepsRaw.forEach((entry, index) => {
    const position = index + 1;
    if (!isRecord(entry)) {
      dropped.push({ position, selector: '', reason: 'MISSING_TITLE' });
      return;
    }
    const selector = typeof entry.selector === 'string' ? entry.selector : '';
    const route = typeof entry.route === 'string' ? entry.route : '';
    const title = isRecord(entry.title) ? (entry.title as Record<string, string>) : {};
    const description = isRecord(entry.description) ? (entry.description as Record<string, string>) : {};

    if (!selector || !selectors.has(selector)) {
      dropped.push({ position, selector, reason: 'DROPPED_SELECTOR' });
      return;
    }
    if (!route || !routes.has(route)) {
      dropped.push({ position, selector, reason: 'DROPPED_ROUTE' });
      return;
    }
    if (!title[options.defaultLocale] || title[options.defaultLocale]!.trim().length === 0) {
      dropped.push({ position, selector, reason: 'MISSING_TITLE' });
      return;
    }
    if (steps.length >= budget) {
      dropped.push({ position, selector, reason: 'OVER_BUDGET' });
      return;
    }
    if (!title.ar || title.ar.trim().length === 0) missingArabic.push(position);

    steps.push({
      position: steps.length + 1,
      route,
      selector,
      kind: entry.kind === 'ACTION' ? 'ACTION' : 'EXPLAIN',
      title,
      description,
    });
  });

  return { steps, dropped, missingArabic };
}
