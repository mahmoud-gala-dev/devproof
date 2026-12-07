import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TourEditor as TourEditorState } from '@devproof/tour-core/editor';
import type { TourStepInput } from '@devproof/tour-core/player';
import { ArrowLeft, Redo2, RotateCcw, Save, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError } from '../lib/api';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { ErrorState, LoadingBlock } from '../components/ui/states';
import { PreviewPane } from '../components/tour/PreviewPane';
import { StepInspector } from '../components/tour/StepInspector';
import { StepList } from '../components/tour/StepList';

interface TourDetailResponse {
  tour: { id: string; name: string; defaultLocale: string; projectId: string };
  version: { id: string; versionNumber: number; status: string; contentHash: string; projectVersionLabel: string | null };
  steps: Array<TourStepInput & { id: string }>;
  branches: Array<{ fromStepId: string; toStepId: string; condition: Record<string, unknown> }>;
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
  const { tourId = '' } = useParams();
  const queryClient = useQueryClient();
  const [locale, setLocale] = useState<'en' | 'ar'>('en');
  const [selected, setSelected] = useState(1);
  const [conflict, setConflict] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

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
  const editor = useMemo(() => {
    if (!loaded) return null;
    return new TourEditorState({ steps: loaded.steps.map((step) => ({ ...step })), branches: [] }, loaded.version.contentHash);
  }, [loaded]);

  const [, forceRender] = useState(0);
  const rerender = () => forceRender((value) => value + 1);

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
            {state.dirty ? 'Unsaved changes' : 'Saved'}
          </Badge>
          <span className="text-xs text-muted-foreground">
            v{loaded.version.versionNumber} · {loaded.version.status}
            {loaded.version.projectVersionLabel ? ` · ${loaded.version.projectVersionLabel}` : ''}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => { editor.undo(); rerender(); }} disabled={!editor.canUndo()} data-testid="editor-undo">
            <Undo2 className="me-1 h-4 w-4" /> Undo
          </Button>
          <Button variant="outline" size="sm" onClick={() => { editor.redo(); rerender(); }} disabled={!editor.canRedo()} data-testid="editor-redo">
            <Redo2 className="me-1 h-4 w-4" /> Redo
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
            <RotateCcw className="me-1 h-4 w-4" /> Discard
          </Button>
          <Button size="sm" onClick={() => save.mutate()} disabled={!state.dirty || save.isPending} data-testid="editor-save">
            <Save className="me-1 h-4 w-4" /> Save
          </Button>
        </div>
      </div>

      {conflict ? (
        <p className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm" data-testid="save-conflict">
          {conflict} Nothing was overwritten. Reload to see the newer version, then redo your edit on top of it.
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
            <CardTitle>Steps</CardTitle>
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
            <CardTitle>Preview</CardTitle>
          </CardHeader>
          <CardContent>
            <PreviewPane url={null} selector={current?.selector?.primary ?? ''} screenshotUrl={null} />
            <p className="mt-2 text-xs text-muted-foreground" data-testid="preview-source-note">
              A live preview needs a same-origin URL for this project. Until one is configured the pane stays in static
              mode and the element picker is unavailable, so paste a selector in the inspector.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Inspector</CardTitle>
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
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Version history</CardTitle>
        </CardHeader>
        <CardContent>
          {versions.isLoading ? (
            <LoadingBlock />
          ) : (
            <ul className="space-y-2" data-testid="version-history">
              {(versions.data?.items ?? []).map((row) => (
                <li key={row.id} className="flex items-center justify-between rounded-md border p-2 text-sm">
                  <span>
                    v{row.versionNumber} · {row.status} · <span className="font-mono text-xs">{row.contentHash.slice(0, 12)}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{new Date(row.createdAt).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
