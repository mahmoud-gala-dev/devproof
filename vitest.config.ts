import path from 'node:path';
import { defineConfig } from 'vitest/config';

const pkg = (name: string) => path.resolve(__dirname, 'packages', name, 'src', 'index.ts');

export default defineConfig({
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'apps/api-server/test/**/*.test.ts',
      'apps/client-portal/test/**/*.test.tsx',
      'apps/dashboard/test/**/*.test.tsx',
    ],
    // The dashboard's component tests need a DOM; everything else runs in node.
    environmentMatchGlobs: [['apps/dashboard/test/**', 'jsdom']],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    pool: 'forks',
    reporters: ['default'],
  },
  resolve: {
    alias: {
      '@devproof/shared-types': pkg('shared-types'),
      '@devproof/shared-validation': pkg('shared-validation'),
      '@devproof/database': pkg('database'),
      '@devproof/security': pkg('security'),
      '@devproof/logging': pkg('logging'),
      '@devproof/authentication': pkg('authentication'),
      '@devproof/project-manager': pkg('project-manager'),
      '@devproof/job-engine': pkg('job-engine'),
      '@devproof/storage': pkg('storage'),
      '@devproof/qa-engine': pkg('qa-engine'),
      '@devproof/demo-studio': pkg('demo-studio'),
      '@devproof/documentation': pkg('documentation'),
      '@devproof/reporting': pkg('reporting'),
      '@devproof/approvals': pkg('approvals'),
      '@devproof/cloud': pkg('cloud'),
      '@devproof/sync': pkg('sync'),
      '@devproof/portal': pkg('portal'),
      '@devproof/ai': pkg('ai'),
      '@devproof/project-analyzer': pkg('project-analyzer'),
      '@devproof/tour-core/editor': path.resolve(__dirname, 'packages', 'tour-core', 'src', 'editor.ts'),
      '@devproof/tour-core/player': path.resolve(__dirname, 'packages', 'tour-core', 'src', 'player.ts'),
      '@devproof/tour-core': pkg('tour-core'),
      '@devproof/tour-manager': pkg('tour-manager'),
      '@devproof/tour-player': pkg('tour-player'),
      '@devproof/tour-scanner': pkg('tour-scanner'),
      '@devproof/tour-generator': pkg('tour-generator'),
    },
  },
});
