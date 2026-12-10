import { createHash } from 'node:crypto';
import type { TourBranchInput, TourDefinitionInput, TourStepInput } from './types.js';

/**
 * Canonical JSON: object keys sorted, undefined dropped, no whitespace. Two
 * editors that produce the same tour must produce the same hash, whatever order
 * their JSON happened to be in, or an approval would be voided by a reformat.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const entry = source[key];
      if (entry === undefined) continue;
      out[key] = sortValue(entry);
    }
    return out;
  }
  return value;
}

/** A step reduced to the fields that change what a client sees or does. */
function stepForHash(step: TourStepInput) {
  return {
    position: step.position,
    kind: step.kind,
    route: step.route,
    selector: { primary: step.selector.primary, fallbacks: [...step.selector.fallbacks] },
    targetLabel: step.targetLabel ?? null,
    title: step.title,
    description: step.description,
    tooltipPosition: step.tooltipPosition ?? 'auto',
    spotlight: step.spotlight ?? {},
    durationMs: step.durationMs ?? 0,
    expectedAction: step.expectedAction ?? {},
    completionCondition: step.completionCondition ?? {},
    narrationScript: step.narrationScript ?? {},
  };
}

function branchForHash(branch: TourBranchInput) {
  return { fromPosition: branch.fromPosition, toPosition: branch.toPosition, condition: branch.condition };
}

/**
 * The content hash an approval and a validation bind to. Steps are ordered by
 * position first, so re-ordering the array without changing the positions does
 * not change the hash, while moving a step to another position does.
 */
export function contentHash(input: TourDefinitionInput): string {
  const steps = [...input.steps].sort((a, b) => a.position - b.position).map(stepForHash);
  const branches = [...(input.branches ?? [])]
    .map(branchForHash)
    .sort((a, b) => a.fromPosition - b.fromPosition || a.toPosition - b.toPosition);
  return createHash('sha256').update(canonicalJson({ steps, branches })).digest('hex');
}

/** Pick the best available translation for a locale, falling back to the tour default. */
export { pickLocale } from './locale.js';
