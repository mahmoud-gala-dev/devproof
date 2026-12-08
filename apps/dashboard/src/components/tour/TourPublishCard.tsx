import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { ErrorState, LoadingBlock } from '../ui/states';

interface Portal {
  id: string;
  title: string;
}

interface Publication {
  id: string;
  portalId: string;
  portalTitle: string;
  mode: string;
  publishedAt: string;
  revokedAt: string | null;
}

interface ArtifactRow {
  id: string;
  kind: string;
  mimeType: string;
  originalName: string;
  createdAt: string;
  url: string;
}

interface Recording {
  events: unknown[];
}

function asRecording(value: unknown): Recording | null {
  const candidate = value as Partial<Recording> | null;
  if (!candidate || !Array.isArray(candidate.events) || candidate.events.length === 0) return null;
  return { events: candidate.events };
}

/**
 * The recording, drawn here before anything is published. A recorded tour is shown
 * to the client instead of their live application, so the person publishing it sees
 * exactly what the client will see, and the publish button stays closed until the
 * recording has actually been drawn.
 */
function RecordingPreview({ artifactId, onReady }: { artifactId: string; onReady: () => void }) {
  const { t } = useI18n();
  const host = useRef<HTMLDivElement | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [frames, setFrames] = useState(0);

  const recording = useQuery<Recording | null>({
    queryKey: ['tour-recording', artifactId],
    queryFn: async () => asRecording(await api.get<unknown>(`/artifacts/${artifactId}/file`)),
  });

  const events = recording.data?.events;

  useEffect(() => {
    if (!events || !host.current) return;
    let player: { $destroy?: () => void } | null = null;
    let cancelled = false;
    void import('rrweb-player')
      .then(({ default: Player }) => {
        if (cancelled || !host.current) return;
        host.current.innerHTML = '';
        player = new Player({
          target: host.current,
          props: { events: events as never, showController: true, autoPlay: false, width: host.current.clientWidth || 900, height: 420 },
        }) as unknown as { $destroy?: () => void };
        setFrames(events.length);
        onReady();
      })
      .catch((error: unknown) => setFailure(error instanceof Error ? error.message : t('tours.publish.previewFailed')));
    return () => {
      cancelled = true;
      player?.$destroy?.();
    };
  }, [events, onReady, t]);

  if (recording.isLoading) return <LoadingBlock />;
  if (recording.isError) return <ErrorState onRetry={() => void recording.refetch()} />;
  if (!recording.data) return <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">{t('tours.publish.previewInvalid')}</p>;
  if (failure) return <p className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm">{failure}</p>;
  return (
    <div className="space-y-2" data-testid="tour-recording-preview">
      <div ref={host} className="overflow-hidden rounded-md border border-border" />
      <p className="text-xs text-muted-foreground" data-testid="tour-recording-frames">
        {t('tours.publish.previewFrames').replace('{count}', String(frames))}
      </p>
    </div>
  );
}

/**
 * Publishing a validated version. The approval the API requires is requested from
 * here, and a recorded publication cannot be requested until the recording has been
 * previewed: the warning under the preview says what the masking does and does not hide.
 */
export function TourPublishCard({
  projectId,
  versionId,
  contentHash,
}: {
  projectId: string;
  versionId: string;
  contentHash: string;
}) {
  const { t } = useI18n();
  const [portalId, setPortalId] = useState('');
  const [mode, setMode] = useState<'LIVE' | 'RECORDED'>('LIVE');
  const [approvalId, setApprovalId] = useState<string | null>(null);
  const [previewed, setPreviewed] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const portals = useQuery<Portal[]>({
    queryKey: ['portals', projectId],
    queryFn: async () => {
      const payload = await api.get<{ items?: Portal[] } | Portal[]>(`/projects/${projectId}/portals`);
      const items = Array.isArray(payload) ? payload : (payload.items ?? []);
      return items;
    },
    enabled: projectId.length > 0,
  });

  const publications = useQuery<Publication[]>({
    queryKey: ['tour-publications', versionId],
    queryFn: async () => (await api.get<{ items: Publication[] }>(`/tour-versions/${versionId}/publications`)).items,
  });

  const artifacts = useQuery<ArtifactRow[]>({
    queryKey: ['artifacts', projectId],
    queryFn: async () => (await api.get<{ items: ArtifactRow[] }>(`/projects/${projectId}/artifacts`)).items,
    enabled: mode === 'RECORDED',
  });

  const recording = (artifacts.data ?? []).find((row) => row.kind === 'VIDEO') ?? null;

  const submit = useMutation({
    mutationFn: () =>
      api.post<{ approval: { id: string } }>(`/tour-versions/${versionId}/submit`, { portalId, mode }),
    onSuccess: (created) => {
      setApprovalId(created.approval.id);
      setNote(t('tours.publish.requested'));
    },
    onError: (error: unknown) => setNote(error instanceof Error ? error.message : String(error)),
  });

  const publish = useMutation({
    mutationFn: () => api.post<{ publicationId: string }>(`/tour-versions/${versionId}/publish`, { portalId, approvalId, mode }),
    onSuccess: () => {
      setNote(t('tours.publish.done'));
      void publications.refetch();
    },
    onError: (error: unknown) => setNote(error instanceof Error ? error.message : String(error)),
  });

  const revoke = useMutation({
    mutationFn: (publicationId: string) => api.delete<void>(`/tour-publications/${publicationId}`),
    onSuccess: () => void publications.refetch(),
  });

  if (portals.isLoading) return <LoadingBlock />;
  if (portals.isError) return <ErrorState onRetry={() => void portals.refetch()} />;

  const needsPreview = mode === 'RECORDED';
  const canSubmit = Boolean(portalId) && (!needsPreview || previewed) && !submit.isPending;

  return (
    <Card data-testid="tour-publish-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {t('tours.publish.title')}
          <Badge tone={publications.data && publications.data.some((row) => !row.revokedAt) ? 'success' : 'neutral'}>
            {publications.data && publications.data.some((row) => !row.revokedAt) ? t('tours.publish.published') : t('tours.publish.notPublished')}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">{t('tours.publish.portal')}</span>
            <select
              className="w-full rounded-md border border-border bg-background p-2"
              value={portalId}
              onChange={(event) => setPortalId(event.target.value)}
              data-testid="publish-portal"
            >
              <option value="">{t('tours.publish.choosePortal')}</option>
              {(portals.data ?? []).map((portal) => (
                <option key={portal.id} value={portal.id}>
                  {portal.title}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">{t('tours.publish.mode')}</span>
            <select
              className="w-full rounded-md border border-border bg-background p-2"
              value={mode}
              onChange={(event) => {
                setMode(event.target.value as 'LIVE' | 'RECORDED');
                setPreviewed(false);
                setApprovalId(null);
              }}
              data-testid="publish-mode"
            >
              <option value="LIVE">{t('tours.publish.modeLive')}</option>
              <option value="RECORDED">{t('tours.publish.modeRecorded')}</option>
            </select>
          </label>
        </div>

        {needsPreview ? (
          <div className="space-y-2">
            <p className="text-sm font-medium">{t('tours.publish.preview')}</p>
            <p className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs">{t('tours.publish.maskingNote')}</p>
            {recording ? (
              <RecordingPreview artifactId={recording.id} onReady={() => setPreviewed(true)} />
            ) : (
              <p className="text-sm text-muted-foreground" data-testid="publish-no-recording">
                {t('tours.publish.noRecording')}
              </p>
            )}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => submit.mutate()} disabled={!canSubmit} data-testid="publish-request">
            {submit.isPending ? t('tours.publish.requesting') : t('tours.publish.request')}
          </Button>
          <Button
            variant="outline"
            onClick={() => publish.mutate()}
            disabled={!approvalId || publish.isPending}
            data-testid="publish-now"
          >
            {publish.isPending ? t('tours.publish.publishing') : t('tours.publish.publish')}
          </Button>
          {approvalId ? (
            <span className="text-xs text-muted-foreground" data-testid="publish-approval">
              {t('tours.publish.approval')}: {approvalId}
            </span>
          ) : null}
        </div>
        {note ? (
          <p className="text-sm text-muted-foreground" data-testid="publish-note">
            {note}
          </p>
        ) : null}

        <div className="space-y-2">
          <p className="text-sm font-medium">{t('tours.publish.publishedTo')}</p>
          {(publications.data ?? []).length === 0 ? (
            <p className="text-xs text-muted-foreground">{t('tours.publish.none')}</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {(publications.data ?? []).map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-2" data-testid={`publication-${row.id}`}>
                  <span>{row.portalTitle}</span>
                  <Badge tone="neutral">{row.mode}</Badge>
                  {row.revokedAt ? (
                    <Badge tone="danger">{t('tours.publish.revoked')}</Badge>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => revoke.mutate(row.id)}>
                      {t('tours.publish.revoke')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {t('tours.publish.hash')} <code>{contentHash.slice(0, 12)}…</code>
        </p>
      </CardContent>
    </Card>
  );
}
