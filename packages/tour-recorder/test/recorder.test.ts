import { describe, expect, it } from 'vitest';
import { findPasswordValue, MAX_RECORDING_BYTES, packReplay, rrwebRecordConfig, unpackReplay } from '../src/index.js';

const passwordField = (id: number, name: string) => ({
  type: 2,
  data: { node: { id: 1, type: 0, childNodes: [{ id, type: 2, tagName: 'input', attributes: { type: 'password', name }, childNodes: [] }] } },
});

const inputEvent = (id: number, text: string) => ({ type: 3, data: { source: 5, id, text } });

describe('the rrweb configuration', () => {
  it('masks every input, masks marked text, and always blocks password fields', () => {
    const config = rrwebRecordConfig({ blockSelector: '.secret-card' });
    expect(config.maskAllInputs).toBe(true);
    expect(config.maskTextSelector).toBe('[data-devproof-redact]');
    expect(config.blockSelector).toContain('input[type="password"]');
    expect(config.blockSelector).toContain('.secret-card');
    // Canvas and fonts are off: they bloat the artifact and cannot be redacted.
    expect(config.recordCanvas).toBe(false);
    expect(config.collectFonts).toBe(false);
  });
});

describe('packing a recording', () => {
  const events = [{ type: 4, data: {} }, { type: 2, data: { node: { id: 1 } } }];

  it('packs a normal capture and reads it back', () => {
    const packed = packReplay({ events, startedAt: 1_000, endedAt: 61_000 });
    expect(packed.ok).toBe(true);
    if (!packed.ok) return;
    expect(packed.durationMs).toBe(60_000);
    const replay = unpackReplay(packed.payload);
    expect(replay.events).toHaveLength(2);
    expect(replay.startedAt).toBe(1_000);
  });

  it('refuses an empty capture', () => {
    const packed = packReplay({ events: [], startedAt: 0, endedAt: 1_000 });
    expect(packed).toMatchObject({ ok: false, reason: 'NO_EVENTS' });
  });

  it('refuses a capture longer than twenty minutes', () => {
    const packed = packReplay({ events, startedAt: 0, endedAt: 21 * 60 * 1000 });
    expect(packed).toMatchObject({ ok: false, reason: 'TOO_LONG' });
    if (!packed.ok) expect(packed.detail).toContain('20');
  });

  it('refuses a capture over the size cap', () => {
    const packed = packReplay({ events, startedAt: 0, endedAt: 1_000, maxBytes: 10 });
    expect(packed).toMatchObject({ ok: false, reason: 'TOO_LARGE' });
    expect(MAX_RECORDING_BYTES).toBe(25 * 1024 * 1024);
  });

  it('does not accept an artifact that is not a recording', () => {
    expect(() => unpackReplay('{"hello":true}')).toThrow(/not a tour recording/);
  });
});

describe('refusing a recording that holds a password value', () => {
  it('names the field when a password value survived masking', () => {
    const finding = findPasswordValue([passwordField(7, 'password'), inputEvent(7, 'hunter2')]);
    expect(finding).toEqual({ kind: 'password-value', nodeId: 7, field: 'password' });
  });

  it('accepts a fully masked password', () => {
    expect(findPasswordValue([passwordField(7, 'password'), inputEvent(7, '********')])).toBeNull();
  });

  it('ignores an input on a node that is not a password field', () => {
    const email = { type: 2, data: { node: { id: 1, type: 0, childNodes: [{ id: 9, type: 2, tagName: 'input', attributes: { type: 'email', name: 'email' }, childNodes: [] }] } } };
    expect(findPasswordValue([email, inputEvent(9, 'someone@example.test')])).toBeNull();
  });

  it('finds a password field that only appears later in the recording', () => {
    const added = { type: 3, data: { source: 0, adds: [{ node: { id: 12, type: 2, tagName: 'input', attributes: { type: 'password', id: 'pin' }, childNodes: [] } }] } };
    expect(findPasswordValue([added, inputEvent(12, '1234')])).toEqual({ kind: 'password-value', nodeId: 12, field: 'pin' });
  });
});
