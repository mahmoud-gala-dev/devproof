import { Sparkles } from 'lucide-react';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';

export interface GenerationPreviewData {
  ready: boolean;
  code: string | null;
  reason: string | null;
  scan: {
    scanRunId: string | null;
    baseUrl: string | null;
    status: string | null;
    pageCount: number;
    elementCount: number;
    trimmed: boolean;
    pages: Array<{ path: string; title: string; elements: number }>;
  };
  prompt: { systemCharacters: number; userCharacters: number };
  provider: { name: string; model: string; pricingKnown: boolean } | null;
  estimate: { inputTokens: number; outputTokens: number; costUsd: number | null; pricingKnown: boolean; basis: string };
}

export interface GenerationOutcome {
  status: string;
  summary: string;
  result?: {
    code?: string;
    reason?: string;
    versionNumber?: number;
    steps?: number;
    dropped?: Array<{ position: number; selector: string; reason: string }>;
    missingArabic?: number[];
    costUsd?: number | null;
  };
}

interface Props {
  kinds: readonly string[];
  kind: string;
  locale: 'en' | 'ar';
  preview: GenerationPreviewData | undefined;
  loading: boolean;
  generating: boolean;
  outcome: GenerationOutcome | null;
  onKind: (kind: string) => void;
  onLocale: (locale: 'en' | 'ar') => void;
  onGenerate: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
}

function money(value: number | null): string {
  if (value === null) return '—';
  if (value === 0) return '$0';
  return `$${value < 0.01 ? value.toFixed(6) : value.toFixed(4)}`;
}

/**
 * The generate panel. It shows the evidence that would be sent and the price
 * before the button is enabled, and afterwards it reports what the run actually
 * did, including the steps it dropped and the Arabic it did not get.
 */
export function GenerateCard({
  kinds,
  kind,
  locale,
  preview,
  loading,
  generating,
  outcome,
  onKind,
  onLocale,
  onGenerate,
  t,
}: Props): JSX.Element {
  const ready = Boolean(preview?.ready);
  return (
    <Card data-testid="generate-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="h-4 w-4" />
          {t('tours.generate.title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">{t('tours.generate.hint')}</p>

        <div className="flex flex-wrap gap-2">
          <select
            className="rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={kind}
            onChange={(event) => onKind(event.target.value)}
            aria-label={t('tours.generate.kind')}
            data-testid="generate-kind"
          >
            {kinds.map((option) => (
              <option key={option} value={option}>
                {t(`tours.kind.${option.toLowerCase()}`)}
              </option>
            ))}
          </select>
          <select
            className="rounded-md border border-input bg-background px-3 py-2 text-sm"
            value={locale}
            onChange={(event) => onLocale(event.target.value === 'ar' ? 'ar' : 'en')}
            aria-label={t('tours.generate.locale')}
            data-testid="generate-locale"
          >
            <option value="en">English</option>
            <option value="ar">العربية</option>
          </select>
        </div>

        {loading ? <p className="text-sm text-muted-foreground">{t('common.loading')}</p> : null}

        {!loading && preview ? (
          <div className="space-y-2 rounded-md border border-border p-3 text-sm" data-testid="generate-preview">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{t('tours.generate.scan')}</span>
              <Badge tone={preview.scan.status === 'PASSED' ? 'success' : 'warning'}>
                {preview.scan.status ?? t('tours.generate.noScan')}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {preview.scan.baseUrl ?? '—'} · {preview.scan.pageCount} {t('tours.generate.pages')} · {preview.scan.elementCount}{' '}
              {t('tours.generate.elements')}
              {preview.scan.trimmed ? ` · ${t('tours.generate.trimmed')}` : ''}
            </p>
            {preview.scan.pages.length > 0 ? (
              <ul className="max-h-40 space-y-1 overflow-auto text-xs text-muted-foreground">
                {preview.scan.pages.map((page) => (
                  <li key={page.path}>
                    <code>{page.path}</code> · {page.title || '—'} · {page.elements} {t('tours.generate.elements')}
                  </li>
                ))}
              </ul>
            ) : null}

            {preview.provider ? (
              <p className="text-xs text-muted-foreground" data-testid="generate-provider">
                {t('tours.generate.provider')}: {preview.provider.name} · {preview.provider.model} · {preview.estimate.inputTokens}{' '}
                {t('tours.generate.tokensIn')} / {preview.estimate.outputTokens} {t('tours.generate.tokensOut')}
              </p>
            ) : null}

            <p className="text-sm" data-testid="generate-estimate">
              {t('tours.generate.estimate')}:{' '}
              {preview.estimate.pricingKnown ? money(preview.estimate.costUsd) : t('tours.generate.pricingUnknown')}
            </p>
            <p className="text-[11px] text-muted-foreground">{preview.estimate.basis}</p>
          </div>
        ) : null}

        {!loading && preview && !ready ? (
          <p className="text-sm text-destructive" data-testid="generate-not-ready">
            {preview.reason ?? t('tours.generate.notReady')}
          </p>
        ) : null}

        <Button onClick={onGenerate} disabled={!ready || generating} data-testid="generate-button">
          {generating ? t('tours.generate.generating') : t('tours.generate.button')}
        </Button>

        {outcome ? (
          <div className="space-y-2 rounded-md border border-border p-3 text-sm" data-testid="generate-outcome">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">{t('tours.generate.result')}</span>
              <Badge tone={outcome.status === 'COMPLETED' ? 'success' : outcome.status === 'BLOCKED' ? 'warning' : 'danger'}>
                {outcome.status}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">{outcome.summary}</p>
            {outcome.result?.versionNumber ? (
              <p className="text-xs">
                {t('tours.version')} {outcome.result.versionNumber} · {outcome.result.steps ?? 0} {t('tours.steps')}
                {typeof outcome.result.costUsd === 'number' ? ` · ${money(outcome.result.costUsd)}` : ''}
              </p>
            ) : null}
            {outcome.result?.dropped && outcome.result.dropped.length > 0 ? (
              <div data-testid="generate-dropped" className="space-y-1">
                <p className="text-xs font-medium">{t('tours.generate.dropped')}</p>
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {outcome.result.dropped.map((drop) => (
                    <li key={`${drop.position}-${drop.selector}`}>
                      #{drop.position} · <code>{drop.selector || '—'}</code> · {drop.reason}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {outcome.result?.missingArabic && outcome.result.missingArabic.length > 0 ? (
              <p className="text-xs text-muted-foreground" data-testid="generate-missing-arabic">
                {t('tours.generate.missingArabic')}: {outcome.result.missingArabic.join(', ')}
              </p>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
