import { resolveAuthorizedPath } from '@devproof/agent-protocol';
import { analyzeProject } from '@devproof/project-analyzer';
import type { ClaimedJob, JobResult } from '@devproof/agent-protocol';
import type { ExecutionContext, JobHandler } from '../executor.js';

/**
 * PROJECT_ANALYSIS handler. It reads files inside an authorized folder and never
 * runs project code: no package manager, no build, no test, no shell.
 */
export const analysisHandler: JobHandler = {
  type: 'PROJECT_ANALYSIS',
  async run(job: ClaimedJob, context: ExecutionContext): Promise<JobResult> {
    const payload = job.payload as { folderPath?: string; maxDepth?: number };
    if (!payload.folderPath) {
      return {
        outcome: 'BLOCKED',
        summary: 'analysis job has no folderPath',
        errorCode: 'INVALID_PAYLOAD',
        errorMessage: 'folderPath is required',
        result: {},
      };
    }
    let authorized;
    try {
      authorized = await resolveAuthorizedPath(context.authorizedRoots, payload.folderPath);
    } catch (error) {
      return {
        outcome: 'BLOCKED',
        summary: `folder is not authorized on this agent: ${error instanceof Error ? error.message : String(error)}`,
        errorCode: 'PATH_NOT_AUTHORIZED',
        errorMessage: error instanceof Error ? error.message : String(error),
        result: {},
      };
    }
    context.log(`analyzing ${authorized.absolute} (read-only)`);
    const report = await analyzeProject({ rootPath: authorized.absolute, maxDepth: payload.maxDepth ?? 4 });
    return {
      outcome: 'COMPLETED',
      summary: `analyzed ${report.stats.files} files: ${report.technologies.length} technologies, ${report.routes.length} routes, ${report.verifiedFindings.length} findings`,
      durationMs: report.durationMs,
      result: { projectId: job.projectId, analysis: report },
    };
  },
};
