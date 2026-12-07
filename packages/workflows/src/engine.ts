import type { StepDefinition } from './definition.js';

export type StepStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'BLOCKED' | 'WAITING' | 'SKIPPED';
export type WorkflowStatus = 'PENDING' | 'RUNNING' | 'WAITING_APPROVAL' | 'BLOCKED' | 'COMPLETED' | 'FAILED';

export interface StepState {
  key: string;
  status: StepStatus;
}

export interface WorkflowPlan {
  /** Steps whose dependencies are all COMPLETED and that have not run yet. */
  runnable: string[];
  /** Steps that can never run because an upstream step failed or was blocked. */
  blocked: string[];
  /** Steps waiting on a human decision. */
  waiting: string[];
  status: WorkflowStatus;
  /** Reason a step is blocked, keyed by step. */
  blockedReasons: Record<string, string>;
}

const FAILED_LIKE: StepStatus[] = ['FAILED', 'BLOCKED', 'SKIPPED'];

/**
 * Pure planner. It never guesses: a step is runnable only when every declared
 * dependency is COMPLETED, and a step is blocked only when an upstream step
 * actually failed or was blocked. The workflow is COMPLETED only when every
 * required step is COMPLETED, so an unfinished delivery can never read as done.
 */
export function planWorkflow(definition: StepDefinition[], states: StepState[]): WorkflowPlan {
  const statusOf = new Map<string, StepStatus>();
  for (const step of definition) statusOf.set(step.key, 'PENDING');
  for (const state of states) if (statusOf.has(state.key)) statusOf.set(state.key, state.status);

  const byKey = new Map(definition.map((step) => [step.key, step]));
  const blocked: string[] = [];
  const blockedReasons: Record<string, string> = {};

  const upstreamFailure = (key: string, seen = new Set<string>()): string | null => {
    const step = byKey.get(key);
    if (!step) return null;
    for (const dep of step.dependsOn) {
      if (seen.has(dep)) continue;
      seen.add(dep);
      const depStatus = statusOf.get(dep) ?? 'PENDING';
      if (FAILED_LIKE.includes(depStatus)) return dep;
      const deeper = upstreamFailure(dep, seen);
      if (deeper) return deeper;
    }
    return null;
  };

  const runnable: string[] = [];
  const waiting: string[] = [];

  for (const step of definition) {
    const current = statusOf.get(step.key) ?? 'PENDING';
    if (current === 'WAITING') waiting.push(step.key);
    if (current !== 'PENDING') continue;
    const failedUpstream = upstreamFailure(step.key);
    if (failedUpstream) {
      blocked.push(step.key);
      blockedReasons[step.key] = `blocked by ${failedUpstream}`;
      continue;
    }
    const ready = step.dependsOn.every((dep) => (statusOf.get(dep) ?? 'PENDING') === 'COMPLETED');
    if (ready) runnable.push(step.key);
  }

  const required = definition.filter((step) => step.required);
  const allDone = required.every((step) => statusOf.get(step.key) === 'COMPLETED');
  const anyFailed = required.some((step) => statusOf.get(step.key) === 'FAILED');

  let status: WorkflowStatus;
  if (allDone) status = 'COMPLETED';
  else if (waiting.length > 0) status = 'WAITING_APPROVAL';
  else if (runnable.length > 0) status = 'RUNNING';
  else if (anyFailed) status = 'FAILED';
  else if (blocked.length > 0) status = 'BLOCKED';
  else status = 'PENDING';

  return { runnable, blocked, waiting, status, blockedReasons };
}
