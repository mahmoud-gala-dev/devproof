import type { TourKind } from '@devproof/shared-types';

export interface TourKindProfile {
  kind: TourKind;
  purpose: string;
  tone: string;
  maxSteps: number;
  depth: 'overview' | 'working' | 'expert';
}

/**
 * One prompt does not fit six audiences: an executive tour is short and about
 * outcomes, a training tour is longer and about the order of work. Each kind
 * carries its own budget and framing instead of sharing a generic one.
 */
export const TOUR_KIND_PROFILES: Record<TourKind, TourKindProfile> = {
  EXECUTIVE: {
    kind: 'EXECUTIVE',
    purpose: 'Show a decision maker what the product does for the business, in the fewest steps that still tell the story.',
    tone: 'plain, outcome-first, no jargon, no feature list',
    maxSteps: 5,
    depth: 'overview',
  },
  ADMIN: {
    kind: 'ADMIN',
    purpose: 'Teach an administrator the settings and the people-management screens they will use every week.',
    tone: 'precise, instructional, names the consequence of each control',
    maxSteps: 8,
    depth: 'working',
  },
  TRAINING: {
    kind: 'TRAINING',
    purpose: 'Walk a new employee through a complete task, in the order the work actually happens.',
    tone: 'patient, step-by-step, one action per step',
    maxSteps: 10,
    depth: 'working',
  },
  CUSTOMER: {
    kind: 'CUSTOMER',
    purpose: 'Welcome a customer and get them to their first useful result without reading documentation.',
    tone: 'warm, short sentences, no internal vocabulary',
    maxSteps: 6,
    depth: 'overview',
  },
  TECHNICAL: {
    kind: 'TECHNICAL',
    purpose: 'Explain the system to a developer: the real screens, the real controls, what each one changes.',
    tone: 'factual, names the mechanism, no marketing',
    maxSteps: 10,
    depth: 'expert',
  },
  SALES: {
    kind: 'SALES',
    purpose: 'Give a seller the tour they can run in front of a prospect, built around the moment the product earns its price.',
    tone: 'confident, concrete, no promises the product does not make',
    maxSteps: 7,
    depth: 'overview',
  },
};
