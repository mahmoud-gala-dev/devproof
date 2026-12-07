import { describe, expect, it } from 'vitest';
import { planWorkflow, type StepState } from '../src/engine.js';
import { PROJECT_DELIVERY_STEPS, getDefinition } from '../src/definition.js';

const def = PROJECT_DELIVERY_STEPS;
const states = (map: Record<string, StepState['status']>): StepState[] => Object.entries(map).map(([key, status]) => ({ key, status }));

describe('delivery workflow planner', () => {
  it('starts by running only the first step', () => {
    const plan = planWorkflow(def, []);
    expect(plan.runnable).toEqual(['verify_project_version']);
    expect(plan.status).toBe('RUNNING');
  });

  it('never reports completion while a required step is open', () => {
    const plan = planWorkflow(def, states({ verify_project_version: 'COMPLETED', verify_test_results: 'COMPLETED' }));
    expect(plan.status).not.toBe('COMPLETED');
    expect(plan.runnable).toEqual(['collect_screenshots']);
  });

  it('blocks every dependent step when a step fails, and reports FAILED', () => {
    const plan = planWorkflow(def, states({ verify_project_version: 'COMPLETED', verify_test_results: 'FAILED' }));
    expect(plan.status).toBe('FAILED');
    expect(plan.runnable).toEqual([]);
    expect(plan.blocked).toContain('collect_screenshots');
    expect(plan.blocked).toContain('generate_delivery_url');
    expect(plan.blockedReasons.collect_video_recordings).toBe('blocked by verify_test_results');
  });

  it('resumes after a failed step is retried and completed', () => {
    const retried = states({
      verify_project_version: 'COMPLETED',
      verify_test_results: 'COMPLETED',
      collect_screenshots: 'COMPLETED',
      collect_video_recordings: 'COMPLETED',
      generate_documentation: 'FAILED',
    });
    expect(planWorkflow(def, retried).status).toBe('FAILED');
    const resumed = planWorkflow(def, [...retried.filter((s) => s.key !== 'generate_documentation'), { key: 'generate_documentation', status: 'PENDING' }]);
    expect(resumed.runnable).toEqual(['generate_documentation']);
    expect(resumed.status).toBe('RUNNING');
  });

  it('waits for a human at the approval step and does not run publish first', () => {
    const plan = planWorkflow(def, states({
      verify_project_version: 'COMPLETED',
      verify_test_results: 'COMPLETED',
      collect_screenshots: 'COMPLETED',
      collect_video_recordings: 'COMPLETED',
      generate_documentation: 'COMPLETED',
      generate_report: 'COMPLETED',
      prepare_client_presentation: 'COMPLETED',
      request_human_approval: 'WAITING',
    }));
    expect(plan.status).toBe('WAITING_APPROVAL');
    expect(plan.waiting).toEqual(['request_human_approval']);
    expect(plan.runnable).toEqual([]);
  });

  it('completes only when all ten steps are completed', () => {
    const all = Object.fromEntries(def.map((step) => [step.key, 'COMPLETED' as const]));
    const plan = planWorkflow(def, states(all));
    expect(plan.status).toBe('COMPLETED');
    expect(plan.runnable).toEqual([]);
  });

  it('has ten ordered steps with valid dependencies', () => {
    expect(def).toHaveLength(10);
    const keys = new Set(def.map((step) => step.key));
    for (const step of def) for (const dep of step.dependsOn) expect(keys.has(dep)).toBe(true);
    expect(getDefinition('PROJECT_DELIVERY')).toBe(def);
    expect(() => getDefinition('NOPE')).toThrow(/Unknown workflow definition/);
  });
});
