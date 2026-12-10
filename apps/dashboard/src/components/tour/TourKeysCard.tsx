import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { formatDateTime } from '../../lib/utils';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { LoadingBlock } from '../ui/states';

interface KeyRow {
  id: string;
  prefix: string;
  origins: string[];
  mode: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

interface CreatedKey {
  key: { id: string; secret: string; prefix: string; origins: string[]; mode: string };
  note: string;
}

export interface TourKeysCardProps {
  projectId: string;
}

/**
 * Publishable keys for one project. The secret is shown once, right after it is
 * created, because only its hash is stored: after a reload there is nothing to
 * show, only the prefix.
 */
export function TourKeysCard({ projectId }: TourKeysCardProps): JSX.Element {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [origin, setOrigin] = useState('');
  const [secret, setSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const keys = useQuery<{ items: KeyRow[] }>({
    queryKey: ['tour-keys', projectId],
    queryFn: () => api.get<{ items: KeyRow[] }>(`/projects/${projectId}/tour-keys`),
    enabled: Boolean(projectId),
  });

  const create = useMutation({
    mutationFn: () => api.post<CreatedKey>(`/projects/${projectId}/tour-keys`, { origins: [origin.trim()], mode: 'LIVE' }),
    onSuccess: (created) => {
      setSecret(created.key.secret);
      setOrigin('');
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['tour-keys', projectId] });
    },
    onError: (cause: unknown) => setError(cause instanceof Error ? cause.message : 'The key could not be created.'),
  });

  const revoke = useMutation({
    mutationFn: (keyId: string) => api.delete(`/projects/${projectId}/tour-keys/${keyId}`),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['tour-keys', projectId] }),
    onError: (cause: unknown) => setError(cause instanceof Error ? cause.message : 'The key could not be revoked.'),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('keys.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3" data-testid="tour-keys">
        <p className="text-xs text-muted-foreground">{t('keys.note')}</p>

        <div className="flex flex-wrap items-end gap-2">
          <label className="block text-xs font-medium">
            {t('keys.origin')}
            <input
              className="mt-1 w-72 rounded-md border bg-background p-2 font-mono text-xs"
              value={origin}
              placeholder="https://shop.example"
              onChange={(event) => setOrigin(event.target.value)}
              data-testid="key-origin"
            />
          </label>
          <Button
            size="sm"
            onClick={() => create.mutate()}
            disabled={!origin.trim().startsWith('http') || create.isPending}
            data-testid="key-create"
          >
            {t('keys.create')}
          </Button>
        </div>

        {secret ? (
          <div className="rounded-md border border-success/40 bg-success/10 p-2 text-xs" data-testid="key-secret">
            <p className="font-medium">{t('keys.secretOnce')}</p>
            <code className="mt-1 block break-all font-mono" data-testid="key-secret-value">
              {secret}
            </code>
          </div>
        ) : null}

        {error ? (
          <p className="rounded-md border border-danger/40 bg-danger/10 p-2 text-xs" data-testid="key-error">
            {error}
          </p>
        ) : null}

        {keys.isLoading ? (
          <LoadingBlock />
        ) : (keys.data?.items ?? []).length === 0 ? (
          <p className="text-xs text-muted-foreground" data-testid="keys-empty">
            {t('keys.empty')}
          </p>
        ) : (
          <ul className="space-y-2">
            {(keys.data?.items ?? []).map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm" data-testid={`key-row-${row.id}`}>
                <span className="font-mono text-xs">{row.prefix}…</span>
                <span className="text-xs text-muted-foreground">{row.origins.join(', ')}</span>
                <Badge tone={row.revokedAt ? 'danger' : 'success'} data-testid={`key-state-${row.id}`}>
                  {row.revokedAt ? t('keys.revoked') : t('keys.active')}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {row.lastUsedAt ? t('keys.lastUsed', { at: formatDateTime(row.lastUsedAt) }) : t('keys.neverUsed')}
                </span>
                {row.revokedAt ? null : (
                  <Button size="sm" variant="outline" onClick={() => revoke.mutate(row.id)} disabled={revoke.isPending} data-testid={`key-revoke-${row.id}`}>
                    {t('keys.revoke')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
