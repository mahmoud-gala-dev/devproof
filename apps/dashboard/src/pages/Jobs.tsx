import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ListChecks, XCircle } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useMeta } from '../hooks/useMeta';
import { formatDateTime } from '../lib/utils';
import type { Paginated } from '../lib/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';
import { Table, TD, TH, THead, TR } from '../components/ui/table';

interface JobRow {
  id: string;
  projectId: string;
  projectName: string;
  projectKey: string;
  type: string;
  status: string;
  priority: number;
  attempts: number;
  maxAttempts: number;
  progress: number;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
}

interface LogRow {
  seq: number;
  level: string;
  message: string;
  createdAt: string;
}

const tone = (status: string): 'success' | 'danger' | 'warning' | 'primary' | 'neutral' =>
  status === 'SUCCEEDED'
    ? 'success'
    : status === 'FAILED' || status === 'BLOCKED'
      ? 'danger'
      : status === 'RUNNING'
        ? 'primary'
        : status === 'CANCELLED'
          ? 'neutral'
          : 'warning';

/** Jobs are queued from the modules; this is where you see them, read their logs and cancel them. */
export function JobsPage(): JSX.Element {
  const { t, locale } = useI18n();
  const meta = useMeta();
  const queryClient = useQueryClient();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [openLogs, setOpenLogs] = useState('');

  const jobs = useQuery<Paginated<JobRow>>({
    queryKey: ['jobs', status, page],
    queryFn: () => api.get<Paginated<JobRow>>(`/jobs?page=${page}&pageSize=20${status ? `&status=${status}` : ''}`),
    refetchInterval: 10_000,
  });

  const logs = useQuery<{ items: LogRow[] }>({
    queryKey: ['job-logs', openLogs],
    queryFn: () => api.get<{ items: LogRow[] }>(`/jobs/${openLogs}/logs`),
    enabled: Boolean(openLogs),
  });

  const cancel = useMutation({
    mutationFn: (id: string) => api.post<JobRow>(`/jobs/${id}/cancel`, {}),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['jobs'] }),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">{t('nav.jobs')}</h1>
          <p className="text-sm text-muted-foreground">
            Every queued, running and finished job. Local job types wait for a paired agent; server job types run inside the API.
          </p>
        </div>
        <select
          className="rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
          aria-label="Status"
        >
          <option value="">{t('common.all')}</option>
          {(meta.data?.jobStatuses ?? []).map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </div>

      {cancel.isError ? <p className="text-xs text-destructive">{cancel.error.message}</p> : null}
      {jobs.isLoading ? <LoadingBlock rows={4} /> : null}
      {jobs.isError ? <ErrorState message={jobs.error.message} onRetry={() => void jobs.refetch()} /> : null}

      {jobs.data && jobs.data.items.length === 0 ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState
              title="No jobs"
              description="Jobs appear here when you run an analysis, a test run, a capture or a document generation."
              icon={<ListChecks className="h-5 w-5" />}
            />
          </CardContent>
        </Card>
      ) : null}

      {jobs.data && jobs.data.items.length > 0 ? (
        <Card>
          <CardContent className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>Type</TH>
                  <TH>{t('common.project')}</TH>
                  <TH>{t('common.status')}</TH>
                  <TH>Attempts</TH>
                  <TH>{t('common.created')}</TH>
                  <TH />
                </TR>
              </THead>
              <tbody>
                {jobs.data.items.map((job) => (
                  <TR key={job.id}>
                    <TD>
                      <span className="text-xs font-medium">{job.type}</span>
                      <span className="block font-mono text-[10px] text-muted-foreground">{job.id.slice(0, 8)}</span>
                    </TD>
                    <TD className="text-[11px]">
                      <Link to={`/projects/${job.projectId}`} className="hover:text-primary">
                        {job.projectName}
                      </Link>
                    </TD>
                    <TD>
                      <Badge tone={tone(job.status)}>{job.status}</Badge>
                      {job.errorCode ? <span className="ms-1 text-[10px] text-destructive">{job.errorCode}</span> : null}
                    </TD>
                    <TD className="text-[11px] tabular-nums">
                      {job.attempts}/{job.maxAttempts}
                    </TD>
                    <TD className="text-[11px] text-muted-foreground">{formatDateTime(job.createdAt, locale)}</TD>
                    <TD>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setOpenLogs(openLogs === job.id ? '' : job.id)}
                        >
                          {openLogs === job.id ? 'Hide logs' : 'Logs'}
                        </Button>
                        {job.status === 'QUEUED' || job.status === 'RUNNING' ? (
                          <Button variant="ghost" size="sm" onClick={() => cancel.mutate(job.id)} disabled={cancel.isPending}>
                            <XCircle className="h-3.5 w-3.5" /> Cancel
                          </Button>
                        ) : null}
                      </div>
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      {openLogs ? (
        <Card>
          <CardContent className="space-y-1 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Logs</p>
            {logs.isLoading ? <LoadingBlock rows={3} /> : null}
            {logs.data && logs.data.items.length === 0 ? (
              <p className="text-xs text-muted-foreground">This job has written no log lines.</p>
            ) : null}
            {(logs.data?.items ?? []).map((line) => (
              <p key={line.seq} className="font-mono text-[10px] text-muted-foreground" dir="ltr">
                {formatDateTime(line.createdAt, locale)} {line.level} {line.message}
              </p>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {jobs.data && jobs.data.totalPages > 1 ? (
        <div className="flex items-center justify-end gap-2 text-[11px] text-muted-foreground">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
            Prev
          </Button>
          <span>
            {jobs.data.page} / {jobs.data.totalPages}
          </span>
          <Button variant="outline" size="sm" disabled={page >= jobs.data.totalPages} onClick={() => setPage((value) => value + 1)}>
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
}
