import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { findBrowser } from '@devproof/demo-studio';
import { assertScannableUrl, openValidationPage, ScanRefusedError } from '@devproof/tour-scanner';
import { runChecks, summarize, type ValidationInput, type Viewport } from '@devproof/tour-validator';
import type { ClaimedJob, JobResult } from '@devproof/agent-protocol';
import type { ExecutionContext, JobHandler } from '../executor.js';

/**
 * The player bundle, if this machine has one. Without it the run cannot render a
 * tooltip, and the two tooltip checks report BLOCKED rather than a pass.
 */
function resolvePlayerBundle(): string | null {
  try {
    const requireHere = createRequire(import.meta.url);
    const entry = requireHere.resolve('@devproof/tour-sdk');
    const candidate = path.join(path.dirname(entry), 'tour.global.js');
    return existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

interface TourValidatePayload {
  projectId: string;
  tourVersionId: string;
  contentHash: string;
  baseUrl: string;
  allowLocal: boolean;
  projectVersionId: string | null;
  steps: Array<{
    position: number;
    route: string;
    selector: { primary: string; fallbacks?: string[] };
    kind?: string;
    title?: Record<string, string>;
    description?: Record<string, string>;
    tooltipPosition?: string;
    durationMs?: number;
    spotlight?: Record<string, unknown> | null;
    expectedAction?: { type: string; selector?: string | null } | null;
    stability?: 'stable' | 'fair' | 'fragile' | null;
    generatedForProjectVersionId?: string | null;
  }>;
  allowedEmails: string[];
  tooltipSelector?: string;
  defaultLocale: string;
  viewport: Viewport;
  mobile: Viewport;
}

const blocked = (reason: string, extra: Record<string, unknown> = {}): JobResult => ({
  outcome: 'BLOCKED',
  summary: `tour validation blocked: ${reason}`,
  errorCode: 'TOUR_VALIDATE_BLOCKED',
  errorMessage: reason,
  result: { blocked: reason, ...extra },
});

/**
 * TOUR_VALIDATE: run the nine checks against the tour's own routes.
 *
 * The result is the full check list, never a bare status: the API stores one row
 * per check, and a run that could not execute is BLOCKED with its reason.
 */
export const tourValidateHandler: JobHandler = {
  type: 'TOUR_VALIDATE',
  async run(job: ClaimedJob, _context: ExecutionContext): Promise<JobResult> {
    const payload = job.payload as unknown as TourValidatePayload;

    try {
      assertScannableUrl(payload.baseUrl, { allowLocal: payload.allowLocal });
    } catch (error) {
      if (error instanceof ScanRefusedError) return blocked(error.message);
      throw error;
    }

    const chrome = findBrowser();
    if (!chrome) return blocked('no Chrome or Chromium binary found on this machine (set CHROME_PATH)');

    const playerBundle = resolvePlayerBundle();
    const opened = await openValidationPage(
      chrome,
      payload.baseUrl,
      payload.viewport,
      playerBundle
        ? {
            bundlePath: playerBundle,
            defaultLocale: payload.defaultLocale,
            steps: payload.steps.map((step) => ({
              id: `s${step.position}`,
              position: step.position,
              kind: step.kind ?? 'EXPLAIN',
              route: step.route,
              selector: { primary: step.selector.primary, fallbacks: step.selector.fallbacks ?? [] },
              title: step.title ?? { [payload.defaultLocale]: `Step ${step.position}` },
              description: step.description ?? {},
              tooltipPosition: step.tooltipPosition ?? 'bottom',
              spotlight: step.spotlight ?? {},
              durationMs: step.durationMs ?? 0,
              expectedAction: step.expectedAction ?? null,
            })),
          }
        : undefined,
    );
    const input: ValidationInput = {
      steps: payload.steps,
      projectVersionId: payload.projectVersionId,
      allowedEmails: payload.allowedEmails,
      desktop: payload.viewport,
      mobile: payload.mobile,
      tooltipSelector: payload.tooltipSelector,
    };

    try {
      const startedAt = new Date().toISOString();
      const checks = await runChecks(opened.handle, input);
      const summary = summarize(checks);
      return {
        outcome: 'COMPLETED',
        summary: `tour validation ${summary.status}: ${checks.filter((check) => check.status === 'PASSED').length} passed, ${checks.filter((check) => check.status === 'FAILED').length} failed, ${checks.filter((check) => check.status === 'SKIPPED').length} skipped, ${checks.filter((check) => check.status === 'BLOCKED').length} blocked`,
        result: {
          projectId: payload.projectId,
          tourVersionId: payload.tourVersionId,
          contentHash: payload.contentHash,
          status: summary.status,
          reason: summary.reason,
          checks,
          startedAt,
          finishedAt: new Date().toISOString(),
          stepCount: payload.steps.length,
          baseUrl: payload.baseUrl,
          playerMounted: playerBundle !== null,
        },
      };
    } finally {
      await opened.close();
    }
  },
};
