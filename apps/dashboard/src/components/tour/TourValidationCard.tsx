import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { formatDateTime } from '../../lib/utils';
import { Badge } from '../ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { ErrorState, LoadingBlock } from '../ui/states';

export interface ValidationCheck {
  id: string;
  status: string;
  detail: string;
  position?: number;
  selector?: string;
}

export interface ValidationRow {
  id: string;
  status: string;
  contentHash: string | null;
  checks: ValidationCheck[];
  reason: string | null;
  finishedAt: string | null;
  createdAt: string;
}

function tone(status: string): 'success' | 'danger' | 'warning' | 'neutral' {
  if (status === 'PASSED') return 'success';
  if (status === 'FAILED') return 'danger';
  if (status === 'BLOCKED') return 'warning';
  return 'neutral';
}

/**
 * What the last validation of this version actually found. A version with no run
 * says "not verified", never "verified": the two tooltip checks and every other
 * check appear with their own outcome, and a check that could not run is shown as
 * blocked rather than counted as a pass.
 */
export function TourValidationCard({ versionId, contentHash }: { versionId: string; contentHash: string }) {
  const { t } = useI18n();
  const validations = useQuery({
    queryKey: ['tour-validations', versionId],
    queryFn: () => api.get<{ items: ValidationRow[] }>(`/tour-versions/${versionId}/validations`),
    enabled: Boolean(versionId),
  });

  const latest = validations.data?.items[0] ?? null;
  const stale = latest !== null && latest.contentHash !== null && latest.contentHash !== contentHash;
  const passes = latest?.checks.filter((check) => check.status === 'PASSED').length ?? 0;

  return (
    <Card data-testid="tour-validation">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <span>{t('tours.validation.title')}</span>
          <Badge tone={latest ? tone(latest.status) : 'neutral'} data-testid="validation-badge">
            {latest ? latest.status : t('tours.validation.notVerified')}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {validations.isLoading ? <LoadingBlock rows={2} /> : null}
        {validations.isError ? <ErrorState message={validations.error.message} onRetry={() => void validations.refetch()} /> : null}

        {!validations.isLoading && !latest ? (
          <p data-testid="validation-empty" className="text-sm text-muted-foreground">
            {t('tours.validation.none')}
          </p>
        ) : null}

        {latest ? (
          <>
            <p className="text-xs text-muted-foreground">
              {t('tours.validation.ranAt')} {formatDateTime(latest.finishedAt ?? latest.createdAt)} ·{' '}
              {passes}/{latest.checks.length} {t('tours.validation.passedCount')}
              {latest.contentHash ? (
                <>
                  {' · '}
                  <code className="rounded bg-muted px-1 py-0.5">{latest.contentHash.slice(0, 12)}…</code>
                </>
              ) : null}
            </p>

            {stale ? (
              <p data-testid="validation-changed" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-sm">
                {t('tours.validation.changed')}
              </p>
            ) : null}

            {latest.reason ? <p className="text-sm">{latest.reason}</p> : null}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-xs uppercase text-muted-foreground">
                    <th className="p-2 text-start">{t('tours.validation.check')}</th>
                    <th className="p-2 text-start">{t('tours.validation.status')}</th>
                    <th className="p-2 text-start">{t('tours.validation.detail')}</th>
                  </tr>
                </thead>
                <tbody>
                  {latest.checks.map((check) => (
                    <tr key={check.id} data-testid={`validation-check-${check.id}`} className="border-b border-border/60 align-top">
                      <td className="p-2">
                        <span className="font-medium">{t(`tours.check.${check.id}`)}</span>
                        {check.position ? <span className="text-muted-foreground"> · {check.position}</span> : null}
                      </td>
                      <td className="p-2">
                        <Badge tone={tone(check.status)}>{check.status}</Badge>
                      </td>
                      <td className="p-2 text-xs text-muted-foreground">
                        {check.detail}
                        {check.selector ? <code className="ms-1 rounded bg-muted px-1">{check.selector}</code> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {latest.checks.some((check) => check.status === 'SKIPPED' || check.status === 'BLOCKED') ? (
              <p className="text-xs text-muted-foreground">{t('tours.validation.skippedNote')}</p>
            ) : null}
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
