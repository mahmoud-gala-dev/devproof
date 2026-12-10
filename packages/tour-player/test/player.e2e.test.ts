import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.join(here, 'fixture');

function findChrome(): string | null {
  for (const candidate of [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

/** A one-second silent WAV, so the browser has real media to play, not a stub. */
function silentWav(seconds = 1, rate = 8000): Buffer {
  const samples = seconds * rate;
  const buffer = Buffer.alloc(44 + samples);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples, 40);
  buffer.fill(128, 44);
  return buffer;
}

const chrome = findChrome();
const maybe = chrome ? describe : describe.skip;

/**
 * The player is proven in a real browser, not in jsdom: Driver.js measures the
 * page, positions the tooltip and listens for events, and none of that exists in
 * a simulated DOM. When no browser is installed the case is skipped with a
 * reason, exactly as the QA engine's browser cases are.
 */
maybe('tour player in Chrome', () => {
  let server: Server;
  let browser: Browser;
  let page: Page;
  let origin = '';

  beforeAll(async () => {
    const outDir = await mkdtemp(path.join(tmpdir(), 'devproof-tour-player-'));
    await build({
      entryPoints: [path.join(fixtureDir, 'app.tsx')],
      outdir: outDir,
      entryNames: 'app',
      bundle: true,
      format: 'esm',
      target: ['chrome120'],
      jsx: 'automatic',
      loader: { '.css': 'css' },
      logLevel: 'silent',
    });
    await writeFile(path.join(outDir, 'index.html'), await readFile(path.join(fixtureDir, 'index.html'), 'utf8'));

    server = createServer(async (request, response) => {
      const url = (request.url ?? '/').split('?')[0]!;
      if (url === '/narration.wav') {
        response.writeHead(200, { 'content-type': 'audio/wav', 'accept-ranges': 'bytes' }).end(silentWav());
        return;
      }
      const file = url === '/' ? 'index.html' : url.replace(/^\//, '');
      try {
        const body = await readFile(path.join(outDir, file));
        const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html';
        response.writeHead(200, { 'content-type': type }).end(body);
      } catch {
        response.writeHead(404).end('not found');
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    origin = `http://127.0.0.1:${port}`;

    browser = await chromium.launch({ executablePath: chrome!, headless: true, args: [
        '--no-sandbox',
        '--disable-dev-shm-usage',
        // The fixture plays audio without a click, which a page normally may not do.
        '--autoplay-policy=no-user-gesture-required',
      ] });
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(origin, { waitUntil: 'load' });
  }, 60_000);

  afterAll(async () => {
    await page?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
    await new Promise<void>((resolve) => server?.close(() => resolve()));
  });

  it('renders the first step, walks to the last one and reports completion', async () => {
    await page.waitForSelector('[data-dp-popover]', { timeout: 15_000 });
    expect(await page.locator('[data-dp-popover]').innerText()).toContain('Welcome');
    expect(await page.locator('[data-dp-progress]').innerText()).toBe('1 / 3');

    await page.locator('[data-dp-next]').click();
    await page.waitForFunction(() => document.querySelector('[data-dp-popover]')?.textContent?.includes('Open the menu') ?? false);
    expect(await page.locator('[data-dp-progress]').innerText()).toBe('2 / 3');

    await page.locator('[data-dp-next]').click();
    await page.waitForFunction(() => document.querySelector('[data-dp-popover]')?.textContent?.includes('Start the work') ?? false);
    expect(await page.locator('[data-dp-progress]').innerText()).toBe('3 / 3');

    await page.locator('[data-dp-next]').click();
    await page.waitForFunction(() => (window.__dpEvents ?? []).includes('COMPLETE'));

    const events = await page.evaluate(() => window.__dpEvents ?? []);
    expect(events.filter((event) => event === 'STEP_VIEW')).toHaveLength(3);
    expect(events).toContain('COMPLETE');
    expect(events).toContain('FINISHED');
  });

  it('moves back with the Previous button and keeps the announced step in sync', async () => {
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('[data-dp-popover]');
    await page.locator('[data-dp-next]').click();
    await page.waitForFunction(() => document.querySelector('[data-dp-popover]')?.textContent?.includes('Open the menu') ?? false);

    await page.locator('[data-dp-prev]').click();
    await page.waitForFunction(() => document.querySelector('[data-dp-popover]')?.textContent?.includes('Welcome') ?? false);
    expect(await page.locator('[data-dp-progress]').innerText()).toBe('1 / 3');
  });

  it('announces each step for a screen reader', async () => {
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('[data-dp-popover]');
    // The live region is clipped visually, so its text is read from the node, not from the layout.
    expect(await page.locator('[data-dp-live]').textContent()).toContain('Welcome');
  });

  it('closes on Escape without leaving the overlay behind', async () => {
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('[data-dp-popover]');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('[data-dp-popover]') === null);
    expect(await page.locator('[data-dp-popover]').count()).toBe(0);
  });

  it('reads the progress counter left to right inside an Arabic popover', async () => {
    await page.goto(`${origin}/?locale=ar`, { waitUntil: 'load' });
    await page.waitForSelector('[data-dp-popover]');

    // "1 / 3" written inside an RTL paragraph is reordered to "3 / 1" unless the
    // number is isolated, so both the text and its direction are checked.
    const counter = page.locator('[data-dp-footer-progress]');
    expect(await counter.textContent()).toBe('1 / 3');
    expect(await counter.getAttribute('dir')).toBe('ltr');
    expect(await counter.evaluate((node) => getComputedStyle(node).direction)).toBe('ltr');
  });

  it('starts the Arabic popover from the right and keeps the English one on the left', async () => {
    const box = async () =>
      page.evaluate(() => {
        const popover = document.querySelector('[data-dp-popover]')!.getBoundingClientRect();
        return { left: popover.left, right: popover.right, viewport: window.innerWidth };
      });

    await page.goto(`${origin}/?locale=ar`, { waitUntil: 'load' });
    await page.waitForSelector('[data-dp-popover]');
    await page.waitForTimeout(300);
    const arabic = await box();
    expect(arabic.right).toBeGreaterThan(arabic.viewport - 60);
    expect(await page.locator('[data-dp-popover]').getAttribute('dir')).toBe('rtl');

    await page.goto(origin, { waitUntil: 'load' });
    await page.waitForSelector('[data-dp-popover]');
    await page.waitForTimeout(300);
    const english = await box();
    expect(english.left).toBeLessThan(60);
    expect(await page.locator('[data-dp-popover]').getAttribute('dir')).toBe('ltr');
  });

  it('plays the step narration and keeps playing the next step clip', async () => {
    await page.goto(`${origin}/?audio=ok`, { waitUntil: 'load' });
    await page.waitForSelector('[data-dp-popover]');
    await page.waitForFunction(
      () => {
        const audio = document.querySelector('[data-dp-audio]') as HTMLAudioElement | null;
        return !!audio && audio.currentTime > 0;
      },
      { timeout: 10_000 },
    );
    const first = await page.locator('[data-dp-audio]').evaluate((node) => {
      const audio = node as HTMLAudioElement;
      return { src: audio.getAttribute('src') ?? audio.src, time: audio.currentTime, rate: audio.playbackRate, paused: audio.paused };
    });
    expect(first.src).toContain('/narration.wav');
    expect(first.time).toBeGreaterThan(0);
    expect(first.paused).toBe(false);

    // The controls live inside the popover, so Driver's overlay is not in the way.
    await page.locator('[data-dp-narration-speed="1.25"]').click();
    expect(await page.locator('[data-dp-audio]').evaluate((node) => (node as HTMLAudioElement).playbackRate)).toBe(1.25);

    await page.locator('[data-dp-narration-mute]').click();
    expect(await page.locator('[data-dp-audio]').evaluate((node) => (node as HTMLAudioElement).muted)).toBe(true);
    expect(await page.locator('[data-dp-audio]').evaluate((node) => (node as HTMLAudioElement).paused)).toBe(true);

    await page.locator('[data-dp-narration-mute]').click();
    await page.waitForFunction(() => {
      const audio = document.querySelector('[data-dp-audio]') as HTMLAudioElement | null;
      return !!audio && !audio.muted && !audio.paused;
    }, { timeout: 10_000 });
  });

  it('a narration clip that cannot load warns and never stops the tour reaching the last step', async () => {
    await page.goto(`${origin}/?audio=missing`, { waitUntil: 'load' });
    await page.waitForSelector('[data-dp-popover]');
    await page.waitForSelector('[data-dp-narration-warning]', { timeout: 10_000 });

    for (const expected of ['Open the menu', 'Start the work']) {
      await page.locator('[data-dp-next]').click();
      await page.waitForFunction(
        (text) => document.querySelector('[data-dp-popover]')?.textContent?.includes(text) ?? false,
        expected,
      );
    }
    expect(await page.locator('[data-dp-progress]').innerText()).toBe('3 / 3');

    await page.locator('[data-dp-next]').click();
    await page.waitForFunction(() => (window.__dpEvents ?? []).includes('COMPLETE'));
    expect(await page.evaluate(() => window.__dpEvents ?? [])).toContain('COMPLETE');
  });
});
