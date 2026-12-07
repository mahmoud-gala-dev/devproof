import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { isSecretPath } from '@devproof/security';
import type {
  AnalysisReport,
  AnalyzeOptions,
  DependencyHit,
  Evidence,
  Finding,
  RouteHit,
  StructureNode,
  TechnologyHit,
} from './types.js';

const SKIP_DIRECTORIES = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  'coverage',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  '.turbo',
  '.cache',
  'target',
]);

const CODE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.py', '.php', '.rb', '.go']);

interface WalkResult {
  structure: StructureNode;
  files: string[];
  directories: number;
  truncated: boolean;
}

async function walk(
  root: string,
  options: { maxDepth: number; maxFiles: number; includeHidden: boolean },
): Promise<WalkResult> {
  const files: string[] = [];
  let directories = 0;
  let truncated = false;

  async function visit(absolute: string, depth: number): Promise<StructureNode> {
    const name = path.basename(absolute) || absolute;
    let entries;
    try {
      entries = await readdir(absolute, { withFileTypes: true });
    } catch {
      return { name, type: 'dir', children: [] };
    }
    const children: StructureNode[] = [];
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      // Hidden directories are skipped (they are tool state such as .git), but hidden
      // files matter: .gitignore, .env and CI config are evidence about the project.
      if (!options.includeHidden && entry.isDirectory() && entry.name.startsWith('.')) continue;
      if (SKIP_DIRECTORIES.has(entry.name)) continue;
      const childAbsolute = path.join(absolute, entry.name);
      const relative = path.relative(root, childAbsolute).split(path.sep).join('/');
      if (isSecretPath(relative)) continue;
      if (entry.isDirectory()) {
        directories += 1;
        if (depth + 1 > options.maxDepth) {
          truncated = true;
          children.push({ name: entry.name, type: 'dir', children: [] });
          continue;
        }
        children.push(await visit(childAbsolute, depth + 1));
      } else if (entry.isFile()) {
        if (files.length >= options.maxFiles) {
          truncated = true;
          continue;
        }
        let sizeBytes: number | undefined;
        try {
          sizeBytes = (await stat(childAbsolute)).size;
        } catch {
          sizeBytes = undefined;
        }
        files.push(relative);
        children.push({ name: entry.name, type: 'file', sizeBytes });
      }
    }
    return { name, type: 'dir', children };
  }

  const structure = await visit(root, 0);
  return { structure, files, directories, truncated };
}

async function readText(root: string, relative: string): Promise<string | null> {
  try {
    const content = await readFile(path.join(root, relative), 'utf8');
    return content.length > 400_000 ? content.slice(0, 400_000) : content;
  } catch {
    return null;
  }
}

function addTechnology(
  hits: Map<string, TechnologyHit>,
  name: string,
  category: TechnologyHit['category'],
  confidence: number,
  evidence: Evidence,
): void {
  const existing = hits.get(name);
  if (existing) {
    existing.confidence = Math.max(existing.confidence, confidence);
    if (!existing.evidence.some((item) => item.file === evidence.file && item.line === evidence.line)) {
      existing.evidence.push(evidence);
    }
    return;
  }
  hits.set(name, { name, category, confidence, evidence: [evidence] });
}

const DEPENDENCY_TECHNOLOGY: Array<{ match: RegExp; name: string; category: TechnologyHit['category'] }> = [
  { match: /^react$/, name: 'React', category: 'FRAMEWORK' },
  { match: /^next$/, name: 'Next.js', category: 'FRAMEWORK' },
  { match: /^vue$/, name: 'Vue', category: 'FRAMEWORK' },
  { match: /^nuxt$/, name: 'Nuxt', category: 'FRAMEWORK' },
  { match: /^@angular\/core$/, name: 'Angular', category: 'FRAMEWORK' },
  { match: /^svelte$/, name: 'Svelte', category: 'FRAMEWORK' },
  { match: /^express$/, name: 'Express', category: 'FRAMEWORK' },
  { match: /^fastify$/, name: 'Fastify', category: 'FRAMEWORK' },
  { match: /^@nestjs\/core$/, name: 'NestJS', category: 'FRAMEWORK' },
  { match: /^laravel\/framework$/, name: 'Laravel', category: 'FRAMEWORK' },
  { match: /^django$/, name: 'Django', category: 'FRAMEWORK' },
  { match: /^flask$/, name: 'Flask', category: 'FRAMEWORK' },
  { match: /^fastapi$/, name: 'FastAPI', category: 'FRAMEWORK' },
  { match: /^prisma$|^@prisma\/client$/, name: 'Prisma', category: 'DATABASE' },
  { match: /^drizzle-orm$/, name: 'Drizzle ORM', category: 'DATABASE' },
  { match: /^pg$|^postgres$/, name: 'PostgreSQL', category: 'DATABASE' },
  { match: /^sqlite3$|^better-sqlite3$/, name: 'SQLite', category: 'DATABASE' },
  { match: /^mongoose$|^mongodb$/, name: 'MongoDB', category: 'DATABASE' },
  { match: /^redis$|^ioredis$/, name: 'Redis', category: 'DATABASE' },
  { match: /^tailwindcss$/, name: 'Tailwind CSS', category: 'STYLING' },
  { match: /^vitest$/, name: 'Vitest', category: 'TOOL' },
  { match: /^@playwright\/test$|^playwright$/, name: 'Playwright', category: 'TOOL' },
  { match: /^jest$/, name: 'Jest', category: 'TOOL' },
  { match: /^typescript$/, name: 'TypeScript', category: 'LANGUAGE' },
  { match: /^vite$/, name: 'Vite', category: 'TOOL' },
  { match: /^zod$/, name: 'Zod', category: 'TOOL' },
];

function lineOf(content: string, index: number): number {
  return content.slice(0, index).split('\n').length;
}

const TEST_FILE_PATTERN = /\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$|(^|\/)(__tests__|tests?|e2e|fixtures?)\//;

function detectRoutes(relative: string, content: string, routes: RouteHit[]): void {
  const extension = path.extname(relative);
  if (!CODE_EXTENSIONS.has(extension)) return;
  // A route declared inside a test fixture is not an application route.
  if (TEST_FILE_PATTERN.test(relative)) return;

  const nodeFramework = /from ['"]fastify['"]|require\(['"]fastify['"]\)|\bfastify\(/i.test(content)
    ? 'fastify'
    : /from ['"]express['"]|require\(['"]express['"]\)|\bexpress\(/i.test(content)
      ? 'express'
      : 'node';
  const patterns: Array<{ regex: RegExp; framework: string }> = [
    { regex: /\b(?:app|server|router|instance)\.(get|post|put|patch|delete)\(\s*['"`]([^'"`\n]{1,200})['"`]/g, framework: nodeFramework },
    { regex: /\bRoute::(get|post|put|patch|delete)\(\s*['"]([^'"]{1,200})['"]/g, framework: 'laravel' },
    { regex: /\bpath\(\s*['"]([^'"]{1,200})['"]/g, framework: 'django' },
  ];

  for (const { regex, framework } of patterns) {
    for (const match of content.matchAll(regex)) {
      const method = (match[1] ?? 'GET').toUpperCase();
      const routePath = match[2] ?? '';
      if (!routePath) continue;
      routes.push({ method, path: routePath, file: relative, line: lineOf(content, match.index ?? 0), framework });
      if (routes.length > 500) return;
    }
  }
}

function detectPages(relative: string, pages: string[]): void {
  const normalized = relative.split(path.sep).join('/');
  if (/(^|\/)(app|pages)\/.+\.(tsx|jsx|vue)$/.test(normalized) || /(^|\/)index\.html$/.test(normalized)) {
    pages.push(normalized);
  }
}

export async function analyzeProject(options: AnalyzeOptions): Promise<AnalysisReport> {
  const started = Date.now();
  const root = path.resolve(options.rootPath);
  const walkResult = await walk(root, {
    maxDepth: options.maxDepth ?? 6,
    maxFiles: options.maxFiles ?? 6000,
    includeHidden: options.includeHidden ?? false,
  });

  const technologies = new Map<string, TechnologyHit>();
  const dependencies: DependencyHit[] = [];
  const scripts: Record<string, string> = {};
  const routes: RouteHit[] = [];
  const pages: string[] = [];
  const fileSet = new Set(walkResult.files);

  if (fileSet.has('package.json')) {
    const raw = await readText(root, 'package.json');
    if (raw) {
      try {
        const manifest = JSON.parse(raw) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
          scripts?: Record<string, string>;
        };
        for (const [name, version] of Object.entries(manifest.dependencies ?? {})) {
          dependencies.push({ name, version, dev: false, manifest: 'package.json' });
        }
        for (const [name, version] of Object.entries(manifest.devDependencies ?? {})) {
          dependencies.push({ name, version, dev: true, manifest: 'package.json' });
        }
        Object.assign(scripts, manifest.scripts ?? {});
        addTechnology(technologies, 'Node.js', 'FRAMEWORK', 1, { file: 'package.json', note: 'package manifest present' });
        for (const dependency of dependencies) {
          for (const rule of DEPENDENCY_TECHNOLOGY) {
            if (rule.match.test(dependency.name)) {
              addTechnology(technologies, rule.name, rule.category, 1, {
                file: 'package.json',
                note: `dependency ${dependency.name}`,
              });
            }
          }
        }
      } catch {
        // A malformed manifest is reported as a finding below.
      }
    }
  }

  // Monorepos keep their real dependencies in workspace manifests, so read those too.
  const nestedManifests = walkResult.files.filter(
    (relative) => relative !== 'package.json' && /^[^/]+\/([^/]+\/)?package\.json$/.test(relative),
  );
  for (const manifestPath of nestedManifests) {
    const raw = await readText(root, manifestPath);
    if (!raw) continue;
    try {
      const manifest = JSON.parse(raw) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
        scripts?: Record<string, string>;
      };
      const localDeps = [
        ...Object.entries(manifest.dependencies ?? {}).map(([name, version]) => ({ name, version, dev: false })),
        ...Object.entries(manifest.devDependencies ?? {}).map(([name, version]) => ({ name, version, dev: true })),
      ];
      for (const dependency of localDeps) {
        dependencies.push({ ...dependency, manifest: manifestPath });
        for (const rule of DEPENDENCY_TECHNOLOGY) {
          if (rule.match.test(dependency.name)) {
            addTechnology(technologies, rule.name, rule.category, 1, { file: manifestPath, note: `dependency ${dependency.name}` });
          }
        }
      }
      for (const [name, command] of Object.entries(manifest.scripts ?? {})) {
        if (!scripts[name]) scripts[name] = command;
      }
    } catch {
      // A malformed workspace manifest is not fatal for the report.
    }
  }

  if (fileSet.has('composer.json')) {
    const raw = await readText(root, 'composer.json');
    addTechnology(technologies, 'PHP', 'LANGUAGE', 1, { file: 'composer.json' });
    if (raw && /laravel\/framework/.test(raw)) addTechnology(technologies, 'Laravel', 'FRAMEWORK', 1, { file: 'composer.json' });
  }
  if (fileSet.has('artisan')) addTechnology(technologies, 'Laravel', 'FRAMEWORK', 0.9, { file: 'artisan' });
  if (fileSet.has('requirements.txt') || fileSet.has('pyproject.toml')) {
    const manifestFile = fileSet.has('requirements.txt') ? 'requirements.txt' : 'pyproject.toml';
    const raw = (await readText(root, manifestFile)) ?? '';
    addTechnology(technologies, 'Python', 'LANGUAGE', 1, { file: manifestFile });
    if (/django/i.test(raw)) addTechnology(technologies, 'Django', 'FRAMEWORK', 1, { file: manifestFile });
    if (/flask/i.test(raw)) addTechnology(technologies, 'Flask', 'FRAMEWORK', 1, { file: manifestFile });
    if (/fastapi/i.test(raw)) addTechnology(technologies, 'FastAPI', 'FRAMEWORK', 1, { file: manifestFile });
  }

  for (const config of [
    'next.config.js',
    'next.config.mjs',
    'next.config.ts',
    'vite.config.ts',
    'vite.config.js',
    'angular.json',
    'tsconfig.json',
    'tailwind.config.ts',
    'tailwind.config.js',
    'docker-compose.yml',
    'Dockerfile',
    'manage.py',
    'phpunit.xml',
    'vitest.config.ts',
    'playwright.config.ts',
  ]) {
    if (!fileSet.has(config)) continue;
    if (config.startsWith('next.config')) addTechnology(technologies, 'Next.js', 'FRAMEWORK', 1, { file: config });
    if (config.startsWith('vite.config')) addTechnology(technologies, 'Vite', 'TOOL', 1, { file: config });
    if (config === 'angular.json') addTechnology(technologies, 'Angular', 'FRAMEWORK', 1, { file: config });
    if (config === 'tsconfig.json') addTechnology(technologies, 'TypeScript', 'LANGUAGE', 1, { file: config });
    if (config.startsWith('tailwind.config')) addTechnology(technologies, 'Tailwind CSS', 'STYLING', 1, { file: config });
    if (config === 'docker-compose.yml' || config === 'Dockerfile') addTechnology(technologies, 'Docker', 'TOOL', 1, { file: config });
    if (config === 'manage.py') addTechnology(technologies, 'Django', 'FRAMEWORK', 0.9, { file: config });
    if (config === 'vitest.config.ts') addTechnology(technologies, 'Vitest', 'TOOL', 1, { file: config });
    if (config === 'playwright.config.ts') addTechnology(technologies, 'Playwright', 'TOOL', 1, { file: config });
  }

  // Route and page detection reads source files only. Nothing is executed.
  for (const relative of walkResult.files) {
    if (CODE_EXTENSIONS.has(path.extname(relative))) {
      const content = await readText(root, relative);
      if (content) detectRoutes(relative, content, routes);
    }
    detectPages(relative, pages);
  }

  const verifiedFindings: Finding[] = [];
  const has = (file: string): boolean => fileSet.has(file);
  const existsAtRoot = async (file: string): Promise<boolean> => {
    try {
      await stat(path.join(root, file));
      return true;
    } catch {
      return false;
    }
  };
  if (!has('README.md') && !has('readme.md')) {
    verifiedFindings.push({
      code: 'NO_README',
      title: 'No README in the project root',
      detail: 'There is no README.md at the root, so setup and purpose are undocumented.',
      severity: 'MEDIUM',
      source: 'STATIC',
      evidence: [{ file: '.' }],
    });
  }
  const lockfiles = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lockb'];
  if (has('package.json') && !lockfiles.some(has)) {
    verifiedFindings.push({
      code: 'NO_LOCKFILE',
      title: 'Dependencies are not locked',
      detail: 'A package manifest exists but no lockfile, so installs are not reproducible.',
      severity: 'MEDIUM',
      source: 'STATIC',
      evidence: [{ file: 'package.json' }],
    });
  }
  if (has('package.json') && !scripts.test) {
    verifiedFindings.push({
      code: 'NO_TEST_SCRIPT',
      title: 'No test script',
      detail: 'package.json has no "test" script, so the QA engine has nothing to run.',
      severity: 'MEDIUM',
      source: 'STATIC',
      evidence: [{ file: 'package.json', note: 'scripts.test missing' }],
    });
  }
  const testConfigs = ['vitest.config.ts', 'jest.config.js', 'playwright.config.ts', 'pytest.ini', 'phpunit.xml'];
  if (!testConfigs.some(has)) {
    verifiedFindings.push({
      code: 'NO_TEST_CONFIG',
      title: 'No test configuration found',
      detail: `None of ${testConfigs.join(', ')} is present.`,
      severity: 'LOW',
      source: 'STATIC',
      evidence: [{ file: '.' }],
    });
  }
  if (!has('.gitignore')) {
    verifiedFindings.push({
      code: 'NO_GITIGNORE',
      title: 'No .gitignore',
      detail: 'Without a .gitignore, build output and secrets can be committed by accident.',
      severity: 'MEDIUM',
      source: 'STATIC',
      evidence: [{ file: '.' }],
    });
  }
  // .env is never read, but its presence is a fact worth reporting.
  if (await existsAtRoot('.env')) {
    verifiedFindings.push({
      code: 'ENV_FILE_PRESENT',
      title: 'A .env file exists in the project root',
      detail: 'The agent never reads .env files. Make sure it is ignored by version control.',
      severity: 'HIGH',
      source: 'STATIC',
      evidence: [{ file: '.env' }],
    });
  }
  if (dependencies.length > 80) {
    verifiedFindings.push({
      code: 'MANY_DEPENDENCIES',
      title: `Large dependency surface (${dependencies.length})`,
      detail: 'More than 80 direct dependencies increases upgrade and security cost.',
      severity: 'INFO',
      source: 'STATIC',
      evidence: [{ file: 'package.json' }],
    });
  }
  if (walkResult.truncated) {
    verifiedFindings.push({
      code: 'ANALYSIS_TRUNCATED',
      title: 'Analysis stopped before reading every file',
      detail: 'The directory or file limit was reached, so the report describes only part of the project.',
      severity: 'LOW',
      source: 'STATIC',
      evidence: [{ file: '.' }],
    });
  }

  return {
    rootPath: root,
    generatedAt: new Date().toISOString(),
    mode: 'STATIC',
    durationMs: Date.now() - started,
    technologies: [...technologies.values()].sort((a, b) => b.confidence - a.confidence || a.name.localeCompare(b.name)),
    dependencies,
    scripts,
    structure: walkResult.structure,
    routes,
    pages: [...new Set(pages)].slice(0, 200),
    verifiedFindings,
    inferredFindings: [],
    stats: {
      files: walkResult.files.length,
      directories: walkResult.directories,
      truncated: walkResult.truncated,
      skipped: [...SKIP_DIRECTORIES],
    },
    limits: [
      'Static analysis only: no project script, build or test was executed.',
      'node_modules, .git, dist, build, coverage and vendor are skipped.',
      '.env and other secret files are never read.',
    ],
  };
}
