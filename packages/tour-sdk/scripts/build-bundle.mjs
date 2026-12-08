import { readFile, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const outfile = 'dist/tour.global.js';

await build({
  entryPoints: ['src/global.ts'],
  outfile,
  bundle: true,
  format: 'iife',
  globalName: 'DevProofToursBundle',
  target: ['chrome110', 'firefox110', 'safari16'],
  minify: true,
  legalComments: 'none',
  logLevel: 'silent',
});

const bytes = await readFile(outfile);
const gzipped = gzipSync(bytes).byteLength;
const limit = 200 * 1024;
console.log(JSON.stringify({ outfile, bytes: (await stat(outfile)).size, gzipBytes: gzipped, limit, ok: gzipped < limit }));
if (gzipped >= limit) {
  console.error(`The script-tag bundle is ${gzipped} bytes gzipped, over the ${limit} byte budget.`);
  process.exit(1);
}
