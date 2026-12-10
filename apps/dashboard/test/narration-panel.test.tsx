import { cleanup, fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/lib/i18n';
import { NarrationPanel, type NarrationState } from '../src/components/tour/NarrationPanel';
import { StepInspector } from '../src/components/tour/StepInspector';

afterEach(cleanup);

function render(node: JSX.Element): ReturnType<typeof rtlRender> {
  return rtlRender(<I18nProvider>{node}</I18nProvider>);
}

const recorded: NarrationState = { stale: false, artifactId: 'art-1', voice: 'alloy', createdAt: '2026-12-07T10:00:00Z' };

function panel(overrides: Partial<React.ComponentProps<typeof NarrationPanel>> = {}) {
  const handlers = { onGenerate: vi.fn(), onPreview: vi.fn() };
  const view = render(
    <NarrationPanel script="Welcome to the app" locale="en" narration={recorded} dirty={false} busy={false} message={null} {...handlers} {...overrides} />,
  );
  return { ...handlers, view };
}

describe('the narration panel', () => {
  it('shows recorded audio as ready and lets it be played or regenerated', () => {
    const { onPreview, onGenerate } = panel();
    expect(screen.getByTestId('narration-panel').dataset.state).toBe('ready');
    fireEvent.click(screen.getByTestId('narration-preview'));
    fireEvent.click(screen.getByTestId('narration-generate'));
    expect(onPreview).toHaveBeenCalledTimes(1);
    expect(onGenerate).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('narration-generate').textContent).toContain('Generate again');
  });

  it('marks audio recorded from an older script as out of date and says what to do', () => {
    panel({ narration: { ...recorded, stale: true } });
    expect(screen.getByTestId('narration-panel').dataset.state).toBe('stale');
    expect(screen.getByTestId('narration-hint-stale')).toBeTruthy();
  });

  it('cannot generate while the draft has unsaved edits, and explains why', () => {
    const { onGenerate } = panel({ dirty: true });
    const button = screen.getByTestId('narration-generate') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(onGenerate).not.toHaveBeenCalled();
    expect(screen.getByTestId('narration-hint-dirty')).toBeTruthy();
  });

  it('asks for a script when the step has none, and disables both actions', () => {
    panel({ script: '   ', narration: null });
    expect(screen.getByTestId('narration-panel').dataset.state).toBe('empty');
    expect((screen.getByTestId('narration-generate') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('narration-preview') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('narration-hint-empty')).toBeTruthy();
  });

  it('shows the server answer, including a server with no speech key', () => {
    panel({ message: 'Narration is not enabled on this server yet (no speech key), so nothing was recorded.' });
    expect(screen.getByTestId('narration-message').textContent).toContain('not enabled');
  });
});

describe('the inspector narration script', () => {
  it('edits the script for the locale being written and leaves the other one alone', () => {
    const step = {
      position: 1,
      kind: 'EXPLAIN' as const,
      route: '/',
      selector: { primary: '#a', fallbacks: [] },
      title: { en: 'A', ar: 'أ' },
      description: { en: 'A', ar: 'أ' },
      narrationScript: { en: 'Say this', ar: 'قول ده' },
    };
    const onChange = vi.fn();
    render(<StepInspector step={step} locale="en" onLocaleChange={() => undefined} onChange={onChange} />);

    const field = screen.getByTestId('inspector-narration-script') as HTMLTextAreaElement;
    expect(field.value).toBe('Say this');
    fireEvent.change(field, { target: { value: 'Say that' } });
    expect(onChange).toHaveBeenCalledWith({ narrationScript: { en: 'Say that', ar: 'قول ده' } });
  });
});
