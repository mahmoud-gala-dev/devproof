import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileText, FlaskConical, History, Settings2, Video } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { formatDateTime } from '../lib/utils';
import type { ActivityRow, Paginated, ProjectDetail } from '../lib/types';
import { ProjectForm } from '../components/projects/ProjectForm';
import { AnalysisPanel } from '../components/projects/AnalysisPanel';
import { CaptureScreenshotCard, StartTestRunCard } from '../components/projects/AgentRunActions';
import { ArtifactsPanel, TestRunsPanel } from '../components/projects/ProjectEvidence';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { ErrorState, LoadingBlock } from '../components/ui/states';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';

export function ProjectDetailPage(): JSX.Element {
  const { t, locale } = useI18n();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editOpen, setEditOpen] = useState(false);

  const project = useQuery<ProjectDetail>({
    queryKey: ['project', id],
    queryFn: () => api.get<ProjectDetail>(`/projects/${id}`),
    enabled: Boolean(id),
  });

  const activity = useQuery<Paginated<ActivityRow>>({
    queryKey: ['project', id, 'activity'],
    queryFn: () => api.get<Paginated<ActivityRow>>(`/projects/${id}/activity?page=1&pageSize=20`),
    enabled: Boolean(id),
  });

  const archive = useMutation({
    mutationFn: (restore: boolean) => api.post<ProjectDetail>(`/projects/${id}/${restore ? 'restore' : 'archive'}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['project', id] });
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['overview'] });
    },
  });

  const remove = useMutation({
    mutationFn: () => api.delete<void>(`/projects/${id}?confirm=true`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      navigate('/projects');
    },
  });

  if (project.isLoading) return <LoadingBlock rows={6} />;
  if (project.error) return <ErrorState message={project.error.message} onRetry={() => void project.refetch()} />;
  const data = project.data!;

  return (
    <div className="space-y-4">
      <Link to="/projects" className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3 w-3" /> {t('nav.projects')}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-xl font-semibold">{data.name}</h1>
            <Badge tone="outline" className="font-mono text-[10px]">
              {data.key}
            </Badge>
            <Badge tone={data.status === 'ACTIVE' ? 'success' : 'neutral'}>{data.status}</Badge>
            <Badge tone="neutral">{data.type.replaceAll('_', ' ')}</Badge>
          </div>
          <p className="max-w-2xl text-xs text-muted-foreground">{data.description || t('common.optional')}</p>
          <p className="text-[10px] text-muted-foreground">
            {t('common.client')}: {data.client?.name ?? '—'} · {t('common.updated')}: {formatDateTime(data.updatedAt, locale)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
            {t('common.edit')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => archive.mutate(Boolean(data.archivedAt))} disabled={archive.isPending}>
            {data.archivedAt ? t('common.restore') : t('common.archive')}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={remove.isPending}
            onClick={() => {
              if (window.confirm(t('projects.deleteWarning'))) remove.mutate();
            }}
          >
            {t('common.delete')}
          </Button>
        </div>
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">{t('projects.tab.overview')}</TabsTrigger>
          <TabsTrigger value="analysis">{t('projects.tab.analysis')}</TabsTrigger>
          <TabsTrigger value="testing">{t('projects.tab.testing')}</TabsTrigger>
          <TabsTrigger value="screenshots">{t('projects.tab.screenshots')}</TabsTrigger>
          <TabsTrigger value="videos">{t('projects.tab.videos')}</TabsTrigger>
          <TabsTrigger value="activity">{t('projects.tab.activity')}</TabsTrigger>
          <TabsTrigger value="settings">{t('projects.tab.settings')}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>{t('projects.overviewCounts')}</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: t('nav.qa'), value: data.counts.testRuns },
                  { label: t('nav.jobs'), value: data.counts.jobs },
                  { label: t('jobs.running'), value: data.counts.jobsRunning },
                  { label: t('jobs.artifacts'), value: data.counts.artifacts },
                ].map((item) => (
                  <div key={item.label} className="rounded-md border border-border/70 p-3">
                    <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{item.label}</p>
                    <p className="font-display text-lg font-semibold tabular-nums">{item.value}</p>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t('projects.sourcesTitle')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {data.sources.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{t('projects.noSources')}</p>
                ) : (
                  data.sources.map((source) => (
                    <div key={source.id} className="space-y-0.5 rounded-md border border-border/60 p-2">
                      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{source.kind.replaceAll('_', ' ')}</p>
                      <p className="truncate font-mono text-[11px]" dir="ltr" title={source.locator}>
                        {source.locator}
                      </p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="mt-4">
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>{t('projects.versionsTitle')}</CardTitle>
              <Badge tone="neutral">{data.currentVersion ?? t('projects.noVersion')}</Badge>
            </CardHeader>
            <CardContent className="space-y-2">
              {data.versions.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('common.empty')}</p>
              ) : (
                data.versions.map((version) => (
                  <div key={version.id} className="flex items-center justify-between gap-2 border-b border-border/50 pb-2 text-xs last:border-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {version.label}
                        {version.isCurrent ? (
                          <Badge tone="primary" className="ms-2 text-[9px]">
                            current
                          </Badge>
                        ) : null}
                      </p>
                      {version.notes ? <p className="truncate text-[11px] text-muted-foreground">{version.notes}</p> : null}
                    </div>
                    <div className="shrink-0 text-end">
                      {version.commitSha ? <p className="font-mono text-[10px] text-muted-foreground">{version.commitSha.slice(0, 8)}</p> : null}
                      <p className="text-[10px] text-muted-foreground">{formatDateTime(version.createdAt, locale)}</p>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="analysis">
          <AnalysisPanel
            projectId={data.id}
            localFolder={data.sources.find((source) => source.kind === 'LOCAL_DIRECTORY')?.locator ?? null}
          />
        </TabsContent>
        <TabsContent value="testing">
          <div className="space-y-4">
            <StartTestRunCard projectId={data.id} />
            <TestRunsPanel projectId={data.id} />
          </div>
        </TabsContent>
        <TabsContent value="screenshots">
          <div className="space-y-4">
            <CaptureScreenshotCard projectId={data.id} />
            <ArtifactsPanel projectId={data.id} kind="SCREENSHOT" />
          </div>
        </TabsContent>
        <TabsContent value="videos">
          <ArtifactsPanel projectId={data.id} kind="VIDEO" />
        </TabsContent>

        <TabsContent value="activity">
          <Card>
            <CardContent className="space-y-2 p-4">
              {activity.isLoading ? (
                <LoadingBlock rows={3} />
              ) : (activity.data?.items.length ?? 0) === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">{t('overview.noActivity')}</p>
              ) : (
                activity.data!.items.map((item) => (
                  <div key={item.id} className="flex items-start gap-2 border-b border-border/50 pb-2 text-xs last:border-0 last:pb-0">
                    <History className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 flex-1">
                      <p>{item.summary}</p>
                      <p className="text-[10px] text-muted-foreground">
                        {item.actorName ?? 'system'} · {formatDateTime(item.createdAt, locale)}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="settings">
          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                  <Settings2 className="h-3.5 w-3.5" /> {t('common.edit')}
                </Button>
                <Button variant="destructive" size="sm" onClick={() => remove.mutate()} disabled={remove.isPending}>
                  {t('common.delete')}
                </Button>
              </div>
              <div className="grid gap-2 text-[11px] text-muted-foreground sm:grid-cols-2">
                <p>
                  <FileText className="me-1 inline h-3 w-3" />
                  {t('common.created')}: {formatDateTime(data.createdAt, locale)}
                </p>
                <p>
                  <FlaskConical className="me-1 inline h-3 w-3" />
                  {t('projects.versions')}: {data.versionCount}
                </p>
                <p>
                  <Video className="me-1 inline h-3 w-3" />
                  {t('projects.sources')}: {data.sourceCount}
                </p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <ProjectForm open={editOpen} onOpenChange={setEditOpen} project={data} />
    </div>
  );
}
