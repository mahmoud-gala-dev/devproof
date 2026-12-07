import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/utils';
import type { Paginated } from '../lib/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';

interface ReportRow {
  id: string;
  title: string;
  kind: string;
  version: number;
  contentHash: string;
  url: string | null;
  updatedAt: string;
}

interface ProjectRow {
  id: string;
  name: string;
}

interface GenerateResult {
  id: string;
  version: number;
  action: string;
  readiness: string;
  bytes: number;
  markdown: string;
}

export function ReportsPage(): JSX.Element {
  const queryClient = useQueryClient();
  const projects = useQuery<Paginated<ProjectRow>>({
    queryKey: ['projects', 'reports'],
    queryFn: () => api.get<Paginated<ProjectRow>>('/projects?page=1&pageSize=50'),
  });
  const [selected, setSelected] = useState('');
  const projectId = selected || projects.data?.items[0]?.id || '';
  const [clientName, setClientName] = useState('');
  const [preview, setPreview] = useState<string>('');

  const list = useQuery<{ items: ReportRow[] }>({
    queryKey: ['reports', projectId],
    queryFn: () => api.get<{ items: ReportRow[] }>(`/projects/${projectId}/reports`),
    enabled: Boolean(projectId),
  });

  const generate = useMutation({
    mutationFn: () =>
      api.post<GenerateResult>(`/projects/${projectId}/reports/generate`, {
        clientName: clientName || undefined,
      }),
    onSuccess: (result) => {
      setPreview(result.markdown);
      void queryClient.invalidateQueries({ queryKey: ['reports', projectId] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Reports</h1>
          <p className="text-sm text-muted-foreground">Every number comes from a record. What was never measured is written as not measured.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={projectId} onChange={(event) => setSelected(event.target.value)}>
            {(projects.data?.items ?? []).map((project) => (
              <option key={project.id} value={project.id}>{project.name}</option>
            ))}
          </select>
          <input
            className="rounded-md border border-input bg-background px-3 py-2 text-sm"
            placeholder="Client name (optional)"
            value={clientName}
            onChange={(event) => setClientName(event.target.value)}
          />
          <Button onClick={() => generate.mutate()} disabled={!projectId || generate.isPending}>
            {generate.isPending ? 'Building...' : 'Generate report'}
          </Button>
        </div>
      </div>

      {generate.isError ? <ErrorState message={generate.error instanceof Error ? generate.error.message : 'Report generation failed'} /> : null}
      {list.isLoading ? <LoadingBlock /> : null}
      {list.data && list.data.items.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState title="No reports yet" description="Build one from the analysis, the test runs and the captured artifacts of this project." icon={<FileText className="h-5 w-5" />} />
          </CardContent>
        </Card>
      ) : null}

      {(list.data?.items ?? []).map((report) => (
        <Card key={report.id}>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">{report.title}</CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">v{report.version}</Badge>
              <span className="text-xs text-muted-foreground">{formatDateTime(report.updatedAt)}</span>
              <a className="rounded-md border border-border px-2 py-1 text-xs" href={`/api/v1/reports/${report.id}/export?format=md`} target="_blank" rel="noreferrer">Markdown</a>
              <a className="rounded-md border border-border px-2 py-1 text-xs" href={`/api/v1/reports/${report.id}/export?format=html`} target="_blank" rel="noreferrer">HTML</a>
              <a className="rounded-md border border-border px-2 py-1 text-xs" href={`/api/v1/reports/${report.id}/export?format=pdf`} target="_blank" rel="noreferrer">PDF</a>
            </div>
          </CardHeader>
          <CardContent>
            <span className="text-xs text-muted-foreground">hash {report.contentHash.slice(0, 12)}</span>
          </CardContent>
        </Card>
      ))}

      {preview ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Latest generated report</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="max-h-[420px] overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted p-3 text-xs">{preview}</pre>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
