import { and, eq } from 'drizzle-orm';
import { artifacts, jobs, projects } from '@devproof/database';
import { tourGeneratePayload } from '@devproof/agent-protocol';
import {
  TOUR_KIND_PROFILES,
  buildPrompt,
  estimateGeneration,
  generateTourDraft,
  reduceScan,
  type ScanEvidence,
} from '@devproof/tour-generator';
import type { AiProviderName } from '@devproof/ai';
import type { TourKind } from '@devproof/shared-types';
import type { AppInstance } from '../types.js';
import type { CloudJob } from './cloud-jobs.js';

export type GenerationBlockCode = 'NOT_CONFIGURED' | 'NO_SCAN' | 'BAD_SCAN' | 'INVALID_JSON' | 'NO_STEPS' | 'NOT_FOUND';

export interface ScanEvidenceResult {
  ok: boolean;
  code?: GenerationBlockCode;
  reason?: string;
  scan?: ScanEvidence;
  scanRunId?: string;
  baseUrl?: string;
  pageCount?: number;
  elementCount?: number;
}

export interface GenerationPreview {
  ready: boolean;
  code: GenerationBlockCode | null;
  reason: string | null;
  scan: {
    scanRunId: string | null;
    baseUrl: string | null;
    status: string | null;
    pageCount: number;
    elementCount: number;
    trimmed: boolean;
    pages: Array<{ path: string; title: string; elements: number }>;
  };
  prompt: { systemCharacters: number; userCharacters: number };
  provider: { name: AiProviderName; model: string; pricingKnown: boolean } | null;
  estimate: {
    inputTokens: number;
    outputTokens: number;
    costUsd: number | null;
    pricingKnown: boolean;
    basis: string;
  };
}

/** The scan the generator is allowed to read: the newest PASSED run that kept its artifact. */
export async function loadScanEvidence(
  app: AppInstance,
  organizationId: string,
  projectId: string,
  scanRunId?: string,
): Promise<ScanEvidenceResult> {
  const runs = await app.services.tours.listScanRuns(organizationId, projectId);
  const candidates = runs.items.filter((run) => run.status === 'PASSED' && run.artifactId);
  const run = scanRunId ? candidates.find((item) => item.id === scanRunId) : candidates[0];
  if (!run) {
    return {
      ok: false,
      code: 'NO_SCAN',
      reason: scanRunId
        ? 'That scan run is not a PASSED scan with a stored result for this project.'
        : 'No PASSED scan with a stored result exists for this project yet. Scan the application first; a draft written without evidence would be invented.',
    };
  }
  const [artifact] = await app.db
    .select({ storageKey: artifacts.storageKey })
    .from(artifacts)
    .where(and(eq(artifacts.id, run.artifactId!), eq(artifacts.organizationId, organizationId)))
    .limit(1);
  if (!artifact) return { ok: false, code: 'NO_SCAN', reason: 'The scan artifact was recorded but its file is gone from storage.' };

  try {
    const bytes = await app.artifacts.get(artifact.storageKey);
    const parsed = JSON.parse(bytes.toString('utf8')) as ScanEvidence;
    if (!parsed || !Array.isArray(parsed.pages)) return { ok: false, code: 'BAD_SCAN', reason: 'The stored scan is not a scan result: it has no pages array.' };
    return { ok: true, scan: parsed, scanRunId: run.id, baseUrl: run.baseUrl, pageCount: run.pageCount, elementCount: run.elementCount };
  } catch (error) {
    return { ok: false, code: 'BAD_SCAN', reason: `The stored scan could not be read: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** The provider the next generation would use, or null when AI is off. */
export async function configuredProvider(app: AppInstance, organizationId: string): Promise<{ name: AiProviderName; model: string; pricingKnown: boolean } | null> {
  const active = await app.services.ai.activeProvider(organizationId);
  if (!active) return null;
  const providers = await app.services.ai.list(organizationId);
  const row = providers.find((provider) => provider.provider === active && provider.enabled && provider.hasKey);
  if (!row) return null;
  return { name: row.provider, model: row.model, pricingKnown: row.pricingKnown };
}

export interface PreviewInput {
  kind?: TourKind;
  locale?: 'en' | 'ar';
  scanRunId?: string;
}

/** Exactly what would be sent and what it would cost, computed without calling the provider. */
export async function previewGeneration(
  app: AppInstance,
  organizationId: string,
  projectId: string,
  input: PreviewInput,
): Promise<GenerationPreview> {
  const [project] = await app.db
    .select({ name: projects.name })
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.organizationId, organizationId)))
    .limit(1);
  const existing = await app.services.tours.list(organizationId, projectId);
  const tour = existing.items[0];
  const kind = input.kind ?? tour?.kind ?? 'CUSTOMER';
  const locale = input.locale ?? (tour?.defaultLocale === 'ar' ? 'ar' : 'en');
  const productName = project?.name ?? tour?.name ?? 'this product';

  const evidence = await loadScanEvidence(app, organizationId, projectId, input.scanRunId);
  const provider = await configuredProvider(app, organizationId);
  const empty = {
    scan: {
      scanRunId: evidence.scanRunId ?? null,
      baseUrl: evidence.baseUrl ?? null,
      status: evidence.ok ? 'PASSED' : null,
      pageCount: evidence.pageCount ?? 0,
      elementCount: evidence.elementCount ?? 0,
      trimmed: false,
      pages: [] as Array<{ path: string; title: string; elements: number }>,
    },
    prompt: { systemCharacters: 0, userCharacters: 0 },
    provider,
    estimate: { inputTokens: 0, outputTokens: 0, costUsd: null, pricingKnown: false, basis: 'nothing to price yet' },
  };
  if (!evidence.ok || !evidence.scan) {
    return { ready: false, code: evidence.code ?? 'NO_SCAN', reason: evidence.reason ?? 'No scan evidence.', ...empty };
  }

  const reduced = reduceScan(evidence.scan);
  const prompt = buildPrompt({ kind, locale, productName, scan: reduced });
  const estimate = provider ? estimateGeneration(prompt, provider.name, provider.model, TOUR_KIND_PROFILES[kind].maxSteps) : null;

  return {
    ready: Boolean(provider),
    code: provider ? null : 'NOT_CONFIGURED',
    reason: provider ? null : 'AI is switched off or has no key. A draft cannot be generated until one is saved; nothing will be charged.',
    scan: {
      scanRunId: evidence.scanRunId ?? null,
      baseUrl: reduced.baseUrl,
      status: 'PASSED',
      pageCount: reduced.pageCount,
      elementCount: reduced.pages.reduce((total, page) => total + page.elements.length, 0),
      trimmed: reduced.trimmed,
      pages: reduced.pages.map((page) => ({ path: page.path, title: page.title, elements: page.elements.length })),
    },
    prompt: { systemCharacters: prompt.system.length, userCharacters: prompt.user.length },
    provider,
    estimate: estimate
      ? {
          inputTokens: estimate.estimatedInputTokens,
          outputTokens: estimate.estimatedOutputTokens,
          costUsd: estimate.costUsd,
          pricingKnown: estimate.pricingKnown,
          basis: estimate.basis,
        }
      : empty.estimate,
  };
}

export interface TourGenerationOutcome {
  status: 'COMPLETED' | 'BLOCKED';
  summary: string;
  result: Record<string, unknown>;
}

/**
 * The TOUR_GENERATE job. It reads the recorded scan, asks the model for a draft,
 * keeps only the steps whose selectors exist in that scan, and writes the result
 * as a new DRAFT version. It never edits a version that already left DRAFT.
 */
export async function runTourGeneration(app: AppInstance, job: CloudJob): Promise<TourGenerationOutcome> {
  const payload = tourGeneratePayload.parse({ ...job.payload, projectId: undefined });
  const [jobRow] = await app.db.select({ createdBy: jobs.createdBy }).from(jobs).where(eq(jobs.id, job.id)).limit(1);
  const actorUserId = jobRow?.createdBy ?? null;
  if (!actorUserId) {
    return { status: 'BLOCKED', summary: 'The job has no user recorded, so a version cannot be attributed.', result: { code: 'NOT_FOUND' } };
  }

  const detail = await app.services.tours.get(job.organizationId, payload.tourId);
  if (detail.tour.projectId !== job.projectId) {
    return { status: 'BLOCKED', summary: 'That tour belongs to another project.', result: { code: 'NOT_FOUND' } };
  }
  const [project] = await app.db
    .select({ name: projects.name })
    .from(projects)
    .where(and(eq(projects.id, job.projectId), eq(projects.organizationId, job.organizationId)))
    .limit(1);

  const kind = payload.kind ?? detail.tour.kind;
  const locale = payload.locale ?? (detail.tour.defaultLocale === 'ar' ? 'ar' : 'en');

  const evidence = await loadScanEvidence(app, job.organizationId, job.projectId, payload.scanRunId);
  if (!evidence.ok || !evidence.scan) {
    return {
      status: 'BLOCKED',
      summary: evidence.reason ?? 'No scan evidence.',
      result: { code: evidence.code ?? 'NO_SCAN', reason: evidence.reason ?? null },
    };
  }

  const generated = await generateTourDraft(app.services.ai, {
    organizationId: job.organizationId,
    projectId: job.projectId,
    productName: project?.name ?? detail.tour.name,
    kind,
    locale,
    scan: evidence.scan,
    provider: payload.provider,
  });

  if (generated.status === 'BLOCKED') {
    return {
      status: 'BLOCKED',
      summary: generated.reason,
      result: {
        code: generated.code,
        reason: generated.reason,
        scanRunId: evidence.scanRunId ?? null,
        pagesSent: generated.reduced.pageCount,
        trimmed: generated.reduced.trimmed,
      },
    };
  }

  const draft = generated.draft;
  if (draft.steps.length === 0) {
    return {
      status: 'BLOCKED',
      summary: 'The model wrote no step whose selector exists in the scan, so no version was created.',
      result: {
        code: 'NO_STEPS',
        dropped: draft.dropped,
        scanRunId: evidence.scanRunId ?? null,
        usageId: generated.usageId,
        provider: generated.provider,
        model: generated.model,
        costUsd: generated.costUsd,
      },
    };
  }

  // A new version, always: an APPROVED or PUBLISHED version is never rewritten.
  const withVersion = await app.services.tours.createVersion(
    job.organizationId,
    actorUserId,
    detail.tour.id,
    `Generated from a ${kind} prompt over ${evidence.pageCount ?? 0} scanned page(s)`,
  );
  const version = withVersion.version;
  const replaced = await app.services.tours.replaceSteps(job.organizationId, actorUserId, version.id, {
    expectedContentHash: version.contentHash,
    steps: draft.steps.map((step) => ({
      position: step.position,
      kind: step.kind,
      route: step.route,
      selector: { primary: step.selector, fallbacks: [] },
      targetLabel: null,
      title: step.title,
      description: step.description,
      tooltipPosition: 'auto' as const,
      spotlight: {},
      durationMs: 0,
      expectedAction: {},
      completionCondition: {},
      narrationScript: {},
    })),
    branches: [],
  });

  return {
    status: 'COMPLETED',
    summary: `Drafted ${draft.steps.length} step(s) into version ${replaced.version.versionNumber} of "${detail.tour.name}" (${draft.dropped.length} dropped)`,
    result: {
      versionId: replaced.version.id,
      versionNumber: replaced.version.versionNumber,
      steps: draft.steps.length,
      dropped: draft.dropped,
      missingArabic: draft.missingArabic,
      scanRunId: evidence.scanRunId ?? null,
      pagesSent: generated.reduced.pageCount,
      trimmed: generated.reduced.trimmed,
      provider: generated.provider,
      model: generated.model,
      inputTokens: generated.usage.inputTokens,
      outputTokens: generated.usage.outputTokens,
      costUsd: generated.costUsd,
      usageId: generated.usageId,
    },
  };
}
