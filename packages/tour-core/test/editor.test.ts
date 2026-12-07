import { describe, expect, it } from 'vitest';
import { TourEditor, contentHash, type TourStepInput } from '../src/index.js';

const step = (position: number, title: string, extra: Partial<TourStepInput> = {}): TourStepInput => ({
  position,
  kind: 'EXPLAIN',
  route: '/',
  selector: { primary: `#step-${position}`, fallbacks: [] },
  title: { en: title },
  description: { en: `${title} description` },
  ...extra,
});

const three = () => [step(1, 'One'), step(2, 'Two'), step(3, 'Three')];

describe('the editor', () => {
  it('starts clean against the hash it loaded', () => {
    const steps = three();
    const editor = new TourEditor({ steps, branches: [] });
    expect(editor.current().dirty).toBe(false);
    expect(editor.current().hash).toBe(contentHash({ steps, branches: [] }));
    expect(editor.canUndo()).toBe(false);
  });

  it('adds a step after the one it was told to follow', () => {
    const editor = new TourEditor({ steps: three(), branches: [] });
    const steps = editor.addStep(step(9, 'Inserted'), 1);
    expect(steps.map((entry) => entry.title.en)).toEqual(['One', 'Inserted', 'Two', 'Three']);
    expect(steps.map((entry) => entry.position)).toEqual([1, 2, 3, 4]);
    expect(editor.current().dirty).toBe(true);
  });

  it('reorders and renumbers, and the new order is what a save would send', () => {
    const editor = new TourEditor({ steps: three(), branches: [] });
    const steps = editor.moveStep(1, 3);
    expect(steps.map((entry) => entry.title.en)).toEqual(['Two', 'Three', 'One']);
    expect(editor.payload().steps.map((entry) => entry.position)).toEqual([1, 2, 3]);
  });

  it('restores a deleted step with its selector and copy on undo', () => {
    const editor = new TourEditor({ steps: three(), branches: [] });
    editor.deleteStep(2);
    expect(editor.current().steps).toHaveLength(2);

    const restored = editor.undo();
    expect(restored.steps).toHaveLength(3);
    const second = restored.steps.find((entry) => entry.position === 2)!;
    expect(second.title.en).toBe('Two');
    expect(second.selector.primary).toBe('#step-2');
    expect(second.description.en).toBe('Two description');
  });

  it('redoes what it undid, and drops the redo branch after a new edit', () => {
    const editor = new TourEditor({ steps: three(), branches: [] });
    editor.deleteStep(1);
    editor.undo();
    expect(editor.canRedo()).toBe(true);
    expect(editor.redo().steps).toHaveLength(2);

    editor.undo();
    editor.addStep(step(1, 'Fresh'));
    expect(editor.canRedo()).toBe(false);
  });

  it('keeps the undo stack bounded', () => {
    const editor = new TourEditor({ steps: three(), branches: [] });
    for (let index = 0; index < 80; index += 1) editor.updateStep(1, { title: { en: `Edit ${index}` } });
    let undone = 0;
    while (editor.canUndo()) {
      editor.undo();
      undone += 1;
      if (undone > 100) break;
    }
    expect(undone).toBe(50);
  });

  it('sends the hash it loaded, not the hash of the draft', () => {
    const steps = three();
    const loadedHash = contentHash({ steps, branches: [] });
    const editor = new TourEditor({ steps, branches: [] }, loadedHash);
    editor.updateStep(1, { title: { en: 'Changed' } });
    const payload = editor.payload();
    expect(payload.expectedContentHash).toBe(loadedHash);
    expect(payload.expectedContentHash).not.toBe(editor.current().hash);
  });

  it('discards the draft and goes back to the server state', () => {
    const steps = three();
    const editor = new TourEditor({ steps, branches: [] });
    editor.deleteStep(3);
    editor.updateStep(1, { title: { en: 'Mangled' } });
    const restored = editor.discard({ steps, branches: [] });
    expect(restored.dirty).toBe(false);
    expect(restored.steps.map((entry) => entry.title.en)).toEqual(['One', 'Two', 'Three']);
    expect(editor.canUndo()).toBe(false);
  });

  it('reports clean again when an edit is undone back to the loaded state', () => {
    const editor = new TourEditor({ steps: three(), branches: [] });
    editor.updateStep(2, { title: { en: 'Temporary' } });
    expect(editor.current().dirty).toBe(true);
    editor.undo();
    expect(editor.current().dirty).toBe(false);
  });
});
