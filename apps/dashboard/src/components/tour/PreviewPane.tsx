import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { useI18n } from '../../lib/i18n';
import { attachPicker, type PickerHandle } from '../../lib/picker';

/**
 * The preview. When the target is same-origin it is a real iframe and the author
 * can pick an element in it; when it is not, the pane shows the step's screenshot
 * with a visible label saying it is static. A stale screenshot is never presented
 * as a live view, and the picker never claims to work where it cannot.
 */
export function PreviewPane({
  url,
  selector,
  screenshotUrl,
  onPick,
}: {
  url: string | null;
  selector: string;
  screenshotUrl: string | null;
  onPick?: (selector: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const [loadFailed, setLoadFailed] = useState(false);
  const [picking, setPicking] = useState(false);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const pickerRef = useRef<PickerHandle | null>(null);

  const sameOrigin = (() => {
    if (!url) return false;
    try {
      return new URL(url, window.location.href).origin === window.location.origin;
    } catch {
      return false;
    }
  })();
  const live = sameOrigin && !loadFailed;

  const startPicking = useCallback(() => {
    const doc = frameRef.current?.contentDocument;
    if (!doc || !onPick) return;
    pickerRef.current?.detach();
    pickerRef.current = attachPicker(doc, (picked) => {
      setPicking(false);
      onPick(picked);
    });
    setPicking(true);
  }, [onPick]);

  useEffect(() => () => pickerRef.current?.detach(), []);
  useEffect(() => {
    if (!live) pickerRef.current?.detach();
  }, [live]);

  return (
    <div className="space-y-2" data-testid="preview-pane">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{t('editor.preview')}</h3>
        <div className="flex items-center gap-2">
          {live && onPick ? (
            <Button size="sm" variant={picking ? 'primary' : 'outline'} onClick={startPicking} data-testid="preview-pick">
              {picking ? t('editor.pickListening') : t('editor.pick')}
            </Button>
          ) : null}
          <Badge tone={live ? 'success' : 'warning'} data-testid="preview-mode">
            {live ? t('editor.livePreview') : t('editor.staticPreview')}
          </Badge>
        </div>
      </div>
      {live ? (
        <iframe
          ref={frameRef}
          title="Tour preview"
          src={url ?? 'about:blank'}
          className="h-[420px] w-full rounded-md border"
          data-testid="preview-frame"
          onError={() => setLoadFailed(true)}
        />
      ) : (
        <div className="rounded-md border p-3" data-testid="preview-static">
          <p className="text-xs text-muted-foreground">{t('editor.staticHint')}</p>
          {screenshotUrl ? (
            <img src={screenshotUrl} alt="Recorded screenshot of the target page" className="mt-2 w-full rounded border" />
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">{t('editor.noScreenshot')}</p>
          )}
          <p className="mt-2 font-mono text-xs">{selector || t('editor.noSelector')}</p>
        </div>
      )}
    </div>
  );
}
