import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/utils';
import type { Paginated } from '../lib/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';

interface ProjectRow { id: string; name: string }
interface ArtifactRow { id: string; kind: string; originalName: string; byteSize: number; createdAt: string }
interface PortalRow {
  id: string;
  title: string;
  companyName: string | null;
  state: string;
  fileCount: number;
  hasPassword: boolean;
  publishedAt: string | null;
  expiresAt: string | null;
}
interface PublishResult {
  published: Array<{ artifactId: string; approvalId: string }>;
  rejected: Array<{ artifactId: string; reason: string }>;
}

export function ClientPortalsPage(): JSX.Element {
  const queryClient = useQueryClient();
  const projects = useQuery<Paginated<ProjectRow>>({
    queryKey: ['projects', 'portals'],
    queryFn: () => api.get<Paginated<ProjectRow>>('/projects?page=1&pageSize=50'),
  });
  const [selected, setSelected] = useState('');
  const projectId = selected || projects.data?.items[0]?.id || '';
  const [title, setTitle] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [introduction, setIntroduction] = useState('');
  const [accentColor, setAccentColor] = useState('#22c55e');
  const [picked, setPicked] = useState<string[]>([]);
  const [issuedUrl, setIssuedUrl] = useState('');
  const [publishResult, setPublishResult] = useState<PublishResult | null>(null);

  const portals = useQuery<{ items: PortalRow[] }>({
    queryKey: ['portals', projectId],
    queryFn: () => api.get<{ items: PortalRow[] }>(`/client-portals?projectId=${projectId}`),
    enabled: Boolean(projectId),
  });
  const artifacts = useQuery<{ items: ArtifactRow[] }>({
    queryKey: ['artifacts', projectId],
    queryFn: () => api.get<{ items: ArtifactRow[] }>(`/projects/${projectId}/artifacts`),
    enabled: Boolean(projectId),
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['portals', projectId] });
  };

  const create = useMutation({
    mutationFn: () =>
      api.post<PortalRow>(`/projects/${projectId}/portals`, {
        title: title || `${projects.data?.items.find((p) => p.id === projectId)?.name ?? 'Project'} delivery`,
        companyName: companyName || undefined,
        introduction: introduction || undefined,
        accentColor,
      }),
    onSuccess: () => {
      setTitle('');
      setIntroduction('');
      refresh();
    },
  });

  const publish = useMutation({
    mutationFn: (portalId: string) => api.post<PublishResult>(`/client-portals/${portalId}/publish`, { artifactIds: picked }),
    onSuccess: (result) => {
      setPublishResult(result);
      setPicked([]);
      refresh();
    },
  });

  const issue = useMutation({
    mutationFn: (portalId: string) => api.post<{ url: string; token: string }>(`/client-portals/${portalId}/access`, { label: 'client link' }),
    onSuccess: (result) => {
      setIssuedUrl(`${window.location.origin.replace(':5173', ':5174')}${result.url}`);
      refresh();
    },
  });

  const revoke = useMutation({
    mutationFn: (portalId: string) => api.post(`/client-portals/${portalId}/revoke`, {}),
    onSuccess: refresh,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Client Portals</h1>
          <p className="text-sm text-muted-foreground">A client sees only what was approved. Links expire, revoke and are logged.</p>
        </div>
        <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={projectId} onChange={(event) => setSelected(event.target.value)}>
          {(projects.data?.items ?? []).map((project) => (
            <option key={project.id} value={project.id}>{project.name}</option>
          ))}
        </select>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>New portal</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <input className="rounded-md border border-input bg-background px-3 py-2 text-sm" placeholder="Portal title" value={title} onChange={(event) => setTitle(event.target.value)} />
            <input className="rounded-md border border-input bg-background px-3 py-2 text-sm" placeholder="Client company" value={companyName} onChange={(event) => setCompanyName(event.target.value)} />
          </div>
          <textarea className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" rows={3} placeholder="Introduction for the client" value={introduction} onChange={(event) => setIntroduction(event.target.value)} />
          <div className="flex items-center gap-3">
            <label className="text-sm text-muted-foreground" htmlFor="accent">Accent</label>
            <input id="accent" type="color" value={accentColor} onChange={(event) => setAccentColor(event.target.value)} />
            <Button onClick={() => create.mutate()} disabled={!projectId || create.isPending}>
              {create.isPending ? 'Creating...' : 'Create draft portal'}
            </Button>
          </div>
          {create.isError ? <ErrorState message={create.error instanceof Error ? create.error.message : 'Could not create the portal'} /> : null}
        </CardContent>
      </Card>

      {portals.isLoading ? <LoadingBlock /> : null}
      {!portals.isLoading && (portals.data?.items ?? []).length === 0 ? (
        <EmptyState title="No portals yet" description="Create a draft, publish approved artifacts, then issue a link." />
      ) : null}

      {(portals.data?.items ?? []).map((portal) => (
        <Card key={portal.id}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              {portal.title}
              <Badge tone={portal.state === 'PUBLISHED' ? 'success' : portal.state === 'REVOKED' ? 'danger' : portal.state === 'EXPIRED' ? 'warning' : 'neutral'}>{portal.state}</Badge>
              <Badge tone="neutral">{portal.fileCount} files</Badge>
              {portal.hasPassword ? <Badge tone="warning">password</Badge> : null}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {portal.companyName ?? 'No client name'} · published {portal.publishedAt ? formatDateTime(portal.publishedAt) : 'not yet'}
            </p>

            <div>
              <p className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">Publish approved artifacts</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {(artifacts.data?.items ?? []).filter((artifact) => artifact.kind !== 'LOG' && artifact.kind !== 'OTHER').map((artifact) => (
                  <label key={artifact.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={picked.includes(artifact.id)}
                      onChange={(event) => setPicked(event.target.checked ? [...picked, artifact.id] : picked.filter((id) => id !== artifact.id))}
                    />
                    <span className="truncate">{artifact.originalName}</span>
                    <Badge tone="neutral">{artifact.kind}</Badge>
                  </label>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => publish.mutate(portal.id)} disabled={picked.length === 0 || publish.isPending}>
                  Publish selected
                </Button>
                <Button size="sm" variant="outline" onClick={() => issue.mutate(portal.id)} disabled={issue.isPending}>
                  Issue client link
                </Button>
                <Button size="sm" variant="outline" onClick={() => revoke.mutate(portal.id)} disabled={revoke.isPending}>
                  Revoke portal
                </Button>
              </div>
            </div>

            {publishResult && publish.isSuccess ? (
              <p className="text-xs text-muted-foreground">
                Published {publishResult.published.length}
                {publishResult.rejected.length > 0 ? ` · refused ${publishResult.rejected.map((row) => row.reason).join(', ')}` : ''}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ))}

      {publish.isError ? <ErrorState message={publish.error instanceof Error ? publish.error.message : 'Nothing was published'} /> : null}
      {revoke.isError ? <ErrorState message={revoke.error instanceof Error ? revoke.error.message : 'Could not revoke'} /> : null}

      {issuedUrl ? (
        <Card>
          <CardHeader>
            <CardTitle>Client link (shown once)</CardTitle>
          </CardHeader>
          <CardContent>
            <code className="block break-all rounded-md border border-border bg-muted/40 p-3 text-xs">{issuedUrl}</code>
            <p className="mt-2 text-xs text-muted-foreground">Only the hash of this token is stored. Revoke it here if it is forwarded by mistake.</p>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
