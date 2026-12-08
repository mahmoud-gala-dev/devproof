import { mkdir, writeFile } from 'node:fs/promises';
import { findBrowser } from '@devproof/demo-studio';
import { resolveAuthorizedPath } from '@devproof/agent-protocol';
import { assertScannableUrl, openScannerPage, scanSite, ScanRefusedError, type ScanResult } from '@devproof/tour-scanner';
import { findPasswordValue, packReplay } from '@devproof/tour-recorder';
import type { ClaimedJob, JobResult } from '@devproof/agent-protocol';
import type { ExecutionContext, JobHandler } from '../executor.js';

interface TourScanPayload {
  projectId: string;
  projectVersionId?: string;
  baseUrl: string;
  folderPath?: string;
  maxPages: number;
  maxDepth: number;
  probeInteractions: boolean;
  recordReplay?: boolean;
  allowLocal: boolean;
  viewport: { width: number; height: number };
}

const blocked = (reason: string, extra: Record<string, unknown> = {}): JobResult => ({
  outcome: 'BLOCKED',
  summary: `tour scan blocked: ${reason}`,
  errorCode: 'TOUR_SCAN_BLOCKED',
  errorMessage: reason,
  result: { blocked: reason, ...extra },
});

/**
 * TOUR_SCAN: crawl an authorized application and store what it looks like.
 *
 * Everything that can refuse the job happens before a browser is opened: the URL
 * fence, the folder fence and the presence of a browser. A job that cannot run is
 * BLOCKED with the reason, never a partial result reported as a finished scan.
 */
export const tourScanHandler: JobHandler = {
  type: 'TOUR_SCAN',
  async run(job: ClaimedJob, context: ExecutionContext): Promise<JobResult> {
    const payload = job.payload as unknown as TourScanPayload;

    try {
      assertScannableUrl(payload.baseUrl, { allowLocal: payload.allowLocal });
    } catch (error) {
      if (error instanceof ScanRefusedError) return blocked(error.message);
      throw error;
    }

    if (payload.folderPath) {
      try {
        await resolveAuthorizedPath(context.authorizedRoots, payload.folderPath);
      } catch (error) {
        return blocked(`the folder ${payload.folderPath} is not inside an authorized root: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    const chrome = findBrowser();
    if (!chrome) return blocked('no Chrome or Chromium binary found on this machine (set CHROME_PATH)');

    const outDir = `/tmp/devproof-artifacts/${job.projectId}/tour-scan-${Date.now()}`;
    await mkdir(outDir, { recursive: true });
    context.log(`scanning ${payload.baseUrl} up to ${payload.maxPages} pages, depth ${payload.maxDepth}`);

    const page = await openScannerPage(chrome, payload.viewport);
    let result: ScanResult;
    try {
      result = await scanSite({
        baseUrl: payload.baseUrl,
        page,
        screenshotDir: `${outDir}/screenshots`,
        maxPages: payload.maxPages,
        maxDepth: payload.maxDepth,
        allowLocal: payload.allowLocal,
        probeInteractions: payload.probeInteractions,
        recordReplay: payload.recordReplay === true,
        viewport: payload.viewport,
      });
    } finally {
      await page.close();
    }

    if (result.status === 'BLOCKED') return blocked(result.reason ?? 'the scan was refused');

    // A recording is checked before it is stored: a password value that survived
    // masking refuses the job, and nothing is written.
    let replayPath: string | null = null;
    if (result.recording && result.recording.events.length > 0) {
      const leak = findPasswordValue(result.recording.events);
      if (leak) {
        return blocked(`the recording carried a password value from the field "${leak.field}", so it was not stored`, {
          recordingRefused: { field: leak.field, nodeId: leak.nodeId },
        });
      }
      const packed = packReplay({
        events: result.recording.events,
        startedAt: new Date(result.recording.startedAt).getTime(),
        endedAt: new Date(result.recording.endedAt).getTime(),
      });
      if (!packed.ok) return blocked(`the recording was refused: ${packed.detail}`, { recordingRefused: { reason: packed.reason } });
      replayPath = `${outDir}/replay.json`;
      await writeFile(replayPath, packed.payload, 'utf8');
    }

    const scanPath = `${outDir}/scan.json`;
    await writeFile(scanPath, JSON.stringify(result, null, 2), 'utf8');

    const artifacts = [
      { path: scanPath, kind: 'OTHER' as const, mimeType: 'application/json' },
      ...(replayPath ? [{ path: replayPath, kind: 'OTHER' as const, mimeType: 'application/json' }] : []),
      ...result.pages
        .filter((scanned) => scanned.screenshotPath)
        .map((scanned) => ({ path: scanned.screenshotPath!, kind: 'SCREENSHOT' as const, mimeType: 'image/png' })),
    ];

    return {
      outcome: 'COMPLETED',
      summary: `scanned ${result.pageCount} page(s), ${result.elementCount} element(s)${result.truncated ? ' (stopped at the page cap)' : ''}`,
      result: {
        projectId: payload.projectId,
        projectVersionId: payload.projectVersionId ?? null,
        scan: {
          path: scanPath,
          status: result.status,
          pageCount: result.pageCount,
          elementCount: result.elementCount,
          truncated: result.truncated,
          requests: result.requests,
          interactions: result.pages.reduce((total, page) => total + page.interactions.length, 0),
          recordingEvents: result.recording?.events.length ?? 0,
          recordingPath: replayPath,
          baseUrl: result.baseUrl,
          startedAt: result.startedAt,
          finishedAt: result.finishedAt,
        },
        testRun: { artifacts },
      },
    };
  },
};
