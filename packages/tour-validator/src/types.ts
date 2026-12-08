/**
 * The nine checks a tour has to survive before it may be published. They run in
 * the local agent, in a real browser, against the tour's own routes.
 *
 * Every check is a function over `ValidationPage`, a narrow handle that only
 * exposes what a check needs. That keeps each one testable without Chrome, and
 * keeps the validator unable to touch anything a check did not ask for.
 */

export type CheckStatus = 'PASSED' | 'FAILED' | 'SKIPPED' | 'BLOCKED';

export const TOUR_CHECK_IDS = [
  'targets-exist',
  'selectors-stable',
  'routes-accessible',
  'interactions-work',
  'navigation-order',
  'mobile-layout',
  'tooltips-visible',
  'no-sensitive-data',
  'no-outdated-steps',
] as const;

export type TourCheckId = (typeof TOUR_CHECK_IDS)[number];

/** One check's verdict. `detail` always says what was observed, pass or fail. */
export interface CheckOutcome {
  id: TourCheckId;
  title: string;
  status: CheckStatus;
  detail: string;
  position?: number;
  selector?: string;
}

export interface Viewport {
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ValidationAction {
  type: string;
  selector?: string | null;
}

/**
 * One step as the validator reads it. `stability` and
 * `generatedForProjectVersionId` are provenance the scanner may have recorded;
 * when they are absent the checks that depend on them say so instead of
 * assuming the step is fine.
 */
export interface ValidationStep {
  position: number;
  route: string;
  selector: { primary: string; fallbacks?: string[] };
  spotlight?: Record<string, unknown> | null;
  expectedAction?: ValidationAction | null;
  stability?: 'stable' | 'fair' | 'fragile' | null;
  generatedForProjectVersionId?: string | null;
}

export interface ValidationInput {
  steps: ValidationStep[];
  /** The project version the tour is pinned to, or null when it has none. */
  projectVersionId: string | null;
  /** Addresses that are allowed to appear in the DOM, such as the fixture's own login. */
  allowedEmails?: string[];
  desktop: Viewport;
  mobile: Viewport;
  /** Element the player renders a step's tooltip into. */
  tooltipSelector?: string;
}

export interface PageSnapshot {
  /** Values of password fields found in the DOM. Never the field names alone. */
  passwordValues: string[];
  /** Rendered text of the page, used for token and email scanning. */
  text: string;
}

export interface NavigationResult {
  status: number;
  finalUrl: string;
}

/**
 * What a check may do to the page. Nothing here can write to the application
 * under test except `act`, which is handed one declared step action at a time.
 */
export interface ValidationPage {
  readonly viewport: Viewport;
  /**
   * Whether the tour player is mounted in this run, which is the only way a
   * tooltip exists on the page. A run without it reports the two tooltip checks
   * as BLOCKED rather than inventing a pass.
   */
  readonly supportsTooltips: boolean;
  goto(route: string): Promise<NavigationResult>;
  count(selector: string): Promise<number>;
  box(selector: string): Promise<Box | null>;
  /** Description of whatever covers the element's centre point, or null when nothing does. */
  centerCoveredBy(selector: string): Promise<string | null>;
  act(step: ValidationStep): Promise<{ ok: boolean; detail: string }>;
  /**
   * Render this step's tooltip the way a real run would, so the two tooltip
   * checks measure something that exists. A page that cannot mount the player
   * says so instead of returning an empty box.
   */
  showTooltipFor(step: ValidationStep): Promise<{ ok: boolean; detail?: string }>;
  snapshot(): Promise<PageSnapshot>;
  setViewport(viewport: Viewport): Promise<void>;
}

export interface CheckContext {
  page: ValidationPage;
  input: ValidationInput;
}
