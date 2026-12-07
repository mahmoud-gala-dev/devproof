import type { AnalysisFacts, DocumentSource, GeneratedDocument } from './types.js';

const bullet = (items: string[]): string => (items.length === 0 ? '- none detected' : items.map((item) => `- ${item}`).join('\n'));
const table = (header: string[], rows: string[][]): string =>
  [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`, ...rows.map((row) => `| ${row.join(' | ')} |`)].join('\n');

function technologyRows(analysis: AnalysisFacts): string[][] {
  return analysis.technologies.slice(0, 40).map((tech) => [tech.name, tech.category, tech.evidence.slice(0, 2).map((item) => item.file).join(', ') || '-']);
}

function dependencyRows(analysis: AnalysisFacts): string[][] {
  return analysis.dependencies.slice(0, 60).map((dep) => [dep.name, dep.version, dep.dev ? 'dev' : 'runtime']);
}

/** Everything here comes from the stored analysis. Nothing is guessed. */
export function generateTechnical(source: DocumentSource): GeneratedDocument {
  const a = source.analysis;
  const md = [
    `# ${source.projectName} - Technical Documentation`,
    '',
    `Generated from the static analysis of ${a.generatedAt}. Project type: ${source.projectType}.`,
    '',
    '## Project overview',
    `- Files analysed: ${a.stats.files}`,
    `- Directories: ${a.stats.directories}`,
    `- Analysis truncated: ${a.stats.truncated ? 'yes' : 'no'}`,
    `- Skipped paths: ${a.stats.skipped.length > 0 ? a.stats.skipped.join(', ') : 'none'}`,
    '',
    '## Technology stack',
    table(['Technology', 'Category', 'Evidence'], technologyRows(a)),
    '',
    '## Dependencies',
    table(['Package', 'Version', 'Kind'], dependencyRows(a)),
    '',
    '## Directory structure',
    bullet(a.structureTop.map((node) => `${node.name} (${node.type}${node.children ? `, ${node.children} entries` : ''})`)),
    '',
    '## API reference',
    a.routes.length === 0
      ? 'No HTTP routes were detected by static analysis.'
      : table(['Method', 'Path', 'File'], a.routes.map((route) => [route.method ?? 'GET', route.path, route.file ?? '-'])),
    '',
    '## Scripts and commands',
    Object.keys(a.scripts).length === 0 ? 'No scripts are declared in the project manifest.' : table(['Script', 'Command'], Object.entries(a.scripts).map(([name, command]) => [name, `\`${command}\``])),
    '',
    '## Installation and development setup',
    '- Install dependencies with the package manager the lockfile belongs to.',
    '- Use the scripts listed above; they are read from the project manifest, not invented.',
    '',
    '## Configuration and environment variables',
    'Environment variable names are only listed when a project file declares them. The analyser does not read the values of secret files.',
    '',
    '## Deployment',
    'Deployment steps depend on the target platform and are not inferred from the source tree.',
    '',
    '## Troubleshooting',
    bullet(a.limits),
    '',
    '## Verified findings',
    a.verifiedFindings.length === 0
      ? 'No findings were recorded for this analysis.'
      : table(['Code', 'Severity', 'Message'], a.verifiedFindings.map((finding) => [finding.code, finding.severity, finding.title])),
  ].join('\n');
  return { category: 'TECHNICAL', title: `${source.projectName} - Technical Documentation`, markdown: md, templateSections: ['Installation and development setup', 'Deployment'] };
}

export function generateFunctional(source: DocumentSource): GeneratedDocument {
  const a = source.analysis;
  const md = [
    `# ${source.projectName} - Functional Documentation`,
    '',
    '## Pages',
    bullet(a.pages.length > 0 ? a.pages : ['No page components were detected in the source tree.']),
    '',
    '## Features and navigation',
    a.routes.length === 0
      ? 'No routes were detected, so navigation cannot be described from the code.'
      : table(['Path', 'Method', 'Defined in'], a.routes.map((route) => [route.path, route.method ?? 'GET', route.file ?? '-'])),
    '',
    '## User journeys',
    'Journeys are described only where routes make them visible. Anything beyond that is marked as not determined.',
    '',
    '## User roles',
    'Static analysis does not determine user roles. Roles are configured in DevProof itself and are not read from the project.',
    '',
    '## Application workflows',
    'Workflows are not inferred from the source tree. The report lists the routes that exist so a reviewer can map them.',
  ].join('\n');
  return { category: 'FUNCTIONAL', title: `${source.projectName} - Functional Documentation`, markdown: md, templateSections: ['User journeys', 'Application workflows'] };
}

export function generateDeveloper(source: DocumentSource): GeneratedDocument {
  const a = source.analysis;
  const testScripts = Object.entries(a.scripts).filter(([name]) => /test|spec|e2e|lint/i.test(name));
  const md = [
    `# ${source.projectName} - Developer Documentation`,
    '',
    '## Code organisation',
    bullet(a.structureTop.map((node) => `${node.name} (${node.type})`)),
    '',
    '## Components and pages',
    bullet(a.pages.length > 0 ? a.pages : ['No component files were detected.']),
    '',
    '## Services, hooks and API clients',
    'These are listed only when the analyser can identify them from file names; otherwise the section stays empty rather than guessing.',
    '',
    '## State management',
    'Not determined by static analysis.',
    '',
    '## Testing instructions',
    testScripts.length === 0
      ? 'No test scripts are declared in the project manifest.'
      : table(['Script', 'Command'], testScripts.map(([name, command]) => [name, `\`${command}\``])),
    '',
    '## Contribution guidelines',
    'Template: describe the branch model, review rules and release steps for this project.',
    '',
    '## Analysis limits',
    bullet(a.limits),
  ].join('\n');
  return { category: 'DEVELOPER', title: `${source.projectName} - Developer Documentation`, markdown: md, templateSections: ['Contribution guidelines'] };
}

export function generateClient(source: DocumentSource): GeneratedDocument {
  const a = source.analysis;
  const md = [
    `# ${source.projectName}`,
    '',
    '## Introduction',
    `This document describes ${source.projectName} as it exists in the analysed source tree. Every statement below comes from that analysis or from captured screenshots.`,
    '',
    '## Features',
    bullet(a.pages.length > 0 ? a.pages.map((page) => `Screen: ${page}`) : ['Screens are listed once the project exposes page components.']),
    '',
    '## User guide',
    a.routes.length === 0 ? 'No routes were detected.' : bullet(a.routes.map((route) => `${route.path}`)),
    '',
    '## Screenshots',
    source.screenshots.length === 0
      ? 'No screenshots were captured for this project yet.'
      : source.screenshots.map((shot) => `- ${shot.name}`).join('\n'),
    '',
    '## Common workflows',
    'Template: describe the two or three workflows the client uses most.',
    '',
    '## Known limitations',
    bullet(a.limits.length > 0 ? a.limits : ['No limitations were recorded for this analysis.']),
  ].join('\n');
  return { category: 'CLIENT', title: `${source.projectName} - Client Documentation`, markdown: md, templateSections: ['Common workflows'] };
}

export function generateAll(source: DocumentSource): GeneratedDocument[] {
  return [generateTechnical(source), generateFunctional(source), generateDeveloper(source), generateClient(source)];
}
