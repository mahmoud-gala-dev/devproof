#!/usr/bin/env node
import { hostname } from 'node:os';
import { loadConfig, saveConfig, appendHistory, readHistory, redactToken, configPath, type AgentConfig } from './config.js';
import { AgentClient, AgentHttpError } from './client.js';
import { Executor } from './executor.js';
import { analysisHandler } from './handlers/analysis.js';
import { testHandlers } from './handlers/tests.js';
import { screenshotHandler, videoHandler } from './handlers/capture.js';
import { tourScanHandler } from './handlers/tour-scan.js';
import { tourValidateHandler } from './handlers/tour-validate.js';
import { AGENT_VERSION } from './version.js';

function platform(): 'linux' | 'win32' | 'darwin' | 'other' {
  if (process.platform === 'linux' || process.platform === 'win32' || process.platform === 'darwin') return process.platform;
  return 'other';
}

function parseArgs(argv: string[]): { command: string; flags: Record<string, string | boolean> } {
  const [command = 'help', ...rest] = argv;
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i]!;
    if (!token.startsWith('--')) continue;
    const key = token.slice(2);
    const next = rest[i + 1];
    if (next && !next.startsWith('--')) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = true;
    }
  }
  return { command, flags };
}

function usage(): void {
  console.log(`DevProof local agent ${AGENT_VERSION}

Usage:
  devproof-agent pair --server <url> --code <code> [--name <label>]
  devproof-agent start [--once]
  devproof-agent status
  devproof-agent folders
  devproof-agent history [--limit <n>]
  devproof-agent revoke-local

Commands talk only to the DevProof server you paired with. The agent never runs
shell commands from the server: it executes a fixed registry of operations.
`);
}

async function pair(flags: Record<string, string | boolean>): Promise<void> {
  const serverUrl = typeof flags.server === 'string' ? flags.server : '';
  const code = typeof flags.code === 'string' ? flags.code : '';
  if (!serverUrl || !code) {
    console.error('pair needs --server and --code. Get a code from the dashboard: Local Agents -> Pair agent.');
    process.exitCode = 1;
    return;
  }
  const name = typeof flags.name === 'string' ? flags.name : hostname();
  try {
    const result = await AgentClient.pair(serverUrl, { code, name, platform: platform(), version: AGENT_VERSION });
    const config: AgentConfig = {
      serverUrl,
      agentId: result.agentId,
      organizationId: result.organizationId,
      agentToken: result.agentToken,
      name,
      pairedAt: new Date().toISOString(),
      heartbeatIntervalSeconds: result.heartbeatIntervalSeconds,
    };
    await saveConfig(config);
    console.log(`paired as ${name} (agent ${result.agentId})`);
    console.log(`credential stored in ${configPath()} (0600): ${redactToken(result.agentToken)}`);
    console.log('next: authorize a folder in the dashboard, then run: devproof-agent start');
  } catch (error) {
    console.error(`pairing failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

async function heartbeatOnce(client: AgentClient, config: AgentConfig): Promise<boolean> {
  const beat = await client.heartbeat({
    status: 'ONLINE',
    version: AGENT_VERSION,
    uptimeSeconds: Math.round(process.uptime()),
    memoryUsedMb: Math.round(process.memoryUsage().rss / 1024 / 1024),
  });
  if (beat.revoked) {
    console.error('this agent was revoked in the dashboard; stopping.');
    return false;
  }
  void config;
  return true;
}

async function runOnce(client: AgentClient, executor: Executor, config: AgentConfig): Promise<void> {
  const folders = await client.folders();
  const roots = folders.items.map((folder) => folder.path);
  const { job } = await client.nextJob();
  if (!job) {
    await appendHistory({ at: new Date().toISOString(), jobId: null, type: 'NONE', outcome: 'IDLE', detail: 'no queued job', durationMs: 0 });
    return;
  }
  const started = Date.now();
  console.log(`claimed ${job.type} (${job.id})`);
  const result = await executor.execute(job, { authorizedRoots: roots, log: (message) => console.log(`  ${message}`) });

  // Upload captured evidence before reporting, so the product can show it. A failed
  // upload is logged and the artifact is left out; it never turns into a fake URL.
  const captured: Array<{ path: string; kind: 'SCREENSHOT' | 'VIDEO' | 'OTHER'; mimeType: string }> = [];
  const payload = result.result as
    | { capture?: { path?: string; kind?: string; mimeType?: string }; testRun?: { artifacts?: Array<{ path: string; kind: string; mimeType: string }> } }
    | undefined;
  if (payload?.capture?.path) {
    captured.push({
      path: payload.capture.path,
      kind: payload.capture.kind === 'VIDEO' ? 'VIDEO' : 'SCREENSHOT',
      mimeType: payload.capture.mimeType ?? 'application/octet-stream',
    });
  }
  for (const artifact of payload?.testRun?.artifacts ?? []) {
    const kind = artifact.kind === 'VIDEO' ? 'VIDEO' : artifact.kind === 'OTHER' ? 'OTHER' : 'SCREENSHOT';
    captured.push({ path: artifact.path, kind, mimeType: artifact.mimeType });
  }
  if (captured.length > 0) {
    const uploaded: Array<{ url: string; kind: string; name: string }> = [];
    for (const artifact of captured) {
      try {
        const stored = await client.uploadArtifact({
          projectId: job.projectId,
          jobId: job.id,
          kind: artifact.kind,
          mimeType: artifact.mimeType,
          filePath: artifact.path,
        });
        uploaded.push({ url: stored.url, kind: artifact.kind, name: artifact.path.split('/').pop() ?? 'artifact' });
      } catch (error) {
        console.error(`artifact upload failed for ${artifact.path}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (uploaded.length > 0) {
      (result.result as Record<string, unknown>).uploadedArtifacts = uploaded;
      console.log(`  uploaded ${uploaded.length} artifact(s)`);
    }
  }

  await client.reportResult(job.id, result);
  await appendHistory({
    at: new Date().toISOString(),
    jobId: job.id,
    type: job.type,
    outcome: result.outcome,
    detail: result.summary,
    durationMs: Date.now() - started,
  });
  console.log(`reported ${result.outcome}: ${result.summary}`);
  void config;
}

async function start(flags: Record<string, string | boolean>): Promise<void> {
  const config = await loadConfig();
  const client = new AgentClient({
    serverUrl: config.serverUrl,
    token: config.agentToken,
    onRetry: (attempt, error) => console.error(`network hiccup (${error.message}), retry ${attempt}`),
  });
  const executor = new Executor([analysisHandler, ...testHandlers, screenshotHandler, videoHandler, tourScanHandler, tourValidateHandler]);
  console.log(`agent ${config.name} (${config.agentId}) -> ${config.serverUrl}`);
  console.log(`registered operations: ${executor.supportedTypes().join(', ')}`);

  if (flags.once) {
    const alive = await heartbeatOnce(client, config);
    if (alive) await runOnce(client, executor, config);
    return;
  }

  let running = true;
  process.on('SIGINT', () => {
    console.log('stopping after the current cycle');
    running = false;
  });

  const beatEvery = Math.max(5, config.heartbeatIntervalSeconds) * 1000;
  let lastBeat = 0;
  while (running) {
    try {
      if (Date.now() - lastBeat > beatEvery) {
        const alive = await heartbeatOnce(client, config);
        lastBeat = Date.now();
        if (!alive) break;
      }
      await runOnce(client, executor, config);
    } catch (error) {
      if (error instanceof AgentHttpError && error.status === 401) {
        console.error('the server rejected this credential; pair again.');
        break;
      }
      console.error(`cycle failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}

async function status(): Promise<void> {
  const config = await loadConfig();
  console.log(`name:     ${config.name}`);
  console.log(`agent:    ${config.agentId}`);
  console.log(`server:   ${config.serverUrl}`);
  console.log(`paired:   ${config.pairedAt}`);
  console.log(`token:    ${redactToken(config.agentToken)} (stored in ${configPath()})`);
  const history = await readHistory(3);
  if (history.length > 0) console.log(`last:     ${history.at(-1)!.at} ${history.at(-1)!.outcome} ${history.at(-1)!.detail}`);
}

async function listFolders(): Promise<void> {
  const config = await loadConfig();
  const client = new AgentClient({ serverUrl: config.serverUrl, token: config.agentToken });
  const folders = await client.folders();
  if (folders.items.length === 0) {
    console.log('no authorized folders. Add one in the dashboard: Local Agents -> Folders.');
    return;
  }
  for (const folder of folders.items) console.log(`${folder.isPrimary ? '*' : ' '} ${folder.path}${folder.label ? `  (${folder.label})` : ''}`);
}

async function history(flags: Record<string, string | boolean>): Promise<void> {
  const limit = typeof flags.limit === 'string' ? Number(flags.limit) : 20;
  const entries = await readHistory(Number.isFinite(limit) ? limit : 20);
  if (entries.length === 0) {
    console.log('no local execution history yet');
    return;
  }
  for (const entry of entries) {
    console.log(`${entry.at}  ${entry.outcome.padEnd(9)} ${entry.type.padEnd(18)} ${entry.detail}`);
  }
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  switch (command) {
    case 'pair':
      return pair(flags);
    case 'start':
      return start(flags);
    case 'status':
      return status();
    case 'folders':
      return listFolders();
    case 'history':
      return history(flags);
    case 'revoke-local':
      console.log('To revoke: use the dashboard (Local Agents -> Revoke), then delete ' + configPath());
      return;
    default:
      usage();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
