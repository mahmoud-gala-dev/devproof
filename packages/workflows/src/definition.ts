/** The delivery workflow: one definition, ordered steps, explicit dependencies. */
export type StepKind = 'CHECK' | 'GENERATE' | 'APPROVAL' | 'PUBLISH';

export interface StepDefinition {
  key: string;
  title: string;
  kind: StepKind;
  required: boolean;
  dependsOn: string[];
  /** What the step proves or produces, shown in the UI and the report. */
  description: string;
}

export const PROJECT_DELIVERY_STEPS: StepDefinition[] = [
  { key: 'verify_project_version', title: 'Verify project version', kind: 'CHECK', required: true, dependsOn: [], description: 'The project has a recorded version to deliver.' },
  { key: 'verify_test_results', title: 'Verify test results', kind: 'CHECK', required: true, dependsOn: ['verify_project_version'], description: 'The latest test run passed with zero failures.' },
  { key: 'collect_screenshots', title: 'Collect screenshots', kind: 'CHECK', required: true, dependsOn: ['verify_test_results'], description: 'At least one screenshot artifact is stored for the project.' },
  { key: 'collect_video_recordings', title: 'Collect video recordings', kind: 'CHECK', required: true, dependsOn: ['collect_screenshots'], description: 'At least one video artifact is stored for the project.' },
  { key: 'generate_documentation', title: 'Generate documentation', kind: 'GENERATE', required: true, dependsOn: ['collect_video_recordings'], description: 'The four documents are generated from the latest analysis.' },
  { key: 'generate_report', title: 'Generate report', kind: 'GENERATE', required: true, dependsOn: ['generate_documentation'], description: 'A client report is generated from measured data only.' },
  { key: 'prepare_client_presentation', title: 'Prepare client presentation', kind: 'GENERATE', required: true, dependsOn: ['generate_report'], description: 'Approved-for-client documents and report are selected.' },
  { key: 'request_human_approval', title: 'Request human approval', kind: 'APPROVAL', required: true, dependsOn: ['prepare_client_presentation'], description: 'An approval request binds the exact content hashes.' },
  { key: 'publish_approved_content', title: 'Publish approved content', kind: 'PUBLISH', required: true, dependsOn: ['request_human_approval'], description: 'The portal serves the approved snapshot only.' },
  { key: 'generate_delivery_url', title: 'Generate delivery URL', kind: 'PUBLISH', required: true, dependsOn: ['publish_approved_content'], description: 'A client access link is issued for the published snapshot.' },
];

export const WORKFLOW_DEFINITIONS = {
  PROJECT_DELIVERY: PROJECT_DELIVERY_STEPS,
} as const;

export type DefinitionKey = keyof typeof WORKFLOW_DEFINITIONS;

export function getDefinition(key: string): StepDefinition[] {
  const def = WORKFLOW_DEFINITIONS[key as DefinitionKey];
  if (!def) throw new Error(`Unknown workflow definition: ${key}`);
  return def;
}
