import { existsSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openScannerPage, scanSite, type ScanResult } from '../src/index.js';

function findChrome(): string | null {
  for (const candidate of [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

const chrome = findChrome();
const maybe = chrome ? describe : describe.skip;

const PAGE = `<!doctype html>
<html><body>
  <h1>Checkout</h1>
  <form>
    <label>Email <input type="email" name="email" /></label>
    <label>Password <input type="password" name="password" value="topsecret-value" /></label>
    <label>Note <input type="text" name="note" data-devproof-redact value="do not record this" /></label>
    <button type="button">Pay</button>
  </form>
</body></html>`;

/**
 * A recorded scan in a real browser. The point of the case is what is *not* in the
 * recording: a password value and a marked field must not survive it.
 */
maybe('recording a scan in Chrome', () => {
  let server: Server;
  let result: ScanResult;

  beforeAll(async () => {
    server = createServer((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/html' }).end(PAGE);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;

    const page = await openScannerPage(chrome!, { width: 1280, height: 800 });
    try {
      result = await scanSite({ baseUrl: origin, page, maxPages: 1, maxDepth: 0, allowLocal: true, recordReplay: true });
    } finally {
      await page.close();
    }
  }, 120_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
  });

  it('records the page with a full snapshot and keeps the scan itself intact', () => {
    expect(result.status).toBe('PASSED');
    expect(result.recording).not.toBeNull();
    const events = result.recording!.events as Array<{ type: number }>;
    expect(events.length).toBeGreaterThan(0);
    // rrweb's FullSnapshot is type 2; without one a player has nothing to draw.
    expect(events.some((event) => event.type === 2)).toBe(true);
    expect(new Date(result.recording!.endedAt).getTime()).toBeGreaterThanOrEqual(new Date(result.recording!.startedAt).getTime());
  });

  it('does not carry the password value or the marked text into the recording', () => {
    const serialized = JSON.stringify(result.recording!.events);
    expect(serialized).not.toContain('topsecret-value');
    expect(serialized).not.toContain('do not record this');
  });

  it('leaves the recording out entirely when the scan was not asked to record', async () => {
    const address = server.address();
    const origin = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
    const page = await openScannerPage(chrome!, { width: 1280, height: 800 });
    try {
      const plain = await scanSite({ baseUrl: origin, page, maxPages: 1, maxDepth: 0, allowLocal: true });
      expect(plain.recording).toBeUndefined();
    } finally {
      await page.close();
    }
  }, 60_000);
});
