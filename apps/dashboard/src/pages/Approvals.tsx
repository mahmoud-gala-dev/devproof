import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/utils';
import type { Paginated } from '../lib/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';

interface ApprovalEvent {
  action: string;
  comment: string | null;
  at: string;
}

interface ApprovalRow {
  id: string;
  projectId: string;
  operation: string;
  description: string;
  status: string;
  riskLevel: string;
  requestingModule: string;
  contentHashes: string[];
  expiresAt: string;
  reviewComment: string | null;
  createdAt: string;
  events: ApprovalEvent[];
}

interface PolicyRow {
  operation: string;
  level: string;
  risk: string;
  summary: string;
}

interface ProjectRow {
  id: string;
  name: string;
}

const tone = (status: string): 'success' | 'danger' | 'warning' | 'neutral' =>
  status === 'APPROVED' ? 'success' : status === 'REJECTED' ? 'danger' : status === 'PENDING' ? 'warning' : 'neutral';

export function ApprovalsPage(): JSX.Element {
  const queryClient = useQueryClient();
  const projects = useQuery<Paginated<ProjectRow>>({
    queryKey: ['projects', 'approvals'],
    queryFn: () => api.get<Paginated<ProjectRow>>('/projects?page=1&pageSize=50'),
  });
  const [selected, setSelected] = useState('');
  const projectId = selected || projects.data?.items[0]?.id || '';

  const policy = useQuery<{ items: PolicyRow[] }>({
    queryKey: ['approval-policy'],
    queryFn: () => api.get<{ items: PolicyRow[] }>('/approvals/policy'),
  });

  const list = useQuery<{ items: ApprovalRow[] }>({
    queryKey: ['approvals', projectId],
    queryFn: () => api.get<{ items: ApprovalRow[] }>(`/projects/${projectId}/approvals`),
    enabled: Boolean(projectId),
  });

  const decide = useMutation({
    mutationFn: (input: { id: string; action: 'approve' | 'reject' | 'cancel' }) =>
      api.post<ApprovalRow>(`/approvals/${input.id}/${input.action}`, {}),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['approvals', projectId] }),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Approvals</h1>
          <p className="text-sm text-muted-foreground">Every approval binds to a content hash. Editing the content voids it.</p>
        </div>
        <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={projectId} onChange={(event) => setSelected(event.target.value)}>
          {(projects.data?.items ?? []).map((project) => (
            <option key={project.id} value={project.id}>{project.name}</option>
          ))}
        </select>
      </div>

      {list.isLoading ? <LoadingBlock /> : null}
      {list.isError ? <ErrorState message="Could not load approvals" /> : null}
      {list.data && list.data.items.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState title="No approval requests" description="Requests appear here when a module asks a human to approve exact content." icon={<ShieldCheck className="h-5 w-5" />} />
          </CardContent>
        </Card>
      ) : null}

      {(list.data?.items ?? []).map((approval) => (
        <Card key={approval.id}>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">
              {approval.operation} <span className="text-sm font-normal text-muted-foreground">{approval.requestingModule}</span>
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={tone(approval.status)}>{approval.status}</Badge>
              <Badge tone="neutral">{approval.riskLevel}</Badge>
              <span className="text-xs text-muted-foreground">expires {formatDateTime(approval.expiresAt)}</span>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm">{approval.description}</p>
            <p className="text-xs text-muted-foreground">
              {approval.contentHashes.length} content hash(es), first {approval.contentHashes[0]?.slice(0, 12)}
            </p>
            {approval.status === 'PENDING' ? (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => decide.mutate({ id: approval.id, action: 'approve' })} disabled={decide.isPending}>Approve</Button>
                <Button variant="outline" onClick={() => decide.mutate({ id: approval.id, action: 'reject' })} disabled={decide.isPending}>Reject</Button>
                <Button variant="ghost" onClick={() => decide.mutate({ id: approval.id, action: 'cancel' })} disabled={decide.isPending}>Cancel</Button>
              </div>
            ) : null}
            <div className="space-y-1">
              {approval.events.map((event, index) => (
                <div key={`${event.at}-${index}`} className="text-xs text-muted-foreground">
                  {event.action} · {formatDateTime(event.at)} {event.comment ? `· ${event.comment}` : ''}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Permission levels</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {(policy.data?.items ?? []).map((row) => (
            <div key={row.operation} className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 py-1 last:border-0">
              <span className="font-mono text-xs">{row.operation}</span>
              <span className="text-xs text-muted-foreground">{row.summary}</span>
              <Badge tone={row.level === 'MANDATORY' ? 'danger' : row.level === 'POLICY_CONTROLLED' ? 'warning' : 'success'}>{row.level}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
