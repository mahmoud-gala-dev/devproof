import { decideExecution, type ClaimedJob, type JobResult } from '@devproof/agent-protocol';
import type { JobType } from '@devproof/shared-types';

export interface ExecutionContext {
  authorizedRoots: readonly string[];
  log: (message: string) => void;
}

export interface JobHandler {
  type: JobType;
  run(job: ClaimedJob, context: ExecutionContext): Promise<JobResult>;
}

/**
 * The agent executes only what it has a handler for. Anything else is reported
 * BLOCKED with a reason, so a job that never ran can never look successful.
 */
export class Executor {
  private readonly handlers = new Map<JobType, JobHandler>();

  constructor(handlers: JobHandler[] = []) {
    for (const handler of handlers) this.handlers.set(handler.type, handler);
  }

  handles(type: JobType): boolean {
    return this.handlers.has(type);
  }

  supportedTypes(): JobType[] {
    return [...this.handlers.keys()];
  }

  async execute(job: ClaimedJob, context: ExecutionContext): Promise<JobResult> {
    const decision = decideExecution(job, { approved: false, hasHandler: this.handles(job.type) });
    if (!decision.run) {
      return {
        outcome: 'BLOCKED',
        summary: decision.reason ?? 'blocked',
        errorCode: decision.errorCode,
        errorMessage: decision.reason,
        result: { blockedBy: decision.errorCode },
      };
    }
    const handler = this.handlers.get(job.type)!;
    const started = Date.now();
    try {
      const result = await handler.run(job, context);
      return { ...result, durationMs: result.durationMs ?? Date.now() - started };
    } catch (error) {
      return {
        outcome: 'FAILED',
        summary: `handler threw: ${error instanceof Error ? error.message : String(error)}`,
        errorCode: 'HANDLER_ERROR',
        errorMessage: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - started,
        result: {},
      };
    }
  }
}
