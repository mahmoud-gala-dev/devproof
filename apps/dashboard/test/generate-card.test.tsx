import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GenerateCard, type GenerationPreviewData } from '../src/components/tour/GenerateCard';

afterEach(cleanup);

const t = (key: string, vars?: Record<string, string | number>): string => {
  if (!vars) return key;
  return Object.entries(vars).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), key);
};

const ready: GenerationPreviewData = {
  ready: true,
  code: null,
  reason: null,
  scan: { scanRunId: 'run-1', baseUrl: 'https://app.example.test', status: 'PASSED', pageCount: 2, elementCount: 7, trimmed: false, pages: [{ path: '/', title: 'Home', elements: 4 }] },
  prompt: { systemCharacters: 900, userCharacters: 2400 },
  provider: { name: 'openai', model: 'gpt-4o-mini', pricingKnown: true },
  estimate: { inputTokens: 825, outputTokens: 600, costUsd: 0.000484, pricingKnown: true, basis: 'priceFor(openai, gpt-4o-mini)' },
};

const blocked: GenerationPreviewData = {
  ...ready,
  ready: false,
  code: 'NOT_CONFIGURED',
  reason: 'AI is switched off or has no key. A draft cannot be generated until one is saved; nothing will be charged.',
  provider: null,
  estimate: { inputTokens: 0, outputTokens: 0, costUsd: null, pricingKnown: false, basis: 'nothing to price yet' },
};

function renderCard(overrides: Partial<Parameters<typeof GenerateCard>[0]> = {}) {
  return render(
    <GenerateCard
      kinds={['EXECUTIVE', 'CUSTOMER']}
      kind="CUSTOMER"
      locale="en"
      preview={ready}
      loading={false}
      generating={false}
      outcome={null}
      onKind={() => undefined}
      onLocale={() => undefined}
      onGenerate={() => undefined}
      t={t}
      {...overrides}
    />,
  );
}

describe('the generate panel', () => {
  it('shows the scan it would send and the estimated cost before the button is usable', () => {
    renderCard();
    expect(screen.getByTestId('generate-preview').textContent).toContain('2');
    expect(screen.getByTestId('generate-provider').textContent).toContain('gpt-4o-mini');
    expect(screen.getByTestId('generate-estimate').textContent).toContain('$0.000484');
    expect((screen.getByTestId('generate-button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('disables generation and says why when AI is off', () => {
    renderCard({ preview: blocked });
    expect((screen.getByTestId('generate-button') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('generate-not-ready').textContent).toContain('no key');
    expect(screen.getByTestId('generate-estimate').textContent).toContain('tours.generate.pricingUnknown');
  });

  it('reports the dropped steps and the steps without Arabic after a run', () => {
    renderCard({
      outcome: {
        status: 'COMPLETED',
        summary: 'Drafted 3 step(s) into version 2',
        result: {
          versionNumber: 2,
          steps: 3,
          costUsd: 0.000045,
          dropped: [{ position: 4, selector: '#invented', reason: 'DROPPED_SELECTOR' }],
          missingArabic: [2],
        },
      },
    });
    expect(screen.getByTestId('generate-outcome').textContent).toContain('COMPLETED');
    expect(screen.getByTestId('generate-dropped').textContent).toContain('#invented');
    expect(screen.getByTestId('generate-missing-arabic').textContent).toContain('2');
  });

  it('reports a blocked run instead of pretending it drafted something', () => {
    renderCard({ outcome: { status: 'BLOCKED', summary: 'AI is switched off or has no key.', result: { code: 'NOT_CONFIGURED' } } });
    expect(screen.getByTestId('generate-outcome').textContent).toContain('BLOCKED');
    expect(screen.queryByTestId('generate-dropped')).toBeNull();
  });

  it('lets the framing be changed', () => {
    let picked = '';
    renderCard({ onKind: (kind) => { picked = kind; } });
    fireEvent.change(screen.getByTestId('generate-kind'), { target: { value: 'EXECUTIVE' } });
    expect(picked).toBe('EXECUTIVE');
  });
});
