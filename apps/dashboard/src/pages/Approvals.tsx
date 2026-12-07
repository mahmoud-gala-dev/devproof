import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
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
  projectName?: string | null;
  projectKey?: string | null;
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
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const projects = useQuery<Paginated<ProjectRow>>({
    queryKey: ['projects', 'approvals'],
    queryFn: () => api.get<Paginated<ProjectRow>>('/projects?page=1&pageSize=50'),
  });
  const [selected, setSelected] = useState('');

  const policy = useQuery<{ items: PolicyRow[] }>({
    queryKey: ['approval-policy'],
    queryFn: () => api.get<{ items: PolicyRow[] }>('/approvals/policy'),
  });

  // Org-wide: every pending and decided request, so nothing waits behind a project picker.
  const list = useQuery<{ items: ApprovalRow[] }>({
    queryKey: ['approvals', 'all'],
    queryFn: () => api.get<{ items: ApprovalRow[] }>('/approvals?limit=100'),
  });

  const decide = useMutation({
    mutationFn: (input: { id: string; action: 'approve' | 'reject' | 'cancel' }) =>
      api.post<ApprovalRow>(`/approvals/${input.id}/${input.action}`, {}),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['approvals', 'all'] });
      void queryClient.invalidateQueries({ queryKey: ['overview'] });
    },
  });

  const items = (list.data?.items ?? []).filter((approval) => !selected || approval.projectId === selected);
  const pending = items.filter((approval) => approval.status === 'PENDING').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Approvals</h1>
          <p className="text-sm text-muted-foreground">
            Every approval binds to a content hash. Editing the content voids it.
            {items.length > 0 ? ` · ${pending} pending of ${items.length}` : ''}
          </p>
        </div>
        <select
          className="rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={selected}
          onChange={(event) => setSelected(event.target.value)}
        >
          <option value="">{t('common.all')}</option>
          {(projects.data?.items ?? []).map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </div>

      {list.isLoading ? <LoadingBlock /> : null}
      {list.isError ? <ErrorState message="Could not load approvals" /> : null}
      {list.data && items.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              title="No approval requests"
              description="Requests appear here when a module asks a human to approve exact content."
              icon={<ShieldCheck className="h-5 w-5" />}
            />
          </CardContent>
        </Card>
      ) : null}

      {items.map((approval) => (
        <Card key={approval.id}>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">
              {approval.operation} <span className="text-sm font-normal text-muted-foreground">{approval.requestingModule}</span>
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2">
              {approval.projectName ? (
                <Badge tone="outline" className="font-mono text-[10px]">
                  {approval.projectKey ?? approval.projectName}
                </Badge>
              ) : null}
              <Badge tone={tone(approval.status)}>{approval.status}</Badge>
              <Badge tone="neutral">{approval.riskLevel}</Badge>
              <span className="text-xs text-muted-foreground">expires {formatDateTime(approval.expiresAt, locale)}</span>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm">{approval.description}</p>
            <p className="text-xs text-muted-foreground">
              {approval.contentHashes.length} content hash(es), first {approval.contentHashes[0]?.slice(0, 12)}
            </p>
            {approval.status === 'PENDING' ? (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => decide.mutate({ id: approval.id, action: 'approve' })} disabled={decide.isPending}>
                  Approve
                </Button>
                <Button variant="outline" onClick={() => decide.mutate({ id: approval.id, action: 'reject' })} disabled={decide.isPending}>
                  Reject
                </Button>
                <Button variant="ghost" onClick={() => decide.mutate({ id: approval.id, action: 'cancel' })} disabled={decide.isPending}>
                  Cancel
                </Button>
              </div>
            ) : null}
            <div className="space-y-1">
              {approval.events.map((event, index) => (
                <div key={`${event.at}-${index}`} className="text-xs text-muted-foreground">
                  {event.action} · {formatDateTime(event.at, locale)} {event.comment ? `· ${event.comment}` : ''}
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
