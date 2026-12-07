import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/utils';
import type { Paginated } from '../lib/types';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';

interface ArtifactRow {
  id: string;
  kind: string;
  mimeType: string;
  byteSize: number;
  originalName: string;
  url: string;
  createdAt: string;
}

interface ProjectRow {
  id: string;
  name: string;
}

export function DemoStudioPage(): JSX.Element {
  const projects = useQuery<Paginated<ProjectRow>>({
    queryKey: ['projects', 'demo'],
    queryFn: () => api.get<Paginated<ProjectRow>>('/projects?page=1&pageSize=50'),
  });
  const [selected, setSelected] = useState<string>('');
  const projectId = selected || projects.data?.items[0]?.id || '';

  const artifacts = useQuery<{ items: ArtifactRow[] }>({
    queryKey: ['artifacts', projectId, 'demo'],
    queryFn: () => api.get<{ items: ArtifactRow[] }>(`/projects/${projectId}/artifacts?limit=100`),
    enabled: Boolean(projectId),
  });

  const items = artifacts.data?.items ?? [];
  const videos = items.filter((item) => item.kind === 'VIDEO' || item.mimeType.startsWith('video/'));
  const shots = items.filter((item) => item.kind === 'SCREENSHOT' || item.mimeType.startsWith('image/'));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Demo studio</h1>
          <p className="text-sm text-muted-foreground">Screenshots and recordings your agent captured, straight from the run.</p>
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

      {artifacts.isLoading ? <LoadingBlock /> : null}
      {artifacts.isError ? <ErrorState message="Could not load artifacts" /> : null}
      {artifacts.data && items.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState title="Nothing captured yet" description="Queue a SCREENSHOT_CAPTURE or VIDEO_RECORDING job; the result is uploaded and shown here." />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Videos</CardTitle>
        </CardHeader>
        <CardContent>
          {videos.length === 0 ? (
            <p className="text-sm text-muted-foreground">No recordings yet.</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {videos.map((video) => (
                <figure key={video.id} className="min-w-0 space-y-1">
                  <video controls src={video.url} className="w-full rounded-md border border-border" />
                  <figcaption className="truncate text-xs text-muted-foreground">
                    {video.originalName} · {Math.round(video.byteSize / 1024)} KB · {formatDateTime(video.createdAt)}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Screenshots</CardTitle>
        </CardHeader>
        <CardContent>
          {shots.length === 0 ? (
            <p className="text-sm text-muted-foreground">No screenshots yet.</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shots.map((shot) => (
                <figure key={shot.id} className="min-w-0 space-y-1">
                  <img src={shot.url} alt={shot.originalName} className="w-full rounded-md border border-border" />
                  <figcaption className="truncate text-xs text-muted-foreground">
                    {shot.originalName} · {formatDateTime(shot.createdAt)}
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
