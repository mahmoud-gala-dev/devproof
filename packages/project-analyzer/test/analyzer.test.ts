import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeProject } from '../src/index.js';

async function fixture(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'devproof-analysis-'));
  await writeFile(
    path.join(root, 'package.json'),
    JSON.stringify(
      {
        name: 'shop',
        dependencies: { react: '^18.3.1', fastify: '^5.2.0', 'drizzle-orm': '^0.38.3' },
        devDependencies: { vitest: '^2.1.9', typescript: '^5.7.2' },
        scripts: { test: 'vitest run', build: 'tsc -b', preinstall: 'node -e "require(\'fs\').writeFileSync(\'PWNED\',\'x\')"' },
      },
      null,
      2,
    ),
  );
  await writeFile(path.join(root, 'tsconfig.json'), '{"compilerOptions":{"strict":true}}');
  await writeFile(path.join(root, 'vitest.config.ts'), 'export default {};');
  await writeFile(path.join(root, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n');
  await writeFile(path.join(root, 'README.md'), '# shop\n');
  await writeFile(path.join(root, '.gitignore'), 'node_modules\n.env\n');
  await writeFile(path.join(root, '.env'), 'DATABASE_PASSWORD=super-secret-value\n');
  await mkdir(path.join(root, 'src'), { recursive: true });
  await mkdir(path.join(root, 'pages'), { recursive: true });
  await mkdir(path.join(root, 'node_modules', 'junk'), { recursive: true });
  await writeFile(path.join(root, 'node_modules', 'junk', 'index.js'), 'module.exports = 1;\n');
  await writeFile(
    path.join(root, 'src', 'server.ts'),
    ['import Fastify from "fastify";', 'const app = Fastify();', "app.get('/api/health', async () => ({ ok: true }));", "app.post('/api/cart', async () => ({}));", 'export default app;', ''].join('\n'),
  );
  await writeFile(path.join(root, 'pages', 'index.tsx'), 'export default function Page() { return null; }\n');
  return root;
}

describe('static project analysis', () => {
  it('detects the stack from manifests and config files', async () => {
    const root = await fixture();
    const report = await analyzeProject({ rootPath: root });
    const names = report.technologies.map((item) => item.name);
    expect(names).toContain('React');
    expect(names).toContain('Fastify');
    expect(names).toContain('Drizzle ORM');
    expect(names).toContain('TypeScript');
    expect(names).toContain('Vitest');
    expect(report.mode).toBe('STATIC');
    expect(report.inferredFindings).toEqual([]);
  });

  it('finds routes with file and line evidence', async () => {
    const root = await fixture();
    const report = await analyzeProject({ rootPath: root });
    const health = report.routes.find((route) => route.path === '/api/health');
    expect(health).toMatchObject({ method: 'GET', file: 'src/server.ts', line: 3, framework: 'fastify' });
    expect(report.routes.some((route) => route.method === 'POST' && route.path === '/api/cart')).toBe(true);
  });

  it('lists pages and skips node_modules', async () => {
    const root = await fixture();
    const report = await analyzeProject({ rootPath: root });
    expect(report.pages).toContain('pages/index.tsx');
    expect(report.stats.skipped).toContain('node_modules');
    const structureNames = (report.structure.children ?? []).map((child) => child.name);
    expect(structureNames).not.toContain('node_modules');
    expect(structureNames).toContain('src');
  });

  it('reports only the issues the evidence supports', async () => {
    const root = await fixture();
    const report = await analyzeProject({ rootPath: root });
    const codes = report.verifiedFindings.map((finding) => finding.code);
    expect(codes).toContain('ENV_FILE_PRESENT');
    expect(codes).not.toContain('NO_README');
    expect(codes).not.toContain('NO_LOCKFILE');
    expect(codes).not.toContain('NO_TEST_SCRIPT');
    expect(codes).not.toContain('NO_GITIGNORE');
    expect(report.verifiedFindings.every((finding) => finding.source === 'STATIC')).toBe(true);
  });

  it('never reads or leaks the contents of a .env file', async () => {
    const root = await fixture();
    const report = await analyzeProject({ rootPath: root });
    expect(JSON.stringify(report)).not.toContain('super-secret-value');
  });

  it('never executes project scripts, including a preinstall hook', async () => {
    const root = await fixture();
    await analyzeProject({ rootPath: root });
    const pwned = await readFile(path.join(root, 'PWNED'), 'utf8').catch(() => null);
    expect(pwned).toBeNull();
    const source = await readFile(path.join(import.meta.dirname, '..', 'src', 'analyze.ts'), 'utf8');
    expect(source).not.toMatch(/child_process|spawn\(|exec\(|execSync|fork\(/);
  });

  it('does not modify the project while analyzing it', async () => {
    const root = await fixture();
    const before = await readFile(path.join(root, 'package.json'), 'utf8');
    await analyzeProject({ rootPath: root });
    const after = await readFile(path.join(root, 'package.json'), 'utf8');
    expect(after).toBe(before);
  });
});
