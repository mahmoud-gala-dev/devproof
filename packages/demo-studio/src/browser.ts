import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright-core';

export interface BrowserSession {
  browser: Browser;
}

export function findBrowser(): string | null {
  for (const candidate of [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

export async function launchBrowser(executablePath?: string): Promise<Browser> {
  const path = executablePath ?? findBrowser();
  if (!path) throw new Error('no Chrome or Chromium binary found on this machine (set CHROME_PATH)');
  return chromium.launch({ executablePath: path, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
}
