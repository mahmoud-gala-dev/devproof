import { renderHtmlDocument } from '@devproof/documentation';
import type { ReportBranding, ReportMetrics, ReportSections } from './types.js';

const notMeasured = 'not measured';

/**
 * The current state per test kind: the newest run of each kind, in the order the
 * metrics list them (newest first). Readiness is a statement about now, so one
 * old failed run must not keep a project NOT_READY after a newer run of the same
 * kind passed.
 */
function currentRuns(runs: ReportMetrics['testRuns']): ReportMetrics['testRuns'] {
  const latest = new Map<string, ReportMetrics['testRuns'][number]>();
  for (const run of runs) if (!latest.has(run.kind)) latest.set(run.kind, run);
  return [...latest.values()];
}

/** Rule-based readiness: derived from recorded outcomes only, never a score. */
export function assessReadiness(metrics: ReportMetrics): ReportSections['deliveryReadiness'] {
  const reasons: string[] = [];
  if (metrics.testRuns.length === 0) {
    return { status: 'UNKNOWN', reasons: ['No test runs are recorded for this project, so readiness cannot be judged.'] };
  }
  const current = currentRuns(metrics.testRuns);
  const superseded = metrics.testRuns.length - current.length;
  const failed = current.filter((run) => run.status === 'FAILED');
  const blocked = current.filter((run) => run.status === 'BLOCKED');
  const passed = current.filter((run) => run.status === 'PASSED');
  if (failed.length > 0) reasons.push(`${failed.length} current run(s) failed: ${failed.map((run) => run.kind).join(', ')}`);
  if (blocked.length > 0) reasons.push(`${blocked.length} current run(s) could not execute and are recorded BLOCKED`);
  if (passed.length === 0) reasons.push('No current run has passed yet');
  if (metrics.failingCases.length > 0) reasons.push(`${metrics.failingCases.length} failing case(s) are recorded in the current runs`);
  if (superseded > 0) reasons.push(`${superseded} older run(s) are superseded by a newer run of the same kind and are not counted`);
  const status = failed.length === 0 && blocked.length === 0 && passed.length > 0 ? 'READY' : 'NOT_READY';
  if (status === 'READY') reasons.push(`${passed.length} current run(s) passed with no failures and no blocked runs`);
  return { status, reasons };
}

export function buildExecutiveSummary(metrics: ReportMetrics, readiness: ReportSections['deliveryReadiness']): string[] {
  const lines: string[] = [];
  lines.push(
    metrics.filesAnalysed === null
      ? 'No static analysis is stored for this project.'
      : `The static analysis read ${metrics.filesAnalysed} files in ${metrics.directories ?? notMeasured} directories and identified ${metrics.technologies.length} technologies and ${metrics.routes ?? 0} routes.`,
  );
  lines.push(
    metrics.testRuns.length === 0
      ? 'No test runs are recorded.'
      : `${metrics.testRuns.length} test run(s) are recorded; the most recent is ${metrics.testRuns[0]!.kind} with status ${metrics.testRuns[0]!.status}.`,
  );
  lines.push(`Delivery readiness: ${readiness.status}. ${readiness.reasons[0] ?? ''}`.trim());
  return lines;
}

export function buildRecommendations(metrics: ReportMetrics): string[] {
  const out: string[] = [];
  if (metrics.failingCases.length > 0) out.push(`Fix the ${metrics.failingCases.length} failing case(s) listed under test failures, then re-run.`);
  const blocked = metrics.testRuns.filter((run) => run.status === 'BLOCKED');
  if (blocked.length > 0) out.push('A blocked run means the check never happened: configure the missing prerequisite and run it again before delivery.');
  if (metrics.testRuns.length === 0) out.push('Queue at least one unit and one responsive run so readiness is based on evidence.');
  if (metrics.findings.some((finding) => finding.severity === 'HIGH')) out.push('Address the high severity findings recorded by the analysis.');
  if (out.length === 0) out.push('No blocking recommendations from the recorded data.');
  return out;
}

export function buildReportMarkdown(
  branding: ReportBranding,
  metrics: ReportMetrics,
  sections: ReportSections,
  customSections: Array<{ title: string; body: string }> = [],
): string {
  const rows = (header: string[], body: string[][]): string =>
    [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`, ...body.map((row) => `| ${row.join(' | ')} |`)].join('\n');
  const md: string[] = [];
  md.push(`# ${branding.projectName} - Delivery Report`, '');
  md.push(`Client: ${branding.clientName ?? '-'}`, `Prepared by: ${branding.preparedBy ?? branding.company ?? '-'}`);
  md.push(`Project version: ${branding.version ?? '-'}`, `Report date: ${branding.reportDate}`, '');
  md.push('## 1. Executive summary', sections.executiveSummary.map((line) => `- ${line}`).join('\n'), '');
  md.push('## 2. Project overview');
  md.push(`- Files analysed: ${metrics.filesAnalysed ?? notMeasured}`);
  md.push(`- Directories: ${metrics.directories ?? notMeasured}`);
  md.push(`- Routes detected: ${metrics.routes ?? notMeasured}`, '');
  md.push('## 3. Technical summary');
  md.push(`Technologies identified: ${metrics.technologies.length === 0 ? 'none' : metrics.technologies.join(', ')}`, '');
  md.push('## 4. Technology stack');
  md.push(metrics.technologies.length === 0 ? 'No technologies were identified.' : metrics.technologies.map((tech) => `- ${tech}`).join('\n'), '');
  md.push('## 5. QA results');
  md.push(
    metrics.testRuns.length === 0
      ? 'No test runs are recorded.'
      : rows(
          ['Run', 'Status', 'Passed', 'Failed', 'Blocked', 'Duration', 'Environment'],
          metrics.testRuns.map((run) => [
            run.kind,
            run.status,
            String(run.counts.PASSED ?? 0),
            String(run.counts.FAILED ?? 0),
            String(run.counts.BLOCKED ?? 0),
            run.durationMs === null ? notMeasured : `${run.durationMs} ms`,
            run.environment ?? '-',
          ]),
        ),
    '',
  );
  md.push('## 6. Test failures');
  md.push(
    metrics.failingCases.length === 0
      ? 'No failing cases are recorded.'
      : rows(
          ['Run', 'Case', 'Duration', 'Message'],
          metrics.failingCases.map((item) => [
            item.run,
            item.name,
            item.durationMs === null ? notMeasured : `${item.durationMs} ms`,
            (item.error ?? '').replace(/\|/g, '/').slice(0, 160),
          ]),
        ),
    '',
  );
  md.push('## 7. Screenshots');
  md.push(metrics.screenshots.length === 0 ? 'No screenshots were captured.' : metrics.screenshots.map((shot) => `- ${shot.name}`).join('\n'), '');
  md.push('## 8. Demo videos');
  md.push(metrics.videos.length === 0 ? 'No recordings were captured.' : metrics.videos.map((video) => `- ${video.name} (${Math.round(video.bytes / 1024)} KB)`).join('\n'), '');
  md.push('## 9. Performance measurements');
  md.push(
    metrics.performance.slowestTestMs === null
      ? 'Not measured. No timing data was recorded for this project, so no performance claim is made.'
      : `Slowest recorded case: ${metrics.performance.slowestTestName} at ${metrics.performance.slowestTestMs} ms. Total recorded run time: ${metrics.performance.totalRunMs} ms. These are test durations, not application benchmarks.`,
    '',
  );
  md.push('## 10. Security findings');
  md.push(
    metrics.findings.length === 0
      ? 'No findings were recorded by the analysis.'
      : rows(['Code', 'Severity', 'Title'], metrics.findings.map((finding) => [finding.code, finding.severity, finding.title])),
    '',
  );
  md.push('## 11. Recommendations', sections.recommendations.map((line) => `- ${line}`).join('\n'), '');
  md.push('## 12. Delivery readiness', `**${sections.deliveryReadiness.status}**`);
  md.push(sections.deliveryReadiness.reasons.map((line) => `- ${line}`).join('\n'));
  for (const section of customSections) {
    md.push('', `## ${section.title}`, section.body);
  }
  return md.join('\n');
}

export function buildReportHtml(branding: ReportBranding, markdown: string): string {
  return renderHtmlDocument(`${branding.projectName} - Delivery Report`, markdown, {
    company: branding.company ?? branding.logoText,
    client: branding.clientName,
  });
}
