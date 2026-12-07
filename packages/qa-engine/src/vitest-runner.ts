import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TestCaseResult, TestRunResult } from './types.js';
import { blockedRun, runStatusFrom } from './types.js';

interface VitestJson {
  numTotalTests?: number;
  testResults?: Array<{
    name?: string;
    assertionResults?: Array<{
      title?: string;
      fullName?: string;
      status?: string;
      duration?: number | null;
      failureMessages?: string[];
    }>;
  }>;
}

export interface VitestRunOptions {
  cwd: string;
  kind?: TestRunResult['kind'];
  timeoutMs?: number;
  /** Optional file filter, e.g. packages/security/test/security.test.ts */
  testPath?: string;
  environment?: Record<string, string>;
}

/**
 * Runs the project's own Vitest installation. We never install a test runner for
 * the project and never edit its config: if Vitest is not installed, the run is
 * BLOCKED with the reason, not silently skipped.
 */
export async function runVitest(options: VitestRunOptions): Promise<TestRunResult> {
  const kind = options.kind ?? 'UNIT';
  const environment = 'local-vitest';
  const vitestBinary = [
    path.join(options.cwd, 'node_modules', 'vitest', 'vitest.mjs'),
    path.join(options.cwd, 'node_modules', '.bin', 'vitest'),
  ].find((candidate) => existsSync(candidate));

  if (!vitestBinary) {
    return blockedRun({ kind, environment, reason: 'Vitest is not installed in this project (no node_modules/vitest)' });
  }

  const outDir = await mkdtemp(path.join(tmpdir(), 'devproof-vitest-'));
  const outputFile = path.join(outDir, 'results.json');
  const args = [vitestBinary, 'run', '--reporter=json', `--outputFile=${outputFile}`];
  if (options.testPath) args.push(options.testPath);

  const startedAt = new Date();
  const exitCode = await new Promise<number>((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: options.cwd,
      env: { ...process.env, CI: 'true', FORCE_COLOR: '0', ...options.environment },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    // Drain both pipes: an undrained pipe fills and blocks the child forever.
    child.stdout?.on('data', () => {});
    child.stderr?.on('data', () => {});
    const timer = setTimeout(() => child.kill('SIGKILL'), options.timeoutMs ?? 300_000);
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve(code ?? 1);
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve(1);
    });
  });
  const endedAt = new Date();

  let parsed: VitestJson | null = null;
  try {
    parsed = JSON.parse(await readFile(outputFile, 'utf8')) as VitestJson;
  } catch {
    parsed = null;
  }

  if (!parsed) {
    return {
      ...blockedRun({
        kind,
        environment,
        reason: `Vitest exited with code ${exitCode} and wrote no JSON report`,
      }),
      startedAt,
      endedAt,
      durationMs: endedAt.getTime() - startedAt.getTime(),
    };
  }

  const results: TestCaseResult[] = [];
  for (const file of parsed.testResults ?? []) {
    for (const assertion of file.assertionResults ?? []) {
      const rawStatus = assertion.status ?? 'pending';
      const executed = rawStatus === 'passed' || rawStatus === 'failed';
      const status: TestCaseResult['status'] =
        rawStatus === 'passed' ? 'PASSED' : rawStatus === 'failed' ? 'FAILED' : rawStatus === 'skipped' ? 'SKIPPED' : 'NOT_RUN';
      results.push({
        name: assertion.fullName ?? assertion.title ?? 'unnamed test',
        suite: file.name ?? 'unknown file',
        status,
        durationMs: assertion.duration ?? null,
        errorMessage: assertion.failureMessages?.length ? assertion.failureMessages.join('\n').slice(0, 4000) : null,
        executed,
      });
    }
  }

  if (results.length === 0) {
    return {
      ...blockedRun({ kind, environment, reason: 'Vitest ran but reported no test cases (no matching test files)' }),
      startedAt,
      endedAt,
      durationMs: endedAt.getTime() - startedAt.getTime(),
    };
  }

  return {
    kind,
    status: runStatusFrom(results),
    environment,
    browser: null,
    startedAt,
    endedAt,
    durationMs: endedAt.getTime() - startedAt.getTime(),
    results,
    artifacts: [],
  };
}
