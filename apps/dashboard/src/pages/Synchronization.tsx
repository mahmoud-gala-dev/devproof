import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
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

interface SyncStatus {
  projectId: string;
  artifacts: number;
  synced: number;
  pending: number;
  failed: number;
  conflictsOpen: number;
  lastSyncAt: string | null;
  hasSynced: boolean;
}

interface SyncRecord {
  id: string;
  entityType: string;
  entityId: string;
  direction: string;
  state: string;
  contentHash: string | null;
  attempts: number;
  error: string | null;
  at: string;
}

interface ConflictRow {
  id: string;
  externalKey: string;
  localHash: string;
  cloudHash: string;
  localVersion: number;
  cloudVersion: number;
  reason: string;
  state: string;
  resolution: string | null;
  resolvedAt: string | null;
}

function Stat({ label, value }: { label: string; value: string | number }): JSX.Element {
  return (
    <div className="rounded-lg border border-border p-4">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

export function SynchronizationPage(): JSX.Element {
  const queryClient = useQueryClient();
  const projects = useQuery<Paginated<ProjectRow>>({
    queryKey: ['projects', 'sync'],
    queryFn: () => api.get<Paginated<ProjectRow>>('/projects?page=1&pageSize=50'),
  });
  const [selected, setSelected] = useState('');
  const projectId = selected || projects.data?.items[0]?.id || '';

  const status = useQuery<SyncStatus>({
    queryKey: ['sync-status', projectId],
    queryFn: () => api.get<SyncStatus>(`/synchronization/status?projectId=${projectId}`),
    enabled: Boolean(projectId),
  });
  const history = useQuery<{ items: SyncRecord[] }>({
    queryKey: ['sync-records', projectId],
    queryFn: () => api.get<{ items: SyncRecord[] }>(`/synchronization/records?projectId=${projectId}&limit=25`),
    enabled: Boolean(projectId),
  });
  const conflicts = useQuery<{ items: ConflictRow[] }>({
    queryKey: ['sync-conflicts', projectId],
    queryFn: () => api.get<{ items: ConflictRow[] }>(`/sync-conflicts?projectId=${projectId}`),
    enabled: Boolean(projectId),
  });

  const resolve = useMutation({
    mutationFn: (input: { id: string; resolution: 'KEEP_LOCAL' | 'KEEP_CLOUD' | 'KEEP_BOTH' }) =>
      api.post(`/sync-conflicts/${input.id}/resolve`, { resolution: input.resolution }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sync-conflicts', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['sync-status', projectId] });
    },
  });

  const openConflicts = (conflicts.data?.items ?? []).filter((row) => row.state === 'OPEN');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Synchronization</h1>
          <p className="text-sm text-muted-foreground">
            Only items you select are synchronized. Every upload is verified by content hash, and the cloud copy is never overwritten silently.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={projectId} onChange={(event) => setSelected(event.target.value)}>
            {(projects.data?.items ?? []).map((project) => (
              <option key={project.id} value={project.id}>{project.name}</option>
            ))}
          </select>
          <Button
            variant="outline"
            onClick={() => {
              void queryClient.invalidateQueries({ queryKey: ['sync-status', projectId] });
              void queryClient.invalidateQueries({ queryKey: ['sync-records', projectId] });
              void queryClient.invalidateQueries({ queryKey: ['sync-conflicts', projectId] });
            }}
          >
            <RefreshCw className="mr-2 h-4 w-4" /> Refresh
          </Button>
        </div>
      </div>

      {status.isError ? <ErrorState message={status.error instanceof Error ? status.error.message : 'Could not read sync status'} /> : null}
      {status.isLoading ? <LoadingBlock /> : null}

      {status.data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Stat label="Artifacts stored" value={status.data.artifacts} />
          <Stat label="Synchronized" value={status.data.synced} />
          <Stat label="Pending" value={status.data.pending} />
          <Stat label="Failed" value={status.data.failed} />
          <Stat label="Open conflicts" value={status.data.conflictsOpen} />
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Conflicts
            {openConflicts.length > 0 ? <Badge tone="warning">{openConflicts.length} open</Badge> : null}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {conflicts.isLoading ? <LoadingBlock /> : null}
          {!conflicts.isLoading && (conflicts.data?.items ?? []).length === 0 ? (
            <EmptyState title="No conflicts" description="Local and cloud content agree for this project." />
          ) : null}
          <div className="space-y-3">
            {(conflicts.data?.items ?? []).map((row) => (
              <div key={row.id} className="rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{row.externalKey}</p>
                  <Badge tone={row.state === 'OPEN' ? 'warning' : 'success'}>
                    {row.state === 'OPEN' ? 'Needs a decision' : `Resolved: ${row.resolution ?? 'recorded'}`}
                  </Badge>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{row.reason}</p>
                <p className="mt-1 font-mono text-xs text-muted-foreground">
                  local v{row.localVersion} {row.localHash.slice(0, 12)} · cloud v{row.cloudVersion} {row.cloudHash.slice(0, 12)}
                </p>
                {row.state === 'OPEN' ? (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => resolve.mutate({ id: row.id, resolution: 'KEEP_CLOUD' })} disabled={resolve.isPending}>
                      Keep the cloud copy
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => resolve.mutate({ id: row.id, resolution: 'KEEP_LOCAL' })} disabled={resolve.isPending}>
                      Keep the local copy
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => resolve.mutate({ id: row.id, resolution: 'KEEP_BOTH' })} disabled={resolve.isPending}>
                      Keep both
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          {resolve.isError ? <ErrorState message={resolve.error instanceof Error ? resolve.error.message : 'Could not record the decision'} /> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Sync history</CardTitle>
        </CardHeader>
        <CardContent>
          {history.isLoading ? <LoadingBlock /> : null}
          {!history.isLoading && (history.data?.items ?? []).length === 0 ? (
            <EmptyState title="Nothing synchronized yet" description="Uploads and downloads appear here as they happen." />
          ) : null}
          {(history.data?.items ?? []).length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="py-2 pr-3">When</th>
                    <th className="py-2 pr-3">Item</th>
                    <th className="py-2 pr-3">Direction</th>
                    <th className="py-2 pr-3">State</th>
                    <th className="py-2 pr-3">Content hash</th>
                    <th className="py-2">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {(history.data?.items ?? []).map((row) => (
                    <tr key={row.id} className="border-t border-border">
                      <td className="py-2 pr-3 whitespace-nowrap">{formatDateTime(row.at)}</td>
                      <td className="py-2 pr-3 font-mono text-xs">{row.entityId.slice(0, 8)}</td>
                      <td className="py-2 pr-3">{row.direction}</td>
                      <td className="py-2 pr-3">
                        <Badge tone={row.state === 'SYNCED' ? 'success' : row.state === 'FAILED' ? 'danger' : 'warning'}>{row.state}</Badge>
                      </td>
                      <td className="py-2 pr-3 font-mono text-xs">{row.contentHash ? row.contentHash.slice(0, 12) : 'not recorded'}</td>
                      <td className="py-2 text-xs text-muted-foreground">{row.error ?? 'ok'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
