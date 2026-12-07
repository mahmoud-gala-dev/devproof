import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

export interface AgentConfig {
  serverUrl: string;
  agentId: string;
  organizationId: string;
  agentToken: string;
  name: string;
  pairedAt: string;
  heartbeatIntervalSeconds: number;
}

export function agentHome(): string {
  return process.env.DEVPROOF_HOME ?? path.join(homedir(), '.devproof');
}

export function configPath(): string {
  return path.join(agentHome(), 'agent.json');
}

export function historyPath(): string {
  return path.join(agentHome(), 'history.jsonl');
}

/** The credential file is written 0600: only the user who paired can read it. */
export async function saveConfig(config: AgentConfig): Promise<void> {
  await mkdir(agentHome(), { recursive: true, mode: 0o700 });
  await writeFile(configPath(), JSON.stringify(config, null, 2), { mode: 0o600 });
  await chmod(configPath(), 0o600);
}

export async function loadConfig(): Promise<AgentConfig> {
  try {
    const raw = await readFile(configPath(), 'utf8');
    return JSON.parse(raw) as AgentConfig;
  } catch {
    throw new Error(`this machine is not paired yet (no ${configPath()}). Run: devproof-agent pair --server <url> --code <code>`);
  }
}

export interface HistoryEntry {
  at: string;
  jobId: string | null;
  type: string;
  outcome: 'COMPLETED' | 'FAILED' | 'BLOCKED' | 'IDLE';
  detail: string;
  durationMs: number;
}

export async function appendHistory(entry: HistoryEntry): Promise<void> {
  await mkdir(agentHome(), { recursive: true, mode: 0o700 });
  await writeFile(historyPath(), `${JSON.stringify(entry)}\n`, { flag: 'a', mode: 0o600 });
}

export async function readHistory(limit = 20): Promise<HistoryEntry[]> {
  try {
    const raw = await readFile(historyPath(), 'utf8');
    return raw
      .split('\n')
      .filter(Boolean)
      .slice(-limit)
      .map((line) => JSON.parse(line) as HistoryEntry);
  } catch {
    return [];
  }
}

/** Never print a credential, even by accident. */
export function redactToken(token: string): string {
  if (token.length <= 8) return '***';
  return `${token.slice(0, 4)}...${token.slice(-2)}`;
}
