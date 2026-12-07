import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Paginated } from '../lib/types';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';

interface DocumentRow {
  id: string;
  category: string;
  title: string;
  version: number;
  content: string;
  contentHash: string;
  editedByHuman: boolean;
  updatedAt: string;
}

interface ProjectRow {
  id: string;
  name: string;
}

export function DocumentationPage(): JSX.Element {
  const queryClient = useQueryClient();
  const projects = useQuery<Paginated<ProjectRow>>({
    queryKey: ['projects', 'docs'],
    queryFn: () => api.get<Paginated<ProjectRow>>('/projects?page=1&pageSize=50'),
  });
  const [selected, setSelected] = useState('');
  const projectId = selected || projects.data?.items[0]?.id || '';
  const [activeId, setActiveId] = useState('');
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState<string>('');

  const docs = useQuery<{ items: DocumentRow[] }>({
    queryKey: ['documents', projectId],
    queryFn: () => api.get<{ items: DocumentRow[] }>(`/projects/${projectId}/documents`),
    enabled: Boolean(projectId),
  });

  const active = (docs.data?.items ?? []).find((item) => item.id === activeId) ?? docs.data?.items[0];
  useEffect(() => {
    if (active) setDraft(active.content);
  }, [active?.id, active?.version]);

  const generate = useMutation({
    mutationFn: () => api.post<{ items: Array<{ category: string; action: string; message?: string }> }>(`/projects/${projectId}/documents/generate`, { force: false }),
    onSuccess: (result) => {
      const conflicts = result.items.filter((item) => item.action === 'CONFLICT');
      setNotice(
        conflicts.length > 0
          ? `${conflicts.length} document(s) were edited by hand and were not overwritten: ${conflicts.map((item) => item.category).join(', ')}`
          : `Generated: ${result.items.map((item) => `${item.category} ${item.action}`).join(', ')}`,
      );
      void queryClient.invalidateQueries({ queryKey: ['documents', projectId] });
    },
    onError: (error) => setNotice(error instanceof Error ? error.message : 'Generation failed'),
  });

  const save = useMutation({
    mutationFn: () => api.put<DocumentRow>(`/documents/${active?.id}`, { content: draft }),
    onSuccess: () => {
      setNotice('Saved as a new version.');
      void queryClient.invalidateQueries({ queryKey: ['documents', projectId] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Documentation</h1>
          <p className="text-sm text-muted-foreground">Generated from the project analysis. Hand edits are versioned and never overwritten silently.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={projectId}
            onChange={(event) => setSelected(event.target.value)}
          >
            {(projects.data?.items ?? []).map((project) => (
              <option key={project.id} value={project.id}>{project.name}</option>
            ))}
          </select>
          <Button onClick={() => generate.mutate()} disabled={!projectId || generate.isPending}>
            {generate.isPending ? 'Generating...' : 'Generate documents'}
          </Button>
        </div>
      </div>

      {notice ? <p className="rounded-md border border-border bg-muted px-3 py-2 text-sm">{notice}</p> : null}
      {docs.isLoading ? <LoadingBlock /> : null}
      {docs.isError ? <ErrorState message="Could not load documents" /> : null}

      {docs.data && docs.data.items.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState title="No documents yet" description="Generate the technical, functional, developer and client documents from the latest analysis." icon={<FileText className="h-5 w-5" />} />
          </CardContent>
        </Card>
      ) : null}

      {(docs.data?.items ?? []).length > 0 ? (
        <div className="grid gap-4 lg:grid-cols-[220px_1fr]">
          <div className="space-y-1">
            {(docs.data?.items ?? []).map((item) => (
              <button
                key={item.id}
                onClick={() => setActiveId(item.id)}
                className={`w-full rounded-md px-3 py-2 text-left text-sm ${active?.id === item.id ? 'bg-muted font-medium' : 'hover:bg-muted/60'}`}
              >
                <div className="truncate">{item.category}</div>
                <div className="text-xs text-muted-foreground">
                  v{item.version} {item.editedByHuman ? '· edited' : ''}
                </div>
              </button>
            ))}
          </div>
          <Card className="min-w-0">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">{active?.title}</CardTitle>
              <div className="flex flex-wrap gap-2">
                <a className="rounded-md border border-border px-2 py-1 text-xs" href={`/api/v1/documents/${active?.id}/export?format=md`} target="_blank" rel="noreferrer">Markdown</a>
                <a className="rounded-md border border-border px-2 py-1 text-xs" href={`/api/v1/documents/${active?.id}/export?format=html`} target="_blank" rel="noreferrer">HTML</a>
                <a className="rounded-md border border-border px-2 py-1 text-xs" href={`/api/v1/documents/${active?.id}/export?format=pdf`} target="_blank" rel="noreferrer">PDF</a>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              <textarea
                className="h-[420px] w-full rounded-md border border-input bg-background p-3 font-mono text-xs"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
              />
              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={() => save.mutate()} disabled={!active || save.isPending || draft === active?.content}>
                  {save.isPending ? 'Saving...' : 'Save as new version'}
                </Button>
                <span className="text-xs text-muted-foreground">hash {active?.contentHash.slice(0, 12)}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
