import { and, eq } from 'drizzle-orm';
import { artifacts, jobs, projects } from '@devproof/database';
import { tourNarratePayload } from '@devproof/agent-protocol';
import { AiError } from '@devproof/ai';
import { narrationScriptHash } from '@devproof/tour-core';
import type { AppInstance } from '../types.js';
import type { CloudJob } from './cloud-jobs.js';
import { configuredProvider } from './tour-jobs.js';

export interface NarrationOutcome {
  status: 'COMPLETED' | 'BLOCKED';
  summary: string;
  result: Record<string, unknown>;
}

/**
 * The TOUR_NARRATE job: speak each step script and store the audio.
 *
 * It reads the script from the steps, never from the payload, and it writes a
 * tour_narrations row keyed by the hash of that script, so a later edit shows the
 * audio as stale instead of playing words the step no longer says. With no key it
 * is BLOCKED and stores nothing, because nothing was spent.
 */
export async function runTourNarration(app: AppInstance, job: CloudJob): Promise<NarrationOutcome> {
  const payload = tourNarratePayload.parse({ ...job.payload, projectId: undefined });
  const [jobRow] = await app.db.select({ createdBy: jobs.createdBy }).from(jobs).where(eq(jobs.id, job.id)).limit(1);
  const actorUserId = jobRow?.createdBy ?? null;
  if (!actorUserId) {
    return { status: 'BLOCKED', summary: 'The job has no user recorded, so the audio cannot be attributed.', result: { code: 'NOT_FOUND' } };
  }

  const detail = payload.versionId
    ? await app.services.tours.getVersion(job.organizationId, payload.versionId)
    : await app.services.tours.get(job.organizationId, payload.tourId);
  if (detail.tour.projectId !== job.projectId) {
    return { status: 'BLOCKED', summary: 'That tour belongs to another project.', result: { code: 'NOT_FOUND' } };
  }
  const [project] = await app.db
    .select({ name: projects.name })
    .from(projects)
    .where(and(eq(projects.id, job.projectId), eq(projects.organizationId, job.organizationId)))
    .limit(1);

  const provider = await configuredProvider(app, job.organizationId);
  if (!provider) {
    return {
      status: 'BLOCKED',
      summary: 'AI is switched off or has no key, so no narration was generated and nothing was charged.',
      result: { code: 'NOT_CONFIGURED' },
    };
  }

  const existing = await app.services.tours.narrations(job.organizationId, detail.version.id);
  const current = new Set(existing.items.filter((item) => !item.stale && item.artifactId).map((item) => `${item.stepId}:${item.locale}`));

  let produced = 0;
  let skipped = 0;
  let characters = 0;
  const failures: Array<{ stepId: string; locale: string; code: string; reason: string }> = [];

  for (const step of detail.steps) {
    // An empty list means every step, not no step.
    if (payload.stepIds && payload.stepIds.length > 0 && !payload.stepIds.includes(step.id)) continue;
    const script = (step.narrationScript ?? {}) as Record<string, string>;
    for (const locale of payload.locales) {
      const text = (script[locale] ?? '').trim();
      if (text.length === 0) continue;
      if (current.has(`${step.id}:${locale}`)) {
        skipped += 1;
        continue;
      }
      try {
        const speech = await app.services.ai.speech(
          job.organizationId,
          { text, voice: payload.voice, speed: payload.speed, format: 'mp3' },
          { provider: provider.name, model: payload.model },
        );
        const originalName = `${project?.name ?? 'tour'}-step-${step.position}-${locale}.mp3`;
        const stored = await app.artifacts.put({
          data: speech.bytes,
          originalName,
          mimeType: speech.mimeType,
          projectId: job.projectId,
          kind: 'AUDIO',
        });
        const [artifact] = await app.db
          .insert(artifacts)
          .values({
            organizationId: job.organizationId,
            projectId: job.projectId,
            jobId: job.id,
            kind: 'AUDIO',
            mimeType: stored.mimeType,
            byteSize: stored.byteSize,
            sha256: stored.sha256,
            storageKey: stored.storageKey,
            originalName,
            createdBy: actorUserId,
          })
          .returning({ id: artifacts.id });

        await app.services.tours.recordNarration(job.organizationId, actorUserId, detail.version.id, {
          stepId: step.id,
          locale,
          provider: speech.provider,
          voice: payload.voice,
          speed: payload.speed,
          scriptHash: narrationScriptHash(text),
          artifactId: artifact!.id,
        });
        produced += 1;
        characters += speech.characters;
      } catch (error) {
        if (error instanceof AiError) {
          // A key or quota problem affects every remaining step: stop and say so.
          if (error.outcome === 'NOT_CONFIGURED' || error.outcome === 'INVALID_KEY' || error.outcome === 'RATE_LIMITED') {
            return {
              status: 'BLOCKED',
              summary: `Narration stopped: ${error.message}`,
              result: { code: error.outcome, produced, characters, failures, versionId: detail.version.id },
            };
          }
          failures.push({ stepId: step.id, locale, code: error.outcome, reason: error.message });
          continue;
        }
        failures.push({ stepId: step.id, locale, code: 'FAILED', reason: error instanceof Error ? error.message : String(error) });
      }
    }
  }

  const summary =
    produced === 0 && failures.length > 0
      ? `No narration was produced (${failures.length} failure(s))`
      : `Produced ${produced} narration clip(s), ${skipped} already current, ${characters} characters spoken`;

  return {
    status: produced === 0 && failures.length > 0 ? 'BLOCKED' : 'COMPLETED',
    summary,
    result: { versionId: detail.version.id, produced, skipped, characters, failures, provider: provider.name, model: payload.model },
  };
}
