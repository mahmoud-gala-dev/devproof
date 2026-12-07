import { useQuery } from '@tanstack/react-query';
import { FlaskConical } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/utils';
import type { Paginated } from '../lib/types';
import { Badge } from '../components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';

interface TestCaseRow {
  id: string;
  name: string;
  suite: string | null;
  status: string;
  durationMs: number | null;
  errorMessage: string | null;
}

interface TestRunRow {
  id: string;
  kind: string;
  status: string;
  counts: Record<string, number>;
  durationMs: number | null;
  environment: string | null;
  browser: string | null;
  startedAt: string | null;
  results: TestCaseRow[];
}

interface ProjectRow {
  id: string;
  name: string;
}

interface ArtifactRow {
  id: string;
  kind: string;
  mimeType: string;
  byteSize: number;
  originalName: string;
  url: string;
  createdAt: string;
}

const tone = (status: string): 'success' | 'danger' | 'warning' | 'neutral' => {
  if (status === 'PASSED' || status === 'COMPLETED') return 'success';
  if (status === 'FAILED') return 'danger';
  if (status === 'BLOCKED' || status === 'INCONCLUSIVE') return 'warning';
  return 'neutral';
};

export function QaPage(): JSX.Element {
  const projects = useQuery<Paginated<ProjectRow>>({
    queryKey: ['projects', 'qa'],
    queryFn: () => api.get<Paginated<ProjectRow>>('/projects?page=1&pageSize=50'),
  });
  const [selected, setSelected] = useState<string>('');
  const projectId = selected || projects.data?.items[0]?.id || '';

  const runs = useQuery<{ items: TestRunRow[] }>({
    queryKey: ['tests', projectId],
    queryFn: () => api.get<{ items: TestRunRow[] }>(`/projects/${projectId}/tests?limit=20`),
    enabled: Boolean(projectId),
  });

  const artifacts = useQuery<{ items: ArtifactRow[] }>({
    queryKey: ['artifacts', projectId],
    queryFn: () => api.get<{ items: ArtifactRow[] }>(`/projects/${projectId}/artifacts?limit=50`),
    enabled: Boolean(projectId),
  });

  const screenshots = (artifacts.data?.items ?? []).filter((item) => item.kind === 'SCREENSHOT');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Testing</h1>
          <p className="text-sm text-muted-foreground">Real runs from your local agent: statuses, cases and screenshots.</p>
        </div>
        <select
          className="rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={projectId}
          onChange={(event) => setSelected(event.target.value)}
        >
          {(projects.data?.items ?? []).map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </div>

      {projects.isLoading ? <LoadingBlock /> : null}
      {projects.isError ? <ErrorState message="Could not load projects" /> : null}

      {runs.isLoading ? <LoadingBlock /> : null}
      {runs.isError ? <ErrorState message="Could not load test runs" /> : null}

      {runs.data && runs.data.items.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState title="No test runs yet" description="Queue a UNIT_TEST, E2E_TEST or RESPONSIVE_TEST job for this project; runs appear here as soon as the agent reports." icon={<FlaskConical className="h-5 w-5" />} />
          </CardContent>
        </Card>
      ) : null}

      {(runs.data?.items ?? []).map((run) => (
        <Card key={run.id}>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">
              {run.kind} <span className="text-sm font-normal text-muted-foreground">{run.environment ?? ''}</span>
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={tone(run.status)}>{run.status}</Badge>
              <span className="text-xs text-muted-foreground">{run.durationMs ?? 0} ms</span>
              <span className="text-xs text-muted-foreground">{run.startedAt ? formatDateTime(run.startedAt) : ''}</span>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-2 text-xs">
              {Object.entries(run.counts).map(([status, count]) => (
                <span key={status} className="rounded bg-muted px-2 py-1">
                  {status}: {count}
                </span>
              ))}
            </div>
            <div className="divide-y divide-border">
              {run.results.map((testCase) => (
                <div key={testCase.id} className="flex flex-wrap items-start justify-between gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="break-words text-sm">{testCase.name}</div>
                    {testCase.errorMessage ? (
                      <div className="break-words text-xs text-destructive">{testCase.errorMessage}</div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge tone={tone(testCase.status)}>{testCase.status}</Badge>
                    <span className="text-xs text-muted-foreground">{testCase.durationMs ?? 0} ms</span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Screenshots</CardTitle>
        </CardHeader>
        <CardContent>
          {screenshots.length === 0 ? (
            <p className="text-sm text-muted-foreground">No screenshots captured for this project yet.</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {screenshots.map((shot) => (
                <figure key={shot.id} className="min-w-0 space-y-1">
                  <img src={shot.url} alt={shot.originalName} className="w-full rounded-md border border-border" />
                  <figcaption className="truncate text-xs text-muted-foreground">{shot.originalName}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
