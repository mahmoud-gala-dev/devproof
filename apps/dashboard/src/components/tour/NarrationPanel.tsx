import { useI18n } from '../../lib/i18n';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

export interface NarrationState {
  stale: boolean;
  artifactId: string | null;
  voice: string | null;
  createdAt: string | null;
}

export interface NarrationPanelProps {
  script: string;
  locale: 'en' | 'ar';
  narration: NarrationState | null;
  /** The draft has unsaved edits, so the script on the server is not this script. */
  dirty: boolean;
  busy: boolean;
  message: string | null;
  onGenerate: () => void;
  onPreview: () => void;
}

/**
 * One step's voice, in the locale being edited. The audio is generated from the
 * saved script, so a dirty draft cannot be narrated: the button says why instead
 * of queueing a job that would speak the previous words.
 */
export function NarrationPanel({
  script,
  locale,
  narration,
  dirty,
  busy,
  message,
  onGenerate,
  onPreview,
}: NarrationPanelProps): JSX.Element {
  const { t } = useI18n();
  const empty = script.trim().length === 0;
  const state = empty ? 'empty' : narration?.artifactId && !narration.stale ? 'ready' : narration?.artifactId ? 'stale' : 'missing';
  const playable = Boolean(narration?.artifactId);

  return (
    <div className="space-y-2" data-testid="narration-panel" data-state={state}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={state === 'ready' ? 'success' : state === 'stale' ? 'warning' : 'neutral'} data-testid="narration-state">
          {t(`narration.state.${state}`)}
        </Badge>
        <span className="text-xs text-muted-foreground">
          {narration?.voice ? `${narration.voice} · ` : ''}
          {locale}
        </span>
        <div className="ms-auto flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={onPreview} disabled={!playable} data-testid="narration-preview">
            {t('narration.preview')}
          </Button>
          <Button size="sm" onClick={onGenerate} disabled={empty || dirty || busy} data-testid="narration-generate">
            {busy ? t('narration.generating') : playable ? t('narration.regenerate') : t('narration.generate')}
          </Button>
        </div>
      </div>

      {empty ? (
        <p className="text-xs text-muted-foreground" data-testid="narration-hint-empty">
          {t('narration.hintEmpty')}
        </p>
      ) : null}
      {!empty && dirty ? (
        <p className="text-xs text-muted-foreground" data-testid="narration-hint-dirty">
          {t('narration.hintDirty')}
        </p>
      ) : null}
      {state === 'stale' ? (
        <p className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs" data-testid="narration-hint-stale">
          {t('narration.hintStale')}
        </p>
      ) : null}
      {message ? (
        <p className="rounded-md border p-2 text-xs" data-testid="narration-message">
          {message}
        </p>
      ) : null}
    </div>
  );
}
