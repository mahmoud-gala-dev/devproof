import { captureScreenshot, recordVideo } from '@devproof/demo-studio';
import type { ClaimedJob, JobResult } from '@devproof/agent-protocol';
import type { ExecutionContext, JobHandler } from '../executor.js';

const outDir = (projectId: string, kind: string) => `/tmp/devproof-artifacts/${projectId}/${kind}-${Date.now()}`;

/** SCREENSHOT_CAPTURE: one real screenshot of a running app. */
export const screenshotHandler: JobHandler = {
  type: 'SCREENSHOT_CAPTURE',
  async run(job: ClaimedJob, context: ExecutionContext): Promise<JobResult> {
    const payload = job.payload as {
      baseUrl: string;
      scenario?: string;
      viewport: { width: number; height: number };
      fullPage?: boolean;
      selector?: string | null;
      auth?: { loginPath?: string; email: string; password: string; emailSelector?: string; passwordSelector?: string; submitSelector?: string } | null;
    };
    context.log(`capturing ${payload.viewport.width}x${payload.viewport.height} of ${payload.baseUrl}`);
    const shot = await captureScreenshot({
      url: payload.baseUrl,
      outputDir: outDir(job.projectId, 'screenshots'),
      name: payload.scenario ?? 'default',
      viewport: payload.viewport,
      fullPage: payload.fullPage ?? true,
      selector: payload.selector ?? null,
      auth: payload.auth ?? null,
    });
    if (shot.status === 'BLOCKED') {
      return {
        outcome: 'BLOCKED',
        summary: `screenshot blocked: ${shot.reason ?? 'unknown reason'}`,
        errorCode: 'CAPTURE_BLOCKED',
        errorMessage: shot.reason ?? 'unknown reason',
        result: { projectId: job.projectId },
      };
    }
    return {
      outcome: 'COMPLETED',
      summary: `captured ${shot.width}x${shot.height} (${shot.bytes} bytes) to ${shot.path}`,
      result: {
        projectId: job.projectId,
        capture: { kind: 'SCREENSHOT', path: shot.path, bytes: shot.bytes, width: shot.width, height: shot.height, mimeType: 'image/png' },
      },
    };
  },
};

/** VIDEO_RECORDING: a real WebM of a scripted browser session. */
export const videoHandler: JobHandler = {
  type: 'VIDEO_RECORDING',
  async run(job: ClaimedJob, context: ExecutionContext): Promise<JobResult> {
    const payload = job.payload as {
      baseUrl: string;
      viewport: { width: number; height: number };
      maxDurationSeconds?: number;
    };
    context.log(`recording ${payload.baseUrl} at ${payload.viewport.width}x${payload.viewport.height}`);
    const video = await recordVideo({
      url: payload.baseUrl,
      outputDir: outDir(job.projectId, 'videos'),
      viewport: payload.viewport,
      steps: [
        { action: 'wait', ms: 1200 },
        { action: 'scroll', ms: 1200 },
        { action: 'wait', ms: 800 },
      ],
      timeoutMs: (payload.maxDurationSeconds ?? 60) * 1000,
    });
    if (video.status === 'BLOCKED') {
      return {
        outcome: 'BLOCKED',
        summary: `recording blocked: ${video.reason ?? 'unknown reason'}`,
        errorCode: 'CAPTURE_BLOCKED',
        errorMessage: video.reason ?? 'unknown reason',
        result: { projectId: job.projectId },
      };
    }
    return {
      outcome: 'COMPLETED',
      summary: `recorded ${video.durationMs} ms of browser session (${video.bytes} bytes) to ${video.path}`,
      durationMs: video.durationMs,
      result: {
        projectId: job.projectId,
        capture: { kind: 'VIDEO', path: video.path, bytes: video.bytes, durationMs: video.durationMs, mimeType: 'video/webm' },
      },
    };
  },
};
