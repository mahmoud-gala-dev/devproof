import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { AgentFolder, ClaimedJob, Heartbeat, JobResult, PairResponse } from '@devproof/agent-protocol';

export interface AgentClientOptions {
  serverUrl: string;
  token?: string;
  /** Network interruptions are expected on a laptop: retry with backoff. */
  maxRetries?: number;
  onRetry?: (attempt: number, error: Error) => void;
}

export class AgentHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'AgentHttpError';
  }
}

export class AgentClient {
  constructor(private readonly options: AgentClientOptions) {}

  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const attempts = (this.options.maxRetries ?? 3) + 1;
    let lastError: Error = new Error('request failed');
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        const response = await fetch(`${this.options.serverUrl.replace(/\/$/, '')}${path}`, {
          method,
          headers: {
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            ...(this.options.token ? { authorization: `Bearer ${this.options.token}` } : {}),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (response.status === 204) return undefined as T;
        const text = await response.text();
        const payload = text ? JSON.parse(text) : undefined;
        if (!response.ok) {
          const message = (payload as { error?: { message?: string } } | undefined)?.error?.message ?? `HTTP ${response.status}`;
          // 4xx are decisions, not transport failures: do not retry them.
          if (response.status < 500) throw new AgentHttpError(response.status, message);
          throw new Error(message);
        }
        return payload as T;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        if (error instanceof AgentHttpError) throw error;
        if (attempt === attempts) break;
        this.options.onRetry?.(attempt, lastError);
        await new Promise((resolve) => setTimeout(resolve, Math.min(30_000, 500 * 2 ** attempt)));
      }
    }
    throw lastError;
  }

  /** Upload one captured file (screenshot, video) so the product can show it. */
  async uploadArtifact(input: {
    projectId: string;
    jobId: string;
    kind: 'SCREENSHOT' | 'VIDEO' | 'REPORT' | 'DOCUMENT' | 'LOG' | 'OTHER';
    mimeType: string;
    filePath: string;
    originalName?: string;
  }): Promise<{ id: string; url: string }> {
    const data = await readFile(input.filePath);
    return this.request<{ id: string; url: string }>('POST', '/api/agent/artifacts', {
      projectId: input.projectId,
      jobId: input.jobId,
      kind: input.kind,
      mimeType: input.mimeType,
      originalName: input.originalName ?? path.basename(input.filePath),
      dataBase64: data.toString('base64'),
    });
  }

  static pair(serverUrl: string, input: { code: string; name: string; platform: string; version: string }): Promise<PairResponse> {
    return new AgentClient({ serverUrl }).request<PairResponse>('POST', '/api/agent/pair', input);
  }

  heartbeat(beat: Heartbeat): Promise<{ revoked: boolean; serverTime: string; nextHeartbeatSeconds: number }> {
    return this.request('POST', '/api/agent/heartbeat', beat);
  }

  folders(): Promise<{ items: AgentFolder[] }> {
    return this.request('GET', '/api/agent/folders');
  }

  nextJob(): Promise<{ job: ClaimedJob | null }> {
    return this.request('GET', '/api/agent/jobs/next');
  }

  reportResult(jobId: string, result: JobResult): Promise<void> {
    return this.request('POST', `/api/agent/jobs/${jobId}/result`, result);
  }
}
