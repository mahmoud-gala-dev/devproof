import { useQuery } from '@tanstack/react-query';
import { FileImage, FlaskConical, Video } from 'lucide-react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { formatDateTime } from '../../lib/utils';
import { Badge } from '../ui/badge';
import { Card, CardContent } from '../ui/card';
import { EmptyState, LoadingBlock } from '../ui/states';
import { Table, TD, TH, THead, TR } from '../ui/table';

interface TestRun {
  id: string;
  kind: string;
  status: string;
  counts: Record<string, number>;
  durationMs: number | null;
  environment: string | null;
  startedAt: string | null;
  results: Array<{ id: string; name: string; suite: string | null; status: string; errorMessage: string | null }>;
}

interface ArtifactRow {
  id: string;
  kind: string;
  mimeType: string;
  byteSize: number;
  originalName: string;
  createdAt: string;
  url: string;
}

const runTone = (status: string): 'success' | 'danger' | 'warning' | 'neutral' =>
  status === 'PASSED' ? 'success' : status === 'FAILED' ? 'danger' : status === 'BLOCKED' ? 'warning' : 'neutral';

/** The runs the QA engine stored for this project, newest first. */
export function TestRunsPanel({ projectId }: { projectId: string }): JSX.Element {
  const { locale } = useI18n();
  const runs = useQuery<{ items: TestRun[] }>({
    queryKey: ['tests', projectId],
    queryFn: () => api.get<{ items: TestRun[] }>(`/projects/${projectId}/tests`),
    // A queued run is reported by the agent a few seconds later; poll so the row appears without a manual reload.
    refetchInterval: 5_000,
  });

  if (runs.isLoading) return <LoadingBlock rows={3} />;
  if (runs.error) return <p className="text-xs text-destructive">{runs.error.message}</p>;
  const items = runs.data?.items ?? [];

  if (items.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <EmptyState
            title="No test runs recorded"
            description="Test runs are executed by a paired local agent, never in the browser. Queue a unit, integration, E2E or responsive job from the project's local agent and the result appears here with its per-case detail."
            icon={<FlaskConical className="h-5 w-5" />}
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-0">
        <Table>
          <THead>
            <TR>
              <TH>Kind</TH>
              <TH>Status</TH>
              <TH>Passed</TH>
              <TH>Failed</TH>
              <TH>Blocked</TH>
              <TH>Duration</TH>
              <TH>Started</TH>
            </TR>
          </THead>
          <tbody>
            {items.map((run) => {
              const failing = run.results.filter((result) => result.status === 'FAILED');
              return (
                <TR key={run.id}>
                  <TD className="text-[11px] font-medium">{run.kind}</TD>
                  <TD>
                    <Badge tone={runTone(run.status)}>{run.status}</Badge>
                  </TD>
                  <TD className="text-[11px] tabular-nums">{run.counts.PASSED ?? 0}</TD>
                  <TD className="text-[11px] tabular-nums">
                    {run.counts.FAILED ?? 0}
                    {failing.length > 0 ? (
                      <span className="ms-1 text-[10px] text-destructive">{failing.slice(0, 2).map((item) => item.name).join(', ')}</span>
                    ) : null}
                  </TD>
                  <TD className="text-[11px] tabular-nums">{run.counts.BLOCKED ?? 0}</TD>
                  <TD className="text-[11px] tabular-nums text-muted-foreground">{run.durationMs === null ? '—' : `${run.durationMs} ms`}</TD>
                  <TD className="text-[11px] text-muted-foreground">{run.startedAt ? formatDateTime(run.startedAt, locale) : '—'}</TD>
                </TR>
              );
            })}
          </tbody>
        </Table>
      </CardContent>
    </Card>
  );
}

/** Screenshots and videos captured by an agent and stored as artifacts. */
export function ArtifactsPanel({ projectId, kind }: { projectId: string; kind: 'SCREENSHOT' | 'VIDEO' }): JSX.Element {
  const { locale } = useI18n();
  const artifacts = useQuery<{ items: ArtifactRow[] }>({
    queryKey: ['artifacts', projectId],
    queryFn: () => api.get<{ items: ArtifactRow[] }>(`/projects/${projectId}/artifacts?limit=100`),
    // The agent uploads a capture seconds after it claims the job; poll so it shows up on its own.
    refetchInterval: 5_000,
  });

  if (artifacts.isLoading) return <LoadingBlock rows={3} />;
  if (artifacts.error) return <p className="text-xs text-destructive">{artifacts.error.message}</p>;
  const items = (artifacts.data?.items ?? []).filter((item) => item.kind === kind);

  if (items.length === 0) {
    return (
      <Card>
        <CardContent className="p-6">
          <EmptyState
            title={kind === 'SCREENSHOT' ? 'No screenshots yet' : 'No videos yet'}
            description={
              kind === 'SCREENSHOT'
                ? 'Screenshots are captured by a paired local agent with a real browser and stored here with their content hash.'
                : 'Video recordings are captured by a paired local agent and stored here with their content hash.'
            }
            icon={kind === 'SCREENSHOT' ? <FileImage className="h-5 w-5" /> : <Video className="h-5 w-5" />}
          />
        </CardContent>
      </Card>
    );
  }

  if (kind === 'VIDEO') {
    return (
      <Card>
        <CardContent className="space-y-2 p-4">
          {items.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2 text-xs last:border-0 last:pb-0">
              <a href={item.url} target="_blank" rel="noreferrer" className="font-medium hover:text-primary">
                {item.originalName}
              </a>
              <span className="text-[10px] text-muted-foreground">
                {(item.byteSize / 1024).toFixed(0)} KB · {formatDateTime(item.createdAt, locale)}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <a key={item.id} href={item.url} target="_blank" rel="noreferrer" className="group space-y-1">
            <img src={item.url} alt={item.originalName} className="w-full rounded-md border border-border/70 object-cover" loading="lazy" />
            <p className="truncate text-[10px] text-muted-foreground group-hover:text-foreground">{item.originalName}</p>
          </a>
        ))}
      </CardContent>
    </Card>
  );
}
