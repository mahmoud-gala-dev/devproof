import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { formatDateTime } from '../lib/utils';
import type { ActivityRow, Paginated } from '../lib/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { ErrorState, LoadingBlock } from '../components/ui/states';
import { TD, TH, THead, TR, Table } from '../components/ui/table';

export function ActivityPage(): JSX.Element {
  const { t, locale } = useI18n();
  const [page, setPage] = useState(1);
  const activity = useQuery<Paginated<ActivityRow>>({
    queryKey: ['activity', page],
    queryFn: () => api.get<Paginated<ActivityRow>>(`/activity?page=${page}&pageSize=25`),
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-xl font-semibold">{t('activity.title')}</h1>
        <p className="text-xs text-muted-foreground">{t('activity.subtitle')}</p>
      </div>

      {activity.isLoading ? (
        <LoadingBlock rows={6} />
      ) : activity.error ? (
        <ErrorState message={activity.error.message} onRetry={() => void activity.refetch()} />
      ) : (activity.data?.items.length ?? 0) === 0 ? (
        <p className="rounded-lg border border-dashed border-border p-10 text-center text-xs text-muted-foreground">{t('activity.empty')}</p>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>{t('common.actions')}</TH>
                  <TH>Summary</TH>
                  <TH>{t('common.type')}</TH>
                  <TH>User</TH>
                  <TH>{t('common.created')}</TH>
                </TR>
              </THead>
              <tbody>
                {activity.data!.items.map((item) => (
                  <TR key={item.id}>
                    <TD>
                      <Badge tone="outline" className="font-mono text-[9px]">
                        {item.action}
                      </Badge>
                    </TD>
                    <TD className="text-[11px]">{item.summary}</TD>
                    <TD className="text-[10px] text-muted-foreground">{item.entityType}</TD>
                    <TD className="text-[11px]">{item.actorName ?? 'system'}</TD>
                    <TD className="text-[11px] text-muted-foreground">{formatDateTime(item.createdAt, locale)}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      )}

      {activity.data && activity.data.totalPages > 1 ? (
        <div className="flex items-center justify-end gap-2 text-[11px] text-muted-foreground">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
            Prev
          </Button>
          <span>
            {activity.data.page} / {activity.data.totalPages}
          </span>
          <Button variant="outline" size="sm" disabled={page >= activity.data.totalPages} onClick={() => setPage((value) => value + 1)}>
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
}
