import { readFile, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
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

/**
 * Driver's stylesheet. A page with no build step has nowhere to put a separate
 * .css file, and without these rules the overlay has no z-index and covers the
 * popover's own buttons, so the sheet travels inside the bundle.
 */
const requireFromPlayer = createRequire(path.resolve('../../packages/tour-player/package.json'));
const driverCss = await readFile(requireFromPlayer.resolve('driver.js/dist/driver.css'), 'utf8');

const injector = `
;(function () {
  if (typeof document === 'undefined') return;
  var id = 'devproof-tour-styles';
  if (document.getElementById(id)) return;
  var style = document.createElement('style');
  style.id = id;
  style.textContent = ${JSON.stringify(driverCss)};
  (document.head || document.documentElement).appendChild(style);
})();
`;

await writeFile(outfile, (await readFile(outfile, 'utf8')) + injector);

const bytes = await readFile(outfile);
const gzipped = gzipSync(bytes).byteLength;
const limit = 200 * 1024;
console.log(JSON.stringify({ outfile, bytes: (await stat(outfile)).size, gzipBytes: gzipped, limit, ok: gzipped < limit }));
if (gzipped >= limit) {
  console.error(`The script-tag bundle is ${gzipped} bytes gzipped, over the ${limit} byte budget.`);
  process.exit(1);
}
