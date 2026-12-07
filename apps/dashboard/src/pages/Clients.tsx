import { useQuery } from '@tanstack/react-query';
import { Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { formatDate } from '../lib/utils';
import type { ClientListItem, Paginated } from '../lib/types';
import { ClientForm } from '../components/clients/ClientForm';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';
import { TD, TH, THead, TR, Table } from '../components/ui/table';

export function ClientsPage(): JSX.Element {
  const { t, locale } = useI18n();
  const [formOpen, setFormOpen] = useState(false);
  const clients = useQuery<Paginated<ClientListItem>>({
    queryKey: ['clients', 'list'],
    queryFn: () => api.get<Paginated<ClientListItem>>('/clients?page=1&pageSize=100'),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-xl font-semibold">{t('clients.title')}</h1>
          <p className="text-xs text-muted-foreground">{t('clients.subtitle')}</p>
        </div>
        <Button onClick={() => setFormOpen(true)}>
          <Plus className="h-4 w-4" />
          {t('clients.new')}
        </Button>
      </div>

      {clients.isLoading ? (
        <LoadingBlock rows={4} />
      ) : clients.error ? (
        <ErrorState message={clients.error.message} onRetry={() => void clients.refetch()} />
      ) : clients.data && clients.data.items.length === 0 ? (
        <EmptyState
          title={t('clients.empty')}
          description={t('clients.subtitle')}
          icon={<Users className="h-5 w-5" />}
          action={<Button onClick={() => setFormOpen(true)}>{t('clients.new')}</Button>}
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>{t('clients.form.name')}</TH>
                  <TH>{t('clients.form.company')}</TH>
                  <TH>{t('clients.contact')}</TH>
                  <TH>{t('clients.projects')}</TH>
                  <TH>{t('common.created')}</TH>
                </TR>
              </THead>
              <tbody>
                {clients.data!.items.map((client) => (
                  <TR key={client.id}>
                    <TD>
                      <Link to={`/clients/${client.id}`} className="text-xs font-medium hover:text-primary">
                        {client.name}
                      </Link>
                      {client.archivedAt ? (
                        <Badge tone="neutral" className="ms-2 text-[9px]">
                          archived
                        </Badge>
                      ) : null}
                    </TD>
                    <TD className="text-[11px]">{client.company ?? '—'}</TD>
                    <TD className="text-[11px] text-muted-foreground">
                      <span className="block">{client.contactName ?? '—'}</span>
                      <span className="block" dir="ltr">
                        {client.contactEmail ?? client.contactPhone ?? ''}
                      </span>
                    </TD>
                    <TD className="text-[11px] tabular-nums">{client.projectCount}</TD>
                    <TD className="text-[11px] text-muted-foreground">{formatDate(client.createdAt, locale)}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      )}

      <ClientForm open={formOpen} onOpenChange={setFormOpen} />
    </div>
  );
}
