import type { RawElement, SelectorCandidate } from './types.js';

const IDENTIFIER = /^[A-Za-z_][\w-]*$/;

function quote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/**
 * The selector a tour should carry, most durable first: a test id survives a
 * redesign, a positional CSS path does not. The first candidate is the primary
 * selector and up to three follow as fallbacks.
 */
export function selectorCandidates(element: Pick<RawElement, 'testId' | 'id' | 'ariaLabel' | 'role' | 'name' | 'cssPath'>): SelectorCandidate[] {
  const candidates: SelectorCandidate[] = [];
  if (element.testId) candidates.push({ selector: `[data-testid=${quote(element.testId)}]`, kind: 'test-id' });
  if (element.id && IDENTIFIER.test(element.id)) candidates.push({ selector: `#${element.id}`, kind: 'id' });
  if (element.ariaLabel) candidates.push({ selector: `[aria-label=${quote(element.ariaLabel)}]`, kind: 'aria-label' });
  if (element.role && element.name) candidates.push({ selector: `role=${element.role}[name=${quote(element.name)}]`, kind: 'role-name' });
  if (element.cssPath) candidates.push({ selector: element.cssPath, kind: 'css-path' });
  return candidates;
}

export function stabilityOf(candidate: SelectorCandidate): 'stable' | 'fair' | 'fragile' {
  if (candidate.kind === 'test-id' || candidate.kind === 'id') return 'stable';
  if (candidate.kind === 'aria-label' || candidate.kind === 'role-name') return 'fair';
  return 'fragile';
}

export interface ScoredSelector {
  selector: SelectorCandidate;
  fallbacks: SelectorCandidate[];
  stability: 'stable' | 'fair' | 'fragile';
}

export function scoreSelector(element: Parameters<typeof selectorCandidates>[0]): ScoredSelector {
  const candidates = selectorCandidates(element);
  const [primary, ...rest] = candidates;
  if (!primary) return { selector: { selector: '', kind: 'css-path' }, fallbacks: [], stability: 'fragile' };
  return { selector: primary, fallbacks: rest.slice(0, 3), stability: stabilityOf(primary) };
}
