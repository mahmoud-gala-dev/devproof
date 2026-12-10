import type { TourDefinitionInput, TourIssue } from './types.js';

const MAX_SELECTOR_LENGTH = 400;
const ACTION_TYPES = new Set(['click', 'input', 'navigate']);

/**
 * The rules a tour must satisfy before it is stored. Pure, so the editor, the
 * API and the tests all refuse the same tours for the same reasons.
 *
 * A step is allowed to have no selector only when it declares itself a
 * full-page step (`spotlight.fullPage === true`), which is how an introduction
 * card with nothing to point at stays legal without weakening the rule.
 */
export function validateTour(input: TourDefinitionInput, options: { defaultLocale: string }): TourIssue[] {
  const issues: TourIssue[] = [];
  const steps = input.steps;

  if (steps.length === 0) {
    issues.push({ code: 'NO_STEPS', message: 'A tour needs at least one step' });
    return issues;
  }

  const positions = steps.map((step) => step.position).sort((a, b) => a - b);
  const seen = new Set<number>();
  for (const position of positions) {
    if (seen.has(position)) {
      issues.push({ code: 'POSITION_DUPLICATE', message: `Two steps share position ${position}`, position });
    }
    seen.add(position);
  }
  const unique = [...seen].sort((a, b) => a - b);
  unique.forEach((position, index) => {
    if (position !== index + 1) {
      issues.push({
        code: 'POSITION_GAP',
        message: `Positions must be contiguous from 1; found ${position} at index ${index + 1}`,
        position,
      });
    }
  });

  for (const step of steps) {
    if (!step.route.startsWith('/')) {
      issues.push({ code: 'BAD_ROUTE', message: `Route "${step.route}" must start with "/"`, position: step.position });
    }

    const title = step.title?.[options.defaultLocale]?.trim() ?? '';
    if (title.length === 0) {
      issues.push({
        code: 'MISSING_TITLE',
        message: `Step ${step.position} has no title in the default locale (${options.defaultLocale})`,
        position: step.position,
      });
    }

    const fullPage = step.spotlight?.fullPage === true;
    const primary = step.selector?.primary?.trim() ?? '';
    if (primary.length === 0 && !fullPage) {
      issues.push({
        code: 'MISSING_TARGET',
        message: `Step ${step.position} points at no element and is not a full-page step`,
        position: step.position,
      });
    }
    if (primary.length > MAX_SELECTOR_LENGTH) {
      issues.push({
        code: 'BAD_SELECTOR',
        message: `Step ${step.position} has a selector longer than ${MAX_SELECTOR_LENGTH} characters`,
        position: step.position,
      });
    }
    if (/[\n\r]/.test(primary)) {
      issues.push({ code: 'BAD_SELECTOR', message: `Step ${step.position} has a selector with a line break`, position: step.position });
    }

    if (step.kind === 'ACTION') {
      const action = step.expectedAction as { type?: unknown } | undefined;
      const type = typeof action?.type === 'string' ? action.type : '';
      if (!ACTION_TYPES.has(type)) {
        issues.push({
          code: 'BAD_ACTION',
          message: `Step ${step.position} is an action step but declares no valid expected action (click, input, navigate)`,
          position: step.position,
        });
      }
    }
  }

  for (const branch of input.branches ?? []) {
    if (!seen.has(branch.fromPosition) || !seen.has(branch.toPosition)) {
      issues.push({
        code: 'BAD_BRANCH',
        message: `Branch ${branch.fromPosition} -> ${branch.toPosition} points at a step that does not exist`,
      });
      continue;
    }
    if (branch.fromPosition === branch.toPosition) {
      issues.push({ code: 'BAD_BRANCH', message: `Branch ${branch.fromPosition} -> ${branch.toPosition} goes nowhere` });
    }
  }

  return issues;
}

/** Convenience for callers that only need to know whether a tour is storable. */
export function isValidTour(input: TourDefinitionInput, options: { defaultLocale: string }): boolean {
  return validateTour(input, options).length === 0;
}
