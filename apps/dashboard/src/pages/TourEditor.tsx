import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TourEditor as TourEditorState } from '@devproof/tour-core/editor';
import type { TourStepInput } from '@devproof/tour-core/player';
import { ArrowLeft, Redo2, RotateCcw, Save, Undo2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { ErrorState, LoadingBlock } from '../components/ui/states';
import { PreviewPane } from '../components/tour/PreviewPane';
import { NarrationPanel, type NarrationState } from '../components/tour/NarrationPanel';
import { StepInspector } from '../components/tour/StepInspector';
import { StepList } from '../components/tour/StepList';

interface TourDetailResponse {
  tour: { id: string; name: string; defaultLocale: string; projectId: string };
  version: { id: string; versionNumber: number; status: string; contentHash: string; projectVersionLabel: string | null };
  steps: Array<TourStepInput & { id: string }>;
  branches: Array<{ fromStepId: string; toStepId: string; condition: Record<string, unknown> }>;
}

interface NarrationRow extends NarrationState {
  stepId: string;
  position: number;
  locale: string;
  stale: boolean;
  artifactId: string | null;
}

interface VersionRow {
  id: string;
  versionNumber: number;
  status: string;
  contentHash: string;
  notes: string | null;
  createdAt: string;
}

const emptyStep = (position: number): TourStepInput => ({
  position,
  kind: 'EXPLAIN',
  route: '/',
  selector: { primary: '', fallbacks: [] },
  title: {},
  description: {},
  tooltipPosition: 'auto',
  spotlight: {},
  durationMs: 0,
});

/**
 * The visual editor. Everything about the draft lives in TourEditorState, so undo,
 * dirty state and the hash that is sent on save all come from one place.
 */
export function TourEditorPage(): JSX.Element {
  const { t } = useI18n();
  const { tourId = '' } = useParams();
  const queryClient = useQueryClient();
  const [locale, setLocale] = useState<'en' | 'ar'>('en');
  const [selected, setSelected] = useState(1);
  const [conflict, setConflict] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [narrationMessage, setNarrationMessage] = useState<string | null>(null);
  const previewRef = useRef<HTMLAudioElement | null>(null);

  const detail = useQuery<TourDetailResponse>({
    queryKey: ['tour', tourId, version],
    queryFn: () => api.get<TourDetailResponse>(`/tours/${tourId}`),
    enabled: tourId.length > 0,
  });

  const versions = useQuery<{ items: VersionRow[] }>({
    queryKey: ['tour-versions', tourId],
    queryFn: () => api.get<{ items: VersionRow[] }>(`/tours/${tourId}/versions`),
    enabled: tourId.length > 0,
  });

  const loaded = detail.data;

  const narrations = useQuery<{ items: NarrationRow[] }>({
    queryKey: ['narrations', loaded?.version.id],
    queryFn: () => api.get<{ items: NarrationRow[] }>(`/tour-versions/${loaded!.version.id}/narrations`),
    enabled: Boolean(loaded?.version.id),
  });

  const narrate = useMutation({
    mutationFn: (input: { versionId: string; locale: 'en' | 'ar'; stepId: string }) =>
      api.post<{ job: { status: string } }>(`/projects/${loaded!.tour.projectId}/tours/${tourId}/narrate`, {
        versionId: input.versionId,
        locales: [input.locale],
        voice: 'alloy',
        speed: 1,
        model: 'tts-1',
        stepIds: [input.stepId],
      }),
    onSuccess: (result) => {
      // A server without a speech key answers BLOCKED; saying "queued" there would
      // promise audio that will never arrive.
      setNarrationMessage(result.job?.status === 'BLOCKED' ? t('narration.blocked') : t('narration.queued'));
      void queryClient.invalidateQueries({ queryKey: ['narrations', loaded?.version.id] });
    },
    onError: (error: unknown) => setNarrationMessage(error instanceof Error ? error.message : 'The narration request failed.'),
  });
  const editor = useMemo(() => {
    if (!loaded) return null;
    return new TourEditorState({ steps: loaded.steps.map((step) => ({ ...step })), branches: [] }, loaded.version.contentHash);
  }, [loaded]);

  const [, forceRender] = useState(0);
  const rerender = () => forceRender((value) => value + 1);

  const newDraft = useMutation({
    mutationFn: () => api.post<TourDetailResponse>(`/tours/${tourId}/versions`, { notes: 'Draft opened from the version history' }),
    onSuccess: () => {
      setVersion((value) => value + 1);
      void queryClient.invalidateQueries({ queryKey: ['tour-versions', tourId] });
      void queryClient.invalidateQueries({ queryKey: ['tour', tourId] });
    },
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!editor || !loaded) throw new Error('nothing to save');
      return api.put<TourDetailResponse>(`/tour-versions/${loaded.version.id}/steps`, editor.payload());
    },
    onSuccess: () => {
      setConflict(null);
      setSaveError(null);
      setVersion((value) => value + 1);
      void queryClient.invalidateQueries({ queryKey: ['tour', tourId] });
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError && error.status === 409) {
        setConflict(error.message);
        return;
      }
      setSaveError(error instanceof Error ? error.message : 'The save failed.');
    },
  });

  if (detail.isLoading) return <LoadingBlock />;
  if (detail.isError || !loaded || !editor) return <ErrorState onRetry={() => void detail.refetch()} />;

  const state = editor.current();
  const current = state.steps.find((step) => step.position === selected) ?? state.steps[0] ?? null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link to="/tours" className="inline-flex items-center text-sm text-muted-foreground hover:underline">
            <ArrowLeft className="me-1 h-4 w-4" /> Tours
          </Link>
          <h1 className="text-lg font-semibold">{loaded.tour.name}</h1>
          <Badge tone={state.dirty ? 'warning' : 'neutral'} data-testid="dirty-badge">
            {state.dirty ? t('editor.unsaved') : t('editor.saved')}
          </Badge>
          <span className="text-xs text-muted-foreground">
            v{loaded.version.versionNumber} · {loaded.version.status}
            {loaded.version.projectVersionLabel ? ` · ${loaded.version.projectVersionLabel}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => { editor.undo(); rerender(); }} disabled={!editor.canUndo()} data-testid="editor-undo">
            <Undo2 className="me-1 h-4 w-4" /> {t('editor.undo')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => { editor.redo(); rerender(); }} disabled={!editor.canRedo()} data-testid="editor-redo">
            <Redo2 className="me-1 h-4 w-4" /> {t('editor.redo')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              editor.discard({ steps: loaded.steps.map((step) => ({ ...step })), branches: [] });
              rerender();
            }}
            disabled={!state.dirty}
            data-testid="editor-discard"
          >
            <RotateCcw className="me-1 h-4 w-4" /> {t('editor.discard')}
          </Button>
          <Button size="sm" onClick={() => save.mutate()} disabled={!state.dirty || save.isPending} data-testid="editor-save">
            <Save className="me-1 h-4 w-4" /> {t('editor.save')}
          </Button>
        </div>
      </div>

      {conflict ? (
        <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="save-conflict">
          {t('editor.conflict', { message: conflict })}
        </p>
      ) : null}
      {saveError ? (
        <p className="rounded-md border border-danger/40 bg-danger/10 p-3 text-sm" data-testid="save-error">
          {saveError}
        </p>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[320px_1fr_320px]">
        <Card>
          <CardHeader>
            <CardTitle>{t('editor.steps')}</CardTitle>
          </CardHeader>
          <CardContent>
            <StepList
              steps={state.steps.map((step) => ({
                position: step.position,
                title: step.title?.[locale] ?? step.title?.en ?? '',
                route: step.route,
                selector: step.selector?.primary ?? '',
                kind: step.kind,
              }))}
              selected={current?.position ?? 0}
              onSelect={setSelected}
              onDelete={(position) => {
                editor.deleteStep(position);
                setSelected(1);
                rerender();
              }}
              onMove={(from, to) => {
                editor.moveStep(from, to);
                rerender();
              }}
              onAdd={() => {
                editor.addStep(emptyStep(state.steps.length + 1));
                setSelected(state.steps.length + 1);
                rerender();
              }}
              canAdd={state.steps.length < 200}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('editor.preview')}</CardTitle>
          </CardHeader>
          <CardContent>
            <PreviewPane
              url={null}
              selector={current?.selector?.primary ?? ''}
              screenshotUrl={null}
              onPick={(picked) => {
                if (!current) return;
                editor.updateStep(current.position, { selector: { ...current.selector, primary: picked } });
                rerender();
              }}
            />
            <p className="mt-2 text-xs text-muted-foreground" data-testid="preview-source-note">
              {t('editor.previewNote')}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('editor.inspector')}</CardTitle>
          </CardHeader>
          <CardContent>
            <StepInspector
              step={current}
              locale={locale}
              onLocaleChange={setLocale}
              onChange={(patch) => {
                if (!current) return;
                editor.updateStep(current.position, patch);
                rerender();
              }}
            />
            <div className="mt-4 border-t pt-3">
              <h4 className="mb-2 text-sm font-medium">{t('narration.title')}</h4>
              <NarrationPanel
                script={current?.narrationScript?.[locale] ?? ''}
                locale={locale}
                narration={
                  narrations.data?.items.find((item) => item.stepId === (current as { id?: string } | null)?.id && item.locale === locale) ?? null
                }
                dirty={state.dirty}
                busy={narrate.isPending}
                message={narrationMessage}
                onGenerate={() => {
                  const stepId = (current as { id?: string } | null)?.id;
                  if (!stepId) return;
                  setNarrationMessage(null);
                  narrate.mutate({ versionId: loaded.version.id, locale, stepId });
                }}
                onPreview={() => {
                  const item = narrations.data?.items.find(
                    (entry) => entry.stepId === (current as { id?: string } | null)?.id && entry.locale === locale,
                  );
                  if (!item?.artifactId) return;
                  previewRef.current?.pause();
                  const audio = new Audio(`/api/v1/artifacts/${item.artifactId}/file`);
                  previewRef.current = audio;
                  void audio.play().catch(() => setNarrationMessage(t('narration.hintStale')));
                }}
              />
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('editor.versionHistory')}</CardTitle>
        </CardHeader>
        <CardContent>
          {versions.isLoading ? (
            <LoadingBlock />
          ) : (
            <ul className="space-y-2" data-testid="version-history">
              {(versions.data?.items ?? []).map((row) => (
                <li key={row.id} className="flex items-center justify-between rounded-md border p-2 text-sm" data-testid={`version-row-${row.versionNumber}`}>
                  <span>
                    v{row.versionNumber} · {row.status} · <span className="font-mono text-xs">{row.contentHash.slice(0, 12)}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">{new Date(row.createdAt).toLocaleString()}</span>
                    {row.status !== 'DRAFT' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => newDraft.mutate()}
                        disabled={newDraft.isPending}
                        data-testid={`version-new-draft-${row.versionNumber}`}
                      >
                        {t('editor.newDraftFrom')}
                      </Button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
