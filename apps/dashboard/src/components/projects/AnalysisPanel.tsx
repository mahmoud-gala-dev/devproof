import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, FileCode2, GitBranch, Play, ShieldCheck } from 'lucide-react';
import { api, ApiError } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { formatDateTime } from '../../lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { EmptyState, LoadingBlock } from '../ui/states';

interface Finding {
  code: string;
  title: string;
  detail: string;
  severity: 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH';
  source: 'STATIC' | 'AI';
  evidence: Array<{ file: string; line?: number; note?: string }>;
}

interface AnalysisReport {
  rootPath: string;
  generatedAt: string;
  mode: 'STATIC';
  durationMs: number;
  technologies: Array<{ name: string; category: string; confidence: number; evidence: Array<{ file: string }> }>;
  dependencies: Array<{ name: string; version: string; dev: boolean; manifest: string }>;
  scripts: Record<string, string>;
  routes: Array<{ method: string; path: string; file: string; line: number; framework: string }>;
  pages: string[];
  verifiedFindings: Finding[];
  inferredFindings: Finding[];
  stats: { files: number; directories: number; truncated: boolean };
  limits: string[];
}

interface AnalysisRun {
  id: string;
  mode: string;
  rootPath: string;
  report: AnalysisReport;
  technologyCount: number;
  routeCount: number;
  issueCount: number;
  durationMs: number | null;
  completedAt: string | null;
}

const severityTone: Record<Finding['severity'], 'neutral' | 'warning' | 'danger' | 'primary'> = {
  INFO: 'neutral',
  LOW: 'primary',
  MEDIUM: 'warning',
  HIGH: 'danger',
};

export function AnalysisPanel({ projectId, localFolder }: { projectId: string; localFolder: string | null }): JSX.Element {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();

  const analysis = useQuery<AnalysisRun | null>({
    queryKey: ['analysis', projectId],
    queryFn: async () => {
      try {
        return await api.get<AnalysisRun>(`/projects/${projectId}/analysis`);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });

  const run = useMutation({
    mutationFn: () =>
      api.post<{ job: { id: string } }>('/jobs', {
        projectId,
        type: 'PROJECT_ANALYSIS',
        payload: { folderPath: localFolder },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['analysis', projectId] });
    },
  });

  if (analysis.isLoading) return <LoadingBlock rows={4} />;
  if (analysis.error) return <p className="text-xs text-destructive">{analysis.error.message}</p>;

  const data = analysis.data;
  if (!data) {
    return (
      <Card>
        <CardContent className="p-6">
          <EmptyState
            title="No analysis yet"
            description={
              localFolder
                ? 'Analysis runs on your local agent, reads files only and never executes project scripts. Queue one and the agent will pick it up.'
                : 'This project has no local folder attached, and analysis reads files from the agent machine. Add a local folder on the project first.'
            }
            icon={<FileCode2 className="h-5 w-5" />}
            action={
              <Button onClick={() => run.mutate()} disabled={run.isPending || !localFolder}>
                <Play className="h-3.5 w-3.5" /> {run.isPending ? 'Queueing...' : 'Run analysis'}
              </Button>
            }
          />
          {run.error ? <p className="mt-2 text-center text-xs text-destructive">{run.error.message}</p> : null}
        </CardContent>
      </Card>
    );
  }

  const report = data.report;
  const findings = [...report.verifiedFindings, ...report.inferredFindings];

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle>Analysis report</CardTitle>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {report.mode} · generated {formatDateTime(data.completedAt ?? report.generatedAt, locale)} · {data.durationMs ?? report.durationMs} ms ·{' '}
              {report.stats.files} files, {report.stats.directories} folders
              {report.stats.truncated ? ' (truncated)' : ''}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => run.mutate()} disabled={run.isPending}>
            <Play className="h-3.5 w-3.5" /> Re-run
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <div>
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Technology stack</p>
            <div className="flex flex-wrap gap-1.5">
              {report.technologies.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('common.empty')}</p>
              ) : (
                report.technologies.map((tech) => (
                  <Badge key={tech.name} tone="primary" title={tech.evidence.map((item) => item.file).join(', ')}>
                    {tech.name}
                    <span className="text-[9px] opacity-70">{tech.category.toLowerCase()}</span>
                  </Badge>
                ))
              )}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              { label: 'Dependencies', value: report.dependencies.length },
              { label: 'Routes', value: report.routes.length },
              { label: 'Pages', value: report.pages.length },
            ].map((item) => (
              <div key={item.label} className="rounded-md border border-border/70 p-2">
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{item.label}</p>
                <p className="font-display text-lg font-semibold tabular-nums">{item.value}</p>
              </div>
            ))}
          </div>
          <p className="rounded-md bg-muted/40 p-2 text-[11px] text-muted-foreground">
            {report.limits.map((limit) => (
              <span key={limit} className="block">
                {limit}
              </span>
            ))}
          </p>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <GitBranch className="h-4 w-4" /> Routes and pages
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {report.routes.length === 0 ? (
              <p className="text-xs text-muted-foreground">No routes were identified from static evidence.</p>
            ) : (
              report.routes.slice(0, 12).map((route) => (
                <div key={`${route.file}:${route.line}:${route.path}`} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="flex min-w-0 items-center gap-2">
                    <Badge tone="outline" className="font-mono text-[9px]">
                      {route.method}
                    </Badge>
                    <span className="truncate font-mono" dir="ltr">
                      {route.path}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-muted-foreground" dir="ltr">
                    {route.file}:{route.line}
                  </span>
                </div>
              ))
            )}
            {report.pages.length > 0 ? (
              <p className="pt-2 text-[10px] text-muted-foreground">{report.pages.length} page files detected</p>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" /> Findings ({findings.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {findings.length === 0 ? (
              <p className="text-xs text-muted-foreground">No issues found by the static rules.</p>
            ) : (
              findings.map((finding) => (
                <div key={finding.code + finding.title} className="space-y-0.5 border-b border-border/50 pb-2 last:border-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={severityTone[finding.severity]}>{finding.severity}</Badge>
                    <Badge tone={finding.source === 'STATIC' ? 'outline' : 'warning'} className="text-[9px]">
                      {finding.source === 'STATIC' ? 'verified' : 'AI inference'}
                    </Badge>
                    <span className="text-[11px] font-medium">{finding.title}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{finding.detail}</p>
                  {finding.evidence.length > 0 ? (
                    <p className="font-mono text-[10px] text-muted-foreground/80" dir="ltr">
                      <ShieldCheck className="me-1 inline h-3 w-3" />
                      {finding.evidence.map((item) => `${item.file}${item.line ? `:${item.line}` : ''}`).join(', ')}
                    </p>
                  ) : null}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
