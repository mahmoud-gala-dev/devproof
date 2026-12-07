import { useState } from 'react';
import { Badge } from '../ui/badge';

/**
 * The preview. When the target is same-origin it is a real iframe; when it is
 * not, the pane shows the step's screenshot with a visible label saying it is
 * static. A stale screenshot is never presented as a live view.
 */
export function PreviewPane({
  url,
  selector,
  screenshotUrl,
}: {
  url: string | null;
  selector: string;
  screenshotUrl: string | null;
}): JSX.Element {
  const [loadFailed, setLoadFailed] = useState(false);
  const sameOrigin = (() => {
    if (!url) return false;
    try {
      return new URL(url, window.location.href).origin === window.location.origin;
    } catch {
      return false;
    }
  })();
  const live = sameOrigin && !loadFailed;

  return (
    <div className="space-y-2" data-testid="preview-pane">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">Preview</h3>
        <Badge tone={live ? 'success' : 'warning'} data-testid="preview-mode">
          {live ? 'Live preview' : 'Static preview'}
        </Badge>
      </div>
      {live ? (
        <iframe
          title="Tour preview"
          src={url ?? 'about:blank'}
          className="h-[420px] w-full rounded-md border"
          data-testid="preview-frame"
          onError={() => setLoadFailed(true)}
        />
      ) : (
        <div className="rounded-md border p-3" data-testid="preview-static">
          <p className="text-xs text-muted-foreground">
            This target is on another origin, so it cannot be embedded. Showing the recorded screenshot instead; the
            element picker is unavailable here, so paste a selector in the inspector.
          </p>
          {screenshotUrl ? (
            <img src={screenshotUrl} alt="Recorded screenshot of the target page" className="mt-2 w-full rounded border" />
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">No screenshot recorded for this step yet.</p>
          )}
          <p className="mt-2 font-mono text-xs">{selector || 'no selector'}</p>
        </div>
      )}
    </div>
  );
}
