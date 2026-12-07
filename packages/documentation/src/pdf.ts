import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

export interface PdfResult {
  status: 'RENDERED' | 'BLOCKED';
  path: string | null;
  bytes: number;
  reason?: string;
}

/** Render an HTML document to PDF with the local Chrome. No PDF library is invented. */
export async function htmlToPdf(html: string, outputPath: string): Promise<PdfResult> {
  const executablePath = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium'].find(
    (candidate) => candidate && existsSync(candidate),
  );
  if (!executablePath) return { status: 'BLOCKED', path: null, bytes: 0, reason: 'no Chrome or Chromium binary on this machine' };
  await mkdir(path.dirname(outputPath), { recursive: true });
  let browser;
  try {
    browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
  } catch (error) {
    return { status: 'BLOCKED', path: null, bytes: 0, reason: `browser failed to launch: ${error instanceof Error ? error.message : String(error)}` };
  }
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const buffer = await page.pdf({ path: outputPath, format: 'A4', printBackground: true, margin: { top: '18mm', bottom: '18mm', left: '16mm', right: '16mm' } });
    const { statSync } = await import('node:fs');
    return { status: 'RENDERED', path: outputPath, bytes: statSync(outputPath).size || buffer.byteLength };
  } finally {
    await browser.close();
  }
}
