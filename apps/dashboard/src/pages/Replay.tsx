import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Badge } from '../components/ui/badge';
import { ErrorState, LoadingBlock } from '../components/ui/states';
import 'rrweb-player/dist/style.css';

interface Recording {
  version: number;
  startedAt: number;
  endedAt: number;
  events: unknown[];
}

/** The artifact is a recording, not a live page: the shape is checked before it is drawn. */
function asRecording(value: unknown): Recording | null {
  const candidate = value as Partial<Recording> | null;
  if (!candidate || !Array.isArray(candidate.events) || candidate.events.length === 0) return null;
  return { version: candidate.version ?? 1, startedAt: candidate.startedAt ?? 0, endedAt: candidate.endedAt ?? 0, events: candidate.events };
}

/**
 * A recorded demonstration. The banner is part of the page, not an overlay a
 * stylesheet can hide: this is never presented as the live application.
 */
export function ReplayPage(): JSX.Element {
  const { t } = useI18n();
  const { artifactId = '' } = useParams();
  const host = useRef<HTMLDivElement | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const recording = useQuery<Recording | null>({
    queryKey: ['replay', artifactId],
    queryFn: async () => asRecording(await api.get<unknown>(`/artifacts/${artifactId}/file`)),
    enabled: artifactId.length > 0,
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
          props: { events: events as never, showController: true, autoPlay: false, width: host.current.clientWidth || 1000, height: 640 },
        }) as unknown as { $destroy?: () => void };
      })
      .catch((error: unknown) => setFailure(error instanceof Error ? error.message : 'The replay could not be drawn.'));
    return () => {
      cancelled = true;
      player?.$destroy?.();
    };
  }, [events]);

  if (recording.isLoading) return <LoadingBlock />;
  if (recording.isError) return <ErrorState onRetry={() => void recording.refetch()} />;
  if (!recording.data) {
    return (
      <div className="space-y-3" data-testid="replay-invalid">
        <h1 className="text-lg font-semibold">{t('replay.title')}</h1>
        <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">{t('replay.notARecording')}</p>
        <Link to="/tours" className="text-sm text-muted-foreground hover:underline">
          {t('replay.back')}
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="replay-page">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-lg font-semibold">{t('replay.title')}</h1>
        <Badge tone="warning" data-testid="replay-badge">
          {t('replay.badge')}
        </Badge>
        <span className="text-xs text-muted-foreground">
          {t('replay.duration', { seconds: Math.max(0, Math.round((recording.data.endedAt - recording.data.startedAt) / 1000)) })}
        </span>
        <Link to="/tours" className="ms-auto text-sm text-muted-foreground hover:underline">
          {t('replay.back')}
        </Link>
      </div>

      <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="replay-banner">
        {t('replay.banner')}
      </p>

      {failure ? (
        <p className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm" data-testid="replay-failure">
          {failure}
        </p>
      ) : null}

      <div ref={host} className="overflow-hidden rounded-md border bg-background" data-testid="replay-host" />
    </div>
  );
}
