import type { TourBranchInput, TourStepInput } from './types.js';

/**
 * The editor's state machine, with no React and no DOM: what a step list looks
 * like after an edit, what undo means, and whether the draft differs from what
 * the server holds. The dashboard renders it; the tests drive it directly.
 */
export interface EditorState {
  steps: TourStepInput[];
  branches: TourBranchInput[];
  /** The hash the editor loaded. Saving sends it back so a stale editor cannot overwrite. */
  baseHash: string;
  /** A canonical signature of the draft, used only to tell whether it differs from what was loaded. */
  signature: string;
  dirty: boolean;
}

export interface EditorSnapshot {
  steps: TourStepInput[];
  branches: TourBranchInput[];
}

const HISTORY_LIMIT = 50;

function renumber(steps: TourStepInput[]): TourStepInput[] {
  return steps.map((step, index) => ({ ...step, position: index + 1 }));
}

/**
 * A stable string for the draft. The editor compares it with the signature of the
 * loaded state to know whether anything changed; the real content hash is the
 * server's, and it is only ever passed through here, never recomputed in a
 * browser where node:crypto does not exist.
 */
function signatureOf(snapshot: EditorSnapshot): string {
  return JSON.stringify({
    steps: snapshot.steps.map((step) => [step.position, step.kind, step.route, step.selector, step.title, step.description, step.tooltipPosition ?? 'auto', step.spotlight ?? {}, step.durationMs ?? 0]),
    branches: snapshot.branches.map((branch) => [branch.fromPosition, branch.toPosition, branch.condition]),
  });
}

export class TourEditor {
  private state: EditorState;
  private past: EditorSnapshot[] = [];
  private future: EditorSnapshot[] = [];
  private readonly loadedSignature: string;

  constructor(initial: EditorSnapshot, baseHash?: string) {
    const steps = renumber(initial.steps);
    const branches = [...initial.branches];
    const signature = signatureOf({ steps, branches });
    this.loadedSignature = signature;
    this.state = { steps, branches, baseHash: baseHash ?? signature, signature, dirty: baseHash !== undefined && signature !== baseHash };
  }

  current(): EditorState {
    return { ...this.state, steps: [...this.state.steps], branches: [...this.state.branches] };
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  /** The signature the server state had when it was loaded, so undo can return to clean. */
  private baseSignature(): string {
    return this.loadedSignature;
  }

  private commit(next: EditorSnapshot): void {
    this.past.push({ steps: this.state.steps, branches: this.state.branches });
    if (this.past.length > HISTORY_LIMIT) this.past.shift();
    this.future = [];
    const steps = renumber(next.steps);
    const branches = [...next.branches];
    const signature = signatureOf({ steps, branches });
    this.state = { steps, branches, baseHash: this.state.baseHash, signature, dirty: true };
  }

  /** Adds a step at the end, or after the given position. */
  addStep(step: TourStepInput, afterPosition?: number): TourStepInput[] {
    const steps = [...this.state.steps];
    const index = afterPosition ? steps.findIndex((candidate) => candidate.position === afterPosition) + 1 : steps.length;
    steps.splice(index, 0, step);
    this.commit({ steps, branches: this.state.branches });
    return this.state.steps;
  }

  updateStep(position: number, patch: Partial<TourStepInput>): TourStepInput[] {
    const steps = this.state.steps.map((step) => (step.position === position ? { ...step, ...patch } : step));
    this.commit({ steps, branches: this.state.branches });
    return this.state.steps;
  }

  deleteStep(position: number): TourStepInput[] {
    const steps = this.state.steps.filter((step) => step.position !== position);
    this.commit({ steps, branches: this.state.branches });
    return this.state.steps;
  }

  /** Drag to reorder: the moved step takes the target's place and everything renumbers. */
  moveStep(from: number, to: number): TourStepInput[] {
    const steps = [...this.state.steps];
    const fromIndex = steps.findIndex((step) => step.position === from);
    const toIndex = steps.findIndex((step) => step.position === to);
    if (fromIndex < 0 || toIndex < 0) return this.state.steps;
    const [moved] = steps.splice(fromIndex, 1);
    steps.splice(toIndex, 0, moved!);
    this.commit({ steps, branches: this.state.branches });
    return this.state.steps;
  }

  setBranches(branches: TourBranchInput[]): void {
    this.commit({ steps: this.state.steps, branches });
  }

  undo(): EditorState {
    const previous = this.past.pop();
    if (!previous) return this.current();
    this.future.push({ steps: this.state.steps, branches: this.state.branches });
    const steps = renumber(previous.steps);
    const signature = signatureOf({ steps, branches: previous.branches });
    this.state = { steps, branches: previous.branches, baseHash: this.state.baseHash, signature, dirty: signature !== this.baseSignature() };
    return this.current();
  }

  redo(): EditorState {
    const next = this.future.pop();
    if (!next) return this.current();
    this.past.push({ steps: this.state.steps, branches: this.state.branches });
    const steps = renumber(next.steps);
    const signature = signatureOf({ steps, branches: next.branches });
    this.state = { steps, branches: next.branches, baseHash: this.state.baseHash, signature, dirty: signature !== this.baseSignature() };
    return this.current();
  }

  /** Throw the draft away and go back to exactly what the server holds. */
  discard(server: EditorSnapshot): EditorState {
    const steps = renumber(server.steps);
    const branches = [...server.branches];
    const signature = signatureOf({ steps, branches });
    this.state = { steps, branches, baseHash: signature, signature, dirty: false };
    this.past = [];
    this.future = [];
    return this.current();
  }

  /** What a save sends: the steps, the branches and the hash the editor loaded. */
  payload(): { expectedContentHash: string; steps: TourStepInput[]; branches: TourBranchInput[] } {
    return { expectedContentHash: this.state.baseHash, steps: this.state.steps, branches: this.state.branches };
  }
}
