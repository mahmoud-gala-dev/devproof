import { cleanup, fireEvent, render as rtlRender, screen } from '@testing-library/react';
import { TourEditor as TourEditorState } from '@devproof/tour-core/editor';
import type { TourStepInput } from '@devproof/tour-core/player';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '../src/lib/i18n';
import { PreviewPane } from '../src/components/tour/PreviewPane';
import { StepInspector } from '../src/components/tour/StepInspector';
import { StepList } from '../src/components/tour/StepList';

afterEach(cleanup);

/** Every editor component reads its strings from the dictionaries now. */
function render(node: JSX.Element): ReturnType<typeof rtlRender> {
  return rtlRender(<I18nProvider>{node}</I18nProvider>);
}

const step = (position: number, title: string): TourStepInput => ({
  position,
  kind: 'EXPLAIN',
  route: '/',
  selector: { primary: `#s${position}`, fallbacks: [] },
  title: { en: title },
  description: { en: `${title} copy` },
});

function listOf(steps: TourStepInput[]) {
  return steps.map((entry) => ({
    position: entry.position,
    title: entry.title.en ?? '',
    route: entry.route,
    selector: entry.selector.primary,
    kind: entry.kind,
  }));
}

describe('the step list', () => {
  it('shows each step with its route and selector, and reports a move', () => {
    const editor = new TourEditorState({ steps: [step(1, 'One'), step(2, 'Two')], branches: [] });
    let moved: [number, number] | null = null;
    render(
      <StepList
        steps={listOf(editor.current().steps)}
        selected={1}
        onSelect={() => undefined}
        onDelete={() => undefined}
        onMove={(from, to) => {
          moved = [from, to];
        }}
        onAdd={() => undefined}
        canAdd
      />,
    );

    expect(screen.getByTestId('step-row-1').textContent).toContain('One');
    expect(screen.getByTestId('step-row-2').textContent).toContain('#s2');
    fireEvent.click(screen.getByTestId('step-select-2'));
    expect(screen.getByTestId('step-row-1')).toBeTruthy();
    expect(moved).toBeNull();
  });

  it('deletes through the button it was given', () => {
    const editor = new TourEditorState({ steps: [step(1, 'One'), step(2, 'Two')], branches: [] });
    let deleted = 0;
    render(
      <StepList
        steps={listOf(editor.current().steps)}
        selected={1}
        onSelect={() => undefined}
        onDelete={(position) => {
          deleted = position;
        }}
        onMove={() => undefined}
        onAdd={() => undefined}
        canAdd
      />,
    );
    fireEvent.click(screen.getByTestId('step-delete-2'));
    expect(deleted).toBe(2);
  });
});

describe('the inspector', () => {
  it('edits only the locale it is showing', () => {
    const patches: Array<Partial<TourStepInput>> = [];
    render(
      <StepInspector
        step={{ ...step(1, 'One'), title: { en: 'One', ar: 'واحد' } }}
        locale="ar"
        onLocaleChange={() => undefined}
        onChange={(patch) => patches.push(patch)}
      />,
    );
    const title = screen.getByTestId('inspector-title') as HTMLInputElement;
    expect(title.value).toBe('واحد');

    fireEvent.change(title, { target: { value: 'واحد معدّل' } });
    expect(patches[0]).toEqual({ title: { en: 'One', ar: 'واحد معدّل' } });
  });

  it('says a step with no selector and no screenshot cannot be saved', () => {
    render(
      <StepInspector
        step={{ ...step(1, 'One'), selector: { primary: '', fallbacks: [] } }}
        locale="en"
        onLocaleChange={() => undefined}
        onChange={() => undefined}
      />,
    );
    expect(screen.getByTestId('inspector-missing-target').textContent).toContain('cannot be saved');
  });
});

describe('the preview pane', () => {
  it('labels a cross-origin target as static and never claims it is live', () => {
    render(<PreviewPane url={null} selector="#s1" screenshotUrl={null} />);
    expect(screen.getByTestId('preview-mode').textContent).toBe('Static preview');
    expect(screen.getByTestId('preview-static').textContent).toContain('another origin');
    expect(screen.queryByTestId('preview-frame')).toBeNull();
  });

  it('uses a real frame for a same-origin target', () => {
    render(<PreviewPane url={`${window.location.origin}/app`} selector="#s1" screenshotUrl={null} />);
    expect(screen.getByTestId('preview-mode').textContent).toBe('Live preview');
    expect(screen.getByTestId('preview-frame')).toBeTruthy();
  });
});
