import { useQuery } from '@tanstack/react-query';
import { Activity, FolderKanban, MonitorSmartphone, ShieldCheck, TestTube2, Users } from 'lucide-react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { relativeTime } from '../lib/utils';
import { useMeta } from '../hooks/useMeta';
import type { Overview, Paginated, ProjectListItem } from '../lib/types';
import { Badge } from '../components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { ErrorState, LoadingBlock } from '../components/ui/states';

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: 'hsl(var(--success))',
  PAUSED: 'hsl(var(--warning))',
  COMPLETED: 'hsl(var(--primary))',
  ARCHIVED: 'hsl(var(--muted-foreground))',
  DRAFT: 'hsl(var(--border))',
};

function Stat({ label, value, hint, icon }: { label: string; value: number | string; hint?: string; icon: JSX.Element }): JSX.Element {
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-3 p-4">
        <div className="space-y-1">
          <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className="font-display text-2xl font-semibold tabular-nums">{value}</p>
          {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
        </div>
        <div className="rounded-md bg-muted/60 p-2 text-muted-foreground">{icon}</div>
      </CardContent>
    </Card>
  );
}

export function OverviewPage(): JSX.Element {
  const { t, locale } = useI18n();
  const meta = useMeta();
  const overview = useQuery<Overview>({ queryKey: ['overview'], queryFn: () => api.get<Overview>('/overview') });
  const projects = useQuery<Paginated<ProjectListItem>>({
    queryKey: ['projects', 'breakdown'],
    queryFn: () => api.get<Paginated<ProjectListItem>>('/projects?page=1&pageSize=100'),
  });

  if (overview.isLoading) return <LoadingBlock rows={5} />;
  if (overview.error) return <ErrorState message={overview.error.message} onRetry={() => void overview.refetch()} />;
  const data = overview.data!;

  const breakdown = Object.entries(
    (projects.data?.items ?? []).reduce<Record<string, number>>((acc, project) => {
      acc[project.status] = (acc[project.status] ?? 0) + 1;
      return acc;
    }, {}),
  ).map(([name, value]) => ({ name, value }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-xl font-semibold">{t('overview.title')}</h1>
          <p className="text-xs text-muted-foreground">{t('overview.subtitle')}</p>
        </div>
        <Badge tone="primary">
          {meta.data
            ? `Part ${meta.data.phase.part} · Phase ${meta.data.phase.implemented[meta.data.phase.implemented.length - 1] ?? '—'}`
            : 'DevProof'}
        </Badge>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label={t('overview.totalProjects')} value={data.projects.total} hint={`${data.projects.active} active · ${data.projects.archived} archived`} icon={<FolderKanban className="h-4 w-4" />} />
        <Stat label={t('overview.clients')} value={data.clients.total} icon={<Users className="h-4 w-4" />} />
        <Stat label={t('overview.connectedAgents')} value={data.agents.total} hint={`${data.agents.online} online`} icon={<MonitorSmartphone className="h-4 w-4" />} />
        <Stat label={t('overview.pendingJobs')} value={data.jobs.queued + data.jobs.running} hint={`${data.jobs.failed} failed`} icon={<Activity className="h-4 w-4" />} />
        <Stat label={t('overview.testRuns')} value={data.tests.runs} hint={`${data.tests.artifacts} artifacts`} icon={<TestTube2 className="h-4 w-4" />} />
        <Stat label={t('overview.failedTests')} value={data.tests.failedResults} icon={<TestTube2 className="h-4 w-4" />} />
        <Stat label={t('overview.pendingApprovals')} value={data.pendingApprovals} icon={<ShieldCheck className="h-4 w-4" />} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <Card className="min-w-0 lg:col-span-1">
          <CardHeader>
            <CardTitle>{t('overview.statusBreakdown')}</CardTitle>
          </CardHeader>
          <CardContent className="h-56">
            {breakdown.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={breakdown} dataKey="value" nameKey="name" innerRadius={45} outerRadius={75} paddingAngle={2} stroke="none">
                    {breakdown.map((entry) => (
                      <Cell key={entry.name} fill={STATUS_COLORS[entry.name] ?? 'hsl(var(--primary))'} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{ background: 'hsl(var(--surface))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12 }}
                    labelStyle={{ color: 'hsl(var(--foreground))' }}
                  />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <p className="grid h-full place-items-center text-xs text-muted-foreground">{t('common.empty')}</p>
            )}
            <div className="mt-2 flex flex-wrap gap-2">
              {breakdown.map((entry) => (
                <span key={entry.name} className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                  <span className="h-2 w-2 rounded-full" style={{ background: STATUS_COLORS[entry.name] ?? 'hsl(var(--primary))' }} />
                  {entry.name} ({entry.value})
                </span>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle>{t('overview.recentActivity')}</CardTitle>
            <Link to="/activity" className="text-[11px] font-medium text-primary hover:underline">
              {t('nav.activity')}
            </Link>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.recentActivity.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">{t('overview.noActivity')}</p>
            ) : (
              data.recentActivity.slice(0, 8).map((item) => (
                <div key={item.id} className="flex items-start gap-2 border-b border-border/50 pb-2 last:border-0 last:pb-0">
                  <Badge tone="outline" className="mt-0.5 shrink-0 font-mono text-[9px]">
                    {item.action}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs">{item.summary}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {item.actorName ?? 'system'} · {relativeTime(item.createdAt, locale)}
                    </p>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="p-4 text-xs text-muted-foreground">{t('overview.part2Note')}</CardContent>
      </Card>
    </div>
  );
}
