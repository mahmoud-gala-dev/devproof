import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { formatDate } from '../lib/utils';
import type { ClientDetail } from '../lib/types';
import { ClientForm } from '../components/clients/ClientForm';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { ErrorState, LoadingBlock } from '../components/ui/states';

export function ClientDetailPage(): JSX.Element {
  const { t, locale } = useI18n();
  const { id = '' } = useParams();
  const [editOpen, setEditOpen] = useState(false);
  const client = useQuery<ClientDetail>({
    queryKey: ['clients', id],
    queryFn: () => api.get<ClientDetail>(`/clients/${id}`),
    enabled: Boolean(id),
  });

  if (client.isLoading) return <LoadingBlock rows={4} />;
  if (client.error) return <ErrorState message={client.error.message} onRetry={() => void client.refetch()} />;
  const data = client.data!;

  return (
    <div className="space-y-4">
      <Link to="/clients" className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3 w-3" /> {t('nav.clients')}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="font-display text-xl font-semibold">{data.name}</h1>
          <p className="text-xs text-muted-foreground">{data.company ?? '—'}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
          {t('common.edit')}
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>{t('clients.contact')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-[11px]">
            <p>{data.contactName ?? '—'}</p>
            <p dir="ltr">{data.contactEmail ?? '—'}</p>
            <p dir="ltr">{data.contactPhone ?? '—'}</p>
            {data.notes ? <p className="pt-2 text-muted-foreground">{data.notes}</p> : null}
            <p className="pt-2 text-[10px] text-muted-foreground">
              {t('common.created')}: {formatDate(data.createdAt, locale)}
            </p>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>
              {t('clients.projects')} ({data.projects.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.projects.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t('projects.empty')}</p>
            ) : (
              data.projects.map((project) => (
                <div key={project.id} className="flex items-center justify-between gap-2 border-b border-border/50 pb-2 text-xs last:border-0 last:pb-0">
                  <Link to={`/projects/${project.id}`} className="font-medium hover:text-primary">
                    {project.name}
                  </Link>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-muted-foreground">{project.key}</span>
                    <Badge tone={project.status === 'ACTIVE' ? 'success' : 'neutral'}>{project.status}</Badge>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <ClientForm open={editOpen} onOpenChange={setEditOpen} client={data} />
    </div>
  );
}
