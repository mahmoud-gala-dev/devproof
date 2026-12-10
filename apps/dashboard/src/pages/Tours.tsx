import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Compass } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { formatDateTime } from '../lib/utils';
import type { Paginated } from '../lib/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';
import { GenerateCard, type GenerationOutcome, type GenerationPreviewData } from '../components/tour/GenerateCard';
import { TourKeysCard } from '../components/tour/TourKeysCard';
import { TourAnalyticsCard } from '../components/tour/TourAnalyticsCard';
import { TourPublishCard } from '../components/tour/TourPublishCard';
import { TourValidationCard } from '../components/tour/TourValidationCard';

interface ProjectRow {
  id: string;
  name: string;
}

interface VersionRow {
  id: string;
  label: string;
  isCurrent: boolean;
}

interface TourRow {
  id: string;
  key: string;
  name: string;
  kind: string;
  status: string;
  defaultLocale: string;
  versionId: string | null;
  versionNumber: number | null;
  versionStatus: string | null;
  stepCount: number;
  lastValidationStatus: string | null;
  updatedAt: string;
}

interface TourStepRow {
  id: string;
  position: number;
  kind: string;
  route: string;
  selector: { primary: string; fallbacks: string[] };
  targetLabel: string | null;
  title: Record<string, string>;
}

interface ScanRunRow {
  id: string;
  status: string;
  baseUrl: string;
  pageCount: number;
  elementCount: number;
  reason: string | null;
  createdAt: string;
}

interface TourDetailResponse {
  tour: { id: string; name: string; kind: string; defaultLocale: string; projectVersionId: string };
  version: { id: string; versionNumber: number; status: string; contentHash: string; projectVersionLabel: string | null };
  steps: TourStepRow[];
}

const KINDS = ['EXECUTIVE', 'ADMIN', 'TRAINING', 'CUSTOMER', 'TECHNICAL', 'SALES'] as const;

function validationTone(status: string | null): 'success' | 'danger' | 'neutral' | 'warning' {
  if (status === 'PASSED') return 'success';
  if (status === 'FAILED') return 'danger';
  if (status === 'BLOCKED') return 'warning';
  return 'neutral';
}

/**
 * The tour list and the manual path into a tour. This page never plays a tour:
 * the player runs where the application runs, and a preview that pretended
 * otherwise would be the exact kind of fake this product exists to avoid.
 */
export function ToursPage(): JSX.Element {
  const { t, locale } = useI18n();
  const queryClient = useQueryClient();
  const [selectedProject, setSelectedProject] = useState('');
  const [selectedTour, setSelectedTour] = useState('');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<(typeof KINDS)[number]>('CUSTOMER');
  const [defaultLocale, setDefaultLocale] = useState<'en' | 'ar'>(locale === 'ar' ? 'ar' : 'en');
  const [genKind, setGenKind] = useState('');
  const [genLocale, setGenLocale] = useState<'en' | 'ar'>('en');
  const [genOutcome, setGenOutcome] = useState<GenerationOutcome | null>(null);

  const projects = useQuery<Paginated<ProjectRow>>({
    queryKey: ['projects', 'tours'],
    queryFn: () => api.get<Paginated<ProjectRow>>('/projects?page=1&pageSize=50'),
  });
  const projectId = selectedProject || projects.data?.items[0]?.id || '';

  const versions = useQuery<{ items: VersionRow[] }>({
    queryKey: ['project-versions', projectId, 'tours'],
    queryFn: () => api.get<{ items: VersionRow[] }>(`/projects/${projectId}/versions`),
    enabled: Boolean(projectId),
  });

  const tours = useQuery<{ items: TourRow[] }>({
    queryKey: ['tours', projectId],
    queryFn: () => api.get<{ items: TourRow[] }>(`/projects/${projectId}/tours`),
    enabled: Boolean(projectId),
  });

  const scans = useQuery<{ items: ScanRunRow[] }>({
    queryKey: ['tour-scans', projectId],
    queryFn: () => api.get<{ items: ScanRunRow[] }>(`/projects/${projectId}/tour-scans`),
    enabled: Boolean(projectId),
  });

  const tourId = selectedTour || tours.data?.items[0]?.id || '';
  const detail = useQuery<TourDetailResponse>({
    queryKey: ['tour', tourId],
    queryFn: () => api.get<TourDetailResponse>(`/tours/${tourId}`),
    enabled: Boolean(tourId),
  });

  const effectiveKind = genKind || detail.data?.tour.kind || 'CUSTOMER';

  const preview = useQuery<GenerationPreviewData>({
    queryKey: ['tour-generation-preview', projectId, effectiveKind, genLocale],
    queryFn: () =>
      api.get<GenerationPreviewData>(
        `/projects/${projectId}/tours/generation-preview?kind=${effectiveKind}&locale=${genLocale}`,
      ),
    enabled: Boolean(projectId),
  });

  const generate = useMutation({
    mutationFn: async (): Promise<GenerationOutcome> => {
      const run = await api.post<{ job: { status: string }; cloudRun: GenerationOutcome }>(
        `/projects/${projectId}/tours/${tourId}/generate`,
        { kind: effectiveKind, locale: genLocale },
      );
      return run.cloudRun;
    },
    onSuccess: (created) => {
      setGenOutcome(created);
      void queryClient.invalidateQueries({ queryKey: ['tour', tourId] });
      void queryClient.invalidateQueries({ queryKey: ['tours', projectId] });
      void queryClient.invalidateQueries({ queryKey: ['tour-generation-preview', projectId] });
    },
    onError: (error: Error) => setGenOutcome({ status: 'FAILED', summary: error.message }),
  });

  const createVersion = useMutation({
    mutationFn: () => api.post<{ id: string }>(`/projects/${projectId}/versions`, { label: 'v1', notes: 'Created so a tour can be tied to a build' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['project-versions', projectId, 'tours'] });
    },
  });

  const createTour = useMutation({
    mutationFn: () =>
      api.post<TourDetailResponse>(`/projects/${projectId}/tours`, {
        name,
        kind,
        defaultLocale,
      }),
    onSuccess: (created) => {
      setName('');
      setSelectedTour(created.tour.id);
      void queryClient.invalidateQueries({ queryKey: ['tours', projectId] });
    },
  });

  if (projects.isLoading) return <LoadingBlock rows={4} />;
  if (projects.isError) return <ErrorState message={projects.error.message} onRetry={() => void projects.refetch()} />;

  const hasVersions = (versions.data?.items.length ?? 0) > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">{t('tours.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('tours.subtitle')}</p>
        </div>
        <select
          className="rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={projectId}
          onChange={(event) => {
            setSelectedProject(event.target.value);
            setSelectedTour('');
          }}
          aria-label={t('tours.project')}
        >
          {(projects.data?.items ?? []).map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </select>
      </div>

      {!projectId ? (
        <Card>
          <CardContent className="p-6">
            <EmptyState title={t('tours.noProjects')} description={t('tours.noProjectsHint')} icon={<Compass className="h-5 w-5" />} />
          </CardContent>
        </Card>
      ) : null}

      {projectId && versions.isLoading ? <LoadingBlock rows={2} /> : null}

      {projectId && !versions.isLoading && !hasVersions ? (
        <Card>
          <CardContent className="space-y-3 p-6">
            <EmptyState title={t('tours.noVersions')} description={t('tours.noVersionsHint')} icon={<Compass className="h-5 w-5" />} />
            <Button onClick={() => createVersion.mutate()} disabled={createVersion.isPending}>
              {t('tours.createVersion')}
            </Button>
            {createVersion.isError ? <p className="text-sm text-destructive">{createVersion.error.message}</p> : null}
          </CardContent>
        </Card>
      ) : null}

      {projectId && hasVersions ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
          <Card>
            <CardHeader>
              <CardTitle>{t('tours.newTour')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <input
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                placeholder={t('tours.namePlaceholder')}
                value={name}
                onChange={(event) => setName(event.target.value)}
                aria-label={t('tours.name')}
              />
              <div className="flex gap-2">
                <select
                  className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={kind}
                  onChange={(event) => setKind(event.target.value as (typeof KINDS)[number])}
                  aria-label={t('tours.kind')}
                >
                  {KINDS.map((option) => (
                    <option key={option} value={option}>
                      {t(`tours.kind.${option.toLowerCase()}`)}
                    </option>
                  ))}
                </select>
                <select
                  className="rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={defaultLocale}
                  onChange={(event) => setDefaultLocale(event.target.value as 'en' | 'ar')}
                  aria-label={t('tours.defaultLocale')}
                >
                  <option value="en">English</option>
                  <option value="ar">العربية</option>
                </select>
              </div>
              <p className="text-xs text-muted-foreground">
                {t('tours.versionBinding')}: {(versions.data?.items.find((version) => version.isCurrent) ?? versions.data?.items[0])?.label ?? '—'}
              </p>
              <Button onClick={() => createTour.mutate()} disabled={name.trim().length < 2 || createTour.isPending}>
                {t('tours.create')}
              </Button>
              {createTour.isError ? <p className="text-sm text-destructive">{createTour.error.message}</p> : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>{t('tours.list')}</span>
                <span className="flex items-center gap-2 text-xs font-normal" data-testid="scan-state">
                  {t('tours.scan')}:{' '}
                  <Badge tone={validationTone(scans.data?.items[0]?.status ?? null)}>
                    {scans.data?.items[0]?.status ?? t('tours.scanNone')}
                  </Badge>
                  {scans.data?.items[0] ? (
                    <span className="text-muted-foreground">
                      {scans.data.items[0].pageCount} {t('tours.generate.pages')} · {scans.data.items[0].elementCount}{' '}
                      {t('tours.generate.elements')}
                    </span>
                  ) : null}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {tours.isLoading ? <LoadingBlock rows={3} /> : null}
              {tours.isError ? <ErrorState message={tours.error.message} onRetry={() => void tours.refetch()} /> : null}
              {!tours.isLoading && (tours.data?.items.length ?? 0) === 0 ? (
                <p className="text-sm text-muted-foreground">{t('tours.empty')}</p>
              ) : null}
              {(tours.data?.items ?? []).map((tour) => (
                <button
                  key={tour.id}
                  type="button"
                  onClick={() => setSelectedTour(tour.id)}
                  className={`w-full rounded-md border p-3 text-start transition-colors ${
                    tour.id === tourId ? 'border-primary/60 bg-primary/5' : 'border-border hover:bg-muted/40'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">{tour.name}</span>
                    <span className="flex items-center gap-2">
                      <Badge tone="outline">{t(`tours.kind.${tour.kind.toLowerCase()}`)}</Badge>
                      <Badge tone={validationTone(tour.lastValidationStatus)}>
                        {tour.lastValidationStatus ?? t('tours.unvalidated')}
                      </Badge>
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t('tours.version')} {tour.versionNumber ?? '—'} · {tour.stepCount} {t('tours.steps')} · {formatDateTime(tour.updatedAt)}
                  </p>
                </button>
              ))}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {projectId ? (
        <GenerateCard
          kinds={KINDS}
          kind={effectiveKind}
          locale={genLocale}
          preview={preview.data}
          loading={preview.isLoading}
          generating={generate.isPending}
          outcome={genOutcome}
          onKind={setGenKind}
          onLocale={setGenLocale}
          onGenerate={() => generate.mutate()}
          t={t}
        />
      ) : null}

      {tourId && detail.data ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {detail.data.tour.name} · {t('tours.version')} {detail.data.version.versionNumber} ({detail.data.version.status})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              {t('tours.boundTo')} {detail.data.version.projectVersionLabel ?? '—'} · {t('tours.contentHash')}{' '}
              <code className="rounded bg-muted px-1 py-0.5">{detail.data.version.contentHash.slice(0, 12)}…</code>
            </p>
            {detail.data.steps.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('tours.noSteps')}</p>
            ) : (
              <ol className="space-y-2">
                {detail.data.steps.map((step) => (
                  <li key={step.id} className="rounded-md border border-border p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">
                        {step.position}. {step.title[detail.data!.tour.defaultLocale] ?? Object.values(step.title)[0] ?? '—'}
                      </span>
                      <Badge tone={step.kind === 'ACTION' ? 'primary' : 'neutral'}>{step.kind}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      <code>{step.route}</code>
                      {step.selector.primary ? (
                        <>
                          {' · '}
                          <code>{step.selector.primary}</code>
                        </>
                      ) : null}
                      {step.targetLabel ? ` · ${step.targetLabel}` : null}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      ) : null}
          {detail.data ? (
            <TourValidationCard versionId={detail.data.version.id} contentHash={detail.data.version.contentHash} />
          ) : null}
          {detail.data && projectId ? (
            <TourPublishCard
              projectId={projectId}
              versionId={detail.data.version.id}
              contentHash={detail.data.version.contentHash}
            />
          ) : null}
          {detail.data ? <TourAnalyticsCard tourId={detail.data.tour.id} /> : null}
          {projectId ? <TourKeysCard projectId={projectId} /> : null}
    </div>
  );
}
