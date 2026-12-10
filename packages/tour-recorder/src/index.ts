/**
 * Recorded demonstrations: the rrweb configuration a capture must use, the caps a
 * recording has to respect, and the check that refuses a recording carrying a
 * password value. The refusal happens at capture time, never at publish time.
 */

export const MAX_RECORDING_BYTES = 25 * 1024 * 1024;
export const MAX_RECORDING_MS = 20 * 60 * 1000;

export interface RecordConfigInput {
  /** Text matching this selector is masked in the recording. */
  maskTextSelector?: string;
  /** Elements matching this selector are never recorded. */
  blockSelector?: string;
}

/**
 * rrweb options for a tour recording. Inputs are always masked, canvas and fonts
 * are off (they bloat the artifact and capture pixels we cannot redact), and the
 * project's own block list is always appended to the password inputs.
 */
export function rrwebRecordConfig(input: RecordConfigInput = {}) {
  const maskTextSelector = input.maskTextSelector ?? '[data-devproof-redact]';
  const blockSelector = ['input[type="password"]', input.blockSelector ?? ''].filter(Boolean).join(', ');
  return {
    maskAllInputs: true,
    maskTextSelector,
    blockSelector,
    recordCanvas: false,
    collectFonts: false,
    maskInputOptions: { password: true, email: false, tel: false, text: true, color: true, date: true, 'datetime-local': true, month: true, number: true, range: true, search: true, time: true, week: true, textarea: true, select: true },
  };
}

export type PackFailure = 'TOO_LARGE' | 'TOO_LONG' | 'NO_EVENTS';

export interface PackInput {
  events: unknown[];
  startedAt: number;
  endedAt: number;
  maxBytes?: number;
  maxDurationMs?: number;
}

export type PackResult =
  | { ok: true; payload: string; bytes: number; durationMs: number }
  | { ok: false; reason: PackFailure; detail: string };

/** Pack a capture for storage as an artifact, refusing anything over the caps. */
export function packReplay(input: PackInput): PackResult {
  const maxBytes = input.maxBytes ?? MAX_RECORDING_BYTES;
  const maxDurationMs = input.maxDurationMs ?? MAX_RECORDING_MS;
  if (input.events.length === 0) return { ok: false, reason: 'NO_EVENTS', detail: 'The recording holds no events.' };

  const durationMs = input.endedAt - input.startedAt;
  if (durationMs > maxDurationMs) {
    return { ok: false, reason: 'TOO_LONG', detail: `The recording ran ${Math.round(durationMs / 1000)}s, over the ${Math.round(maxDurationMs / 1000)}s limit.` };
  }

  const payload = JSON.stringify({ version: 1, startedAt: input.startedAt, endedAt: input.endedAt, events: input.events });
  const bytes = Buffer.byteLength(payload, 'utf8');
  if (bytes > maxBytes) {
    return { ok: false, reason: 'TOO_LARGE', detail: `The recording is ${bytes} bytes, over the ${maxBytes} byte limit.` };
  }
  return { ok: true, payload, bytes, durationMs };
}

export interface Replay {
  version: number;
  startedAt: number;
  endedAt: number;
  events: unknown[];
}

export function unpackReplay(payload: string): Replay {
  const parsed = JSON.parse(payload) as Partial<Replay>;
  if (!parsed || !Array.isArray(parsed.events)) throw new Error('This artifact is not a tour recording.');
  return { version: parsed.version ?? 1, startedAt: parsed.startedAt ?? 0, endedAt: parsed.endedAt ?? 0, events: parsed.events };
}

interface NodeShape {
  id?: number;
  type?: number;
  tagName?: string;
  attributes?: Record<string, unknown>;
  childNodes?: NodeShape[];
}

export interface SensitiveFinding {
  kind: 'password-value';
  nodeId: number;
  field: string;
}

const ELEMENT_NODE = 2;
const INCREMENTAL_SNAPSHOT = 3;
const INPUT_SOURCE = 5;
const MUTATION_SOURCE = 0;

function collectPasswordNodes(nodes: NodeShape[] | undefined, into: Map<number, string>): void {
  for (const node of nodes ?? []) {
    if (node.type === ELEMENT_NODE && node.id !== undefined) {
      const attributes = node.attributes ?? {};
      if (String(node.tagName ?? '').toLowerCase() === 'input' && String(attributes.type ?? '').toLowerCase() === 'password') {
        into.set(node.id, String(attributes.name ?? attributes.id ?? `input#${node.id}`));
      }
    }
    if (node.childNodes) collectPasswordNodes(node.childNodes, into);
  }
}

/**
 * A recording that still holds a password value is refused, and the finding names
 * the field. rrweb masks inputs by default; this exists because "by default" is not
 * a guarantee, and a masked value is the only acceptable state.
 */
export function findPasswordValue(events: unknown[]): SensitiveFinding | null {
  const passwordNodes = new Map<number, string>();
  for (const raw of events) {
    const event = raw as { type?: number; data?: Record<string, unknown> };
    if (event.type === 2 || event.type === 4) {
      const data = event.data as { node?: NodeShape } | undefined;
      if (data?.node) collectPasswordNodes([data.node], passwordNodes);
    }
    if (event.type === INCREMENTAL_SNAPSHOT && event.data) {
      const data = event.data as { source?: number; adds?: Array<{ node?: NodeShape }>; attributes?: Array<{ id?: number; attributes?: Record<string, unknown> }> };
      if (data.source === MUTATION_SOURCE && Array.isArray(data.adds)) {
        for (const add of data.adds) if (add.node) collectPasswordNodes([add.node], passwordNodes);
      }
      if (data.source === MUTATION_SOURCE && Array.isArray(data.attributes)) {
        for (const change of data.attributes) {
          if (change.id === undefined) continue;
          if (String(change.attributes?.type ?? '').toLowerCase() === 'password') {
            passwordNodes.set(change.id, String(change.attributes?.name ?? `input#${change.id}`));
          }
        }
      }
    }
  }

  for (const raw of events) {
    const event = raw as { type?: number; data?: Record<string, unknown> };
    if (event.type !== INCREMENTAL_SNAPSHOT || event.data?.source !== INPUT_SOURCE) continue;
    const data = event.data as { id?: number; text?: string };
    if (data.id === undefined) continue;
    const field = passwordNodes.get(data.id);
    if (!field) continue;
    const text = typeof data.text === 'string' ? data.text : '';
    // rrweb writes a fully masked value as a run of asterisks; anything else is a leak.
    if (text.length > 0 && !/^\*+$/.test(text)) return { kind: 'password-value', nodeId: data.id, field };
  }
  return null;
}
