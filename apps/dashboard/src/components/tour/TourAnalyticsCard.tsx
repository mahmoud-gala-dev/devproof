import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { ErrorState, LoadingBlock } from '../ui/states';

export interface TourAnalytics {
  tourId: string;
  starts: number;
  completions: number;
  completionRate: number | null;
  averageDurationMs: number | null;
  sessions: number;
  failedInteractions: number;
  perStep: Array<{ position: number; stepId: string | null; abandoned: number }>;
}

function duration(ms: number | null): string {
  if (ms === null) return '—';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/**
 * What actually happened in the published tours. Every number is a count over stored
 * sessions and events; a tour nobody started says so instead of showing a zero rate,
 * because "0% completion" would be a claim the rows do not support.
 */
export function TourAnalyticsCard({ tourId }: { tourId: string }) {
  const { t } = useI18n();
  const analytics = useQuery<TourAnalytics>({
    queryKey: ['tour-analytics', tourId],
    queryFn: () => api.get<TourAnalytics>(`/tours/${tourId}/analytics`),
    enabled: tourId.length > 0,
  });

  if (analytics.isLoading) return <LoadingBlock />;
  if (analytics.isError) return <ErrorState onRetry={() => void analytics.refetch()} />;
  const data = analytics.data;
  if (!data) return null;

  const busiest = Math.max(1, ...data.perStep.map((step) => step.abandoned));

  return (
    <Card data-testid="tour-analytics">
      <CardHeader>
        <CardTitle>{t('tours.analytics.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {data.starts === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="analytics-empty">
            {t('tours.analytics.empty')}
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-muted-foreground">{t('tours.analytics.starts')}</dt>
                <dd className="text-lg font-semibold" data-testid="analytics-starts">
                  {data.starts}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('tours.analytics.completions')}</dt>
                <dd className="text-lg font-semibold" data-testid="analytics-completions">
                  {data.completions}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('tours.analytics.rate')}</dt>
                <dd className="text-lg font-semibold" data-testid="analytics-rate">
                  {data.completionRate === null ? '—' : `${Math.round(data.completionRate * 100)}%`}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('tours.analytics.average')}</dt>
                <dd className="text-lg font-semibold" data-testid="analytics-average">
                  {duration(data.averageDurationMs)}
                </dd>
              </div>
            </dl>

            <div className="space-y-2">
              <p className="text-sm font-medium">{t('tours.analytics.perStep')}</p>
              <ul className="space-y-1 text-sm" data-testid="analytics-steps">
                {data.perStep.map((step) => (
                  <li key={`${step.position}-${step.stepId ?? 'none'}`} className="flex items-center gap-2">
                    <span className="w-16 shrink-0 text-muted-foreground">
                      {t('tours.analytics.step')} {step.position + 1}
                    </span>
                    <span className="h-2 rounded bg-primary/70" style={{ width: `${Math.round((step.abandoned / busiest) * 70)}%`, minWidth: step.abandoned > 0 ? 6 : 0 }} />
                    <span className="whitespace-nowrap text-xs text-muted-foreground">
                      {step.abandoned} {t('tours.analytics.stopped')}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <p className="text-xs text-muted-foreground">
              {t('tours.analytics.failed')}: {data.failedInteractions}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
