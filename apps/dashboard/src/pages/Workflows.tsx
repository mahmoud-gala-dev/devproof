import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, RotateCcw, Workflow as WorkflowIcon } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/utils';
import type { Paginated } from '../lib/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';

interface ProjectRow {
  id: string;
  name: string;
}

interface WorkflowStep {
  key: string;
  title: string;
  kind: string;
  position: number;
  status: string;
  attempts: number;
  detail: string | null;
  error: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

interface WorkflowRun {
  id: string;
  projectId: string;
  definitionKey: string;
  status: string;
  error: string | null;
  deliveryComplete: boolean;
  steps: WorkflowStep[];
}

const statusTone: Record<string, 'primary' | 'success' | 'warning' | 'danger' | 'neutral'> = {
  COMPLETED: 'success',
  RUNNING: 'primary',
  WAITING_APPROVAL: 'warning',
  PENDING: 'neutral',
  FAILED: 'danger',
  BLOCKED: 'danger',
  WAITING: 'warning',
  SKIPPED: 'neutral',
};

function StatusBadge({ status }: { status: string }): JSX.Element {
  return <Badge tone={statusTone[status] ?? 'neutral'}>{status.replace(/_/g, ' ').toLowerCase()}</Badge>;
}

export function WorkflowsPage(): JSX.Element {
  const queryClient = useQueryClient();
  const [projectId, setProjectId] = useState('');
  const [selectedId, setSelectedId] = useState('');

  const projects = useQuery({
    queryKey: ['projects', 'for-workflows'],
    queryFn: () => api.get<Paginated<ProjectRow>>('/projects?page=1&pageSize=50'),
  });

  const activeProject = projectId || projects.data?.items?.[0]?.id || '';

  const runs = useQuery({
    queryKey: ['workflows', activeProject],
    queryFn: () => api.get<{ items: WorkflowRun[] }>(`/projects/${activeProject}/workflows`),
    enabled: Boolean(activeProject),
  });

  const activeRun = runs.data?.items.find((run) => run.id === selectedId) ?? runs.data?.items[runs.data.items.length - 1] ?? null;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['workflows', activeProject] });
  };

  const createRun = useMutation({
    mutationFn: () => api.post<WorkflowRun>(`/projects/${activeProject}/workflows`, {}),
    onSuccess: (run) => {
      setSelectedId(run.id);
      invalidate();
    },
  });

  const advance = useMutation({
    mutationFn: (id: string) => api.post<WorkflowRun>(`/workflows/${id}/run`, {}),
    onSuccess: invalidate,
  });

  const retry = useMutation({
    mutationFn: (input: { id: string; key: string }) => api.post<WorkflowRun>(`/workflows/${input.id}/steps/${input.key}/retry`, {}),
    onSuccess: invalidate,
  });

  const stopped = activeRun
    ? activeRun.steps.find((step) => step.status === 'WAITING') ??
      activeRun.steps.find((step) => step.status === 'FAILED') ??
      activeRun.steps.find((step) => step.status === 'BLOCKED') ??
      null
    : null;
  const completedCount = activeRun ? activeRun.steps.filter((step) => step.status === 'COMPLETED').length : 0;

  if (projects.isLoading) return <LoadingBlock />;
  if (projects.isError) return <ErrorState onRetry={() => void projects.refetch()} />;

  const items = projects.data?.items ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Delivery workflow</h1>
          <p className="text-sm text-muted-foreground">
            Every step reads stored evidence. A step that cannot prove its result fails with the reason, and the run never reports a delivery as complete while a required step is open.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            value={activeProject}
            onChange={(event) => {
              setProjectId(event.target.value);
              setSelectedId('');
            }}
          >
            {items.map((project) => (
              <option key={project.id} value={project.id}>
                {project.name}
              </option>
            ))}
          </select>
          <Button onClick={() => createRun.mutate()} disabled={!activeProject || createRun.isPending}>
            <WorkflowIcon className="mr-2 h-4 w-4" /> New run
          </Button>
        </div>
      </div>

      {createRun.isError ? <ErrorState message={(createRun.error as Error).message} /> : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Runs</CardTitle>
          {activeRun ? (
            <Button variant="outline" onClick={() => advance.mutate(activeRun.id)} disabled={advance.isPending}>
              <Play className="mr-2 h-4 w-4" /> Advance run
            </Button>
          ) : null}
        </CardHeader>
        <CardContent>
          {runs.isLoading ? <LoadingBlock /> : null}
          {runs.isError ? <ErrorState onRetry={() => void runs.refetch()} /> : null}
          {runs.data && runs.data.items.length === 0 ? (
            <EmptyState title="No workflow runs yet" description="Start a run to walk the project from version verification to a delivery link." />
          ) : null}
          {runs.data && runs.data.items.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {runs.data.items.map((run) => (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => setSelectedId(run.id)}
                  className={`rounded-md border px-3 py-2 text-left text-sm ${run.id === activeRun?.id ? 'border-primary' : 'border-border'}`}
                >
                  <div className="font-medium">{run.definitionKey}</div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    <StatusBadge status={run.status} />
                    <span>{run.steps.filter((step) => step.status === 'COMPLETED').length}/{run.steps.length} steps</span>
                  </div>
                </button>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      {activeRun && stopped ? (
        <Card className={stopped.status === 'WAITING' ? 'border-warning/50' : 'border-destructive/50'}>
          <CardContent className="space-y-1 p-4 text-sm">
            <p className="font-medium">
              Stopped at step {stopped.position} of {activeRun.steps.length}: {stopped.title} <StatusBadge status={stopped.status} />
            </p>
            <p className="text-muted-foreground">{stopped.detail ?? 'no detail recorded for this step'}</p>
            {stopped.error ? <p className="text-destructive">{stopped.error}</p> : null}
            <p className="text-xs text-muted-foreground">
              {completedCount} of {activeRun.steps.length} steps completed.{' '}
              {stopped.status === 'WAITING'
                ? 'This step waits for a human decision; deciding the request in Approvals advances the run on its own.'
                : 'Fix the cause named above, then use Retry on that step.'}
            </p>
          </CardContent>
        </Card>
      ) : null}

      {activeRun ? (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Steps</CardTitle>
            <div className="flex items-center gap-2 text-sm">
              <StatusBadge status={activeRun.status} />
              <span className="text-muted-foreground">{activeRun.deliveryComplete ? 'delivery complete' : 'delivery not complete'}</span>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            {activeRun.steps.map((step) => (
              <div key={step.key} className="rounded-md border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">{step.position}.</span>
                    <span className="font-medium">{step.title}</span>
                    <Badge tone="neutral">{step.kind.toLowerCase()}</Badge>
                    <StatusBadge status={step.status} />
                  </div>
                  <div className="flex items-center gap-2">
                    {step.endedAt ? <span className="text-xs text-muted-foreground">{formatDateTime(step.endedAt)}</span> : null}
                    {step.status === 'FAILED' || step.status === 'BLOCKED' || step.status === 'WAITING' ? (
                      <Button variant="outline" size="sm" onClick={() => retry.mutate({ id: activeRun.id, key: step.key })} disabled={retry.isPending}>
                        <RotateCcw className="mr-1 h-3 w-3" /> Retry
                      </Button>
                    ) : null}
                  </div>
                </div>
                {step.detail ? <p className="mt-2 text-sm text-muted-foreground">{step.detail}</p> : null}
                {step.error ? <p className="mt-2 text-sm text-destructive">{step.error}</p> : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
