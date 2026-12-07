import { useQuery } from '@tanstack/react-query';
import { FolderKanban, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { formatDate } from '../lib/utils';
import { useMeta } from '../hooks/useMeta';
import type { Paginated, ProjectListItem } from '../lib/types';
import { ProjectForm } from '../components/projects/ProjectForm';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Input, Select } from '../components/ui/input';
import { EmptyState, ErrorState, LoadingBlock } from '../components/ui/states';
import { THead, TR, Table, TD, TH } from '../components/ui/table';

const STATUS_TONE: Record<string, 'success' | 'warning' | 'primary' | 'neutral'> = {
  ACTIVE: 'success',
  PAUSED: 'warning',
  COMPLETED: 'primary',
  ARCHIVED: 'neutral',
  DRAFT: 'neutral',
};

export function ProjectsPage(): JSX.Element {
  const { t, locale } = useI18n();
  const meta = useMeta();
  const [params, setParams] = useSearchParams();
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const q = params.get('q') ?? '';
  const status = params.get('status') ?? '';

  const projects = useQuery<Paginated<ProjectListItem>>({
    queryKey: ['projects', { page, q, status }],
    queryFn: () => {
      const search = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (q) search.set('q', q);
      if (status) search.set('status', status);
      return api.get<Paginated<ProjectListItem>>(`/projects?${search.toString()}`);
    },
  });

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setPage(1);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display text-xl font-semibold">{t('projects.title')}</h1>
          <p className="text-xs text-muted-foreground">{t('projects.subtitle')}</p>
        </div>
        <Button onClick={() => setFormOpen(true)}>
          <Plus className="h-4 w-4" />
          {t('projects.new')}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" style={{ insetInlineStart: '0.6rem' }} />
          <Input
            defaultValue={q}
            key={q}
            placeholder={t('common.searchPlaceholder')}
            className="ps-8"
            onKeyDown={(event) => {
              if (event.key === 'Enter') updateParam('q', (event.target as HTMLInputElement).value.trim());
            }}
          />
        </div>
        <Select value={status} onChange={(event) => updateParam('status', event.target.value)} className="w-40">
          <option value="">{t('common.all')}</option>
          {(meta.data?.projectStatuses ?? []).map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </Select>
        {projects.data ? (
          <p className="ms-auto text-[11px] text-muted-foreground">
            {t('common.showing', { count: projects.data.items.length, total: projects.data.total })}
          </p>
        ) : null}
      </div>

      {projects.isLoading ? (
        <LoadingBlock rows={5} />
      ) : projects.error ? (
        <ErrorState message={projects.error.message} onRetry={() => void projects.refetch()} />
      ) : projects.data && projects.data.items.length === 0 ? (
        <EmptyState
          title={t('projects.empty')}
          description={t('projects.subtitle')}
          icon={<FolderKanban className="h-5 w-5" />}
          action={<Button onClick={() => setFormOpen(true)}>{t('projects.new')}</Button>}
        />
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <THead>
                <TR>
                  <TH>{t('common.name')}</TH>
                  <TH>{t('common.type')}</TH>
                  <TH>{t('common.status')}</TH>
                  <TH>{t('common.client')}</TH>
                  <TH>{t('projects.tags')}</TH>
                  <TH>{t('projects.versions')}</TH>
                  <TH>{t('common.updated')}</TH>
                </TR>
              </THead>
              <tbody>
                {projects.data!.items.map((project) => (
                  <TR key={project.id} className="cursor-pointer">
                    <TD>
                      <Link to={`/projects/${project.id}`} className="block">
                        <span className="block text-xs font-medium text-foreground hover:text-primary">{project.name}</span>
                        <span className="font-mono text-[10px] text-muted-foreground">{project.key}</span>
                      </Link>
                    </TD>
                    <TD className="text-[11px] text-muted-foreground">{project.type.replaceAll('_', ' ')}</TD>
                    <TD>
                      <Badge tone={STATUS_TONE[project.status] ?? 'neutral'}>{project.status}</Badge>
                    </TD>
                    <TD className="text-[11px]">{project.clientName ?? '—'}</TD>
                    <TD>
                      <div className="flex flex-wrap gap-1">
                        {project.technologyTags.slice(0, 3).map((tag) => (
                          <Badge key={tag} tone="outline" className="text-[9px]">
                            {tag}
                          </Badge>
                        ))}
                        {project.technologyTags.length > 3 ? (
                          <span className="text-[10px] text-muted-foreground">+{project.technologyTags.length - 3}</span>
                        ) : null}
                      </div>
                    </TD>
                    <TD className="text-[11px] tabular-nums">
                      {project.versionCount}
                      {project.currentVersion ? <span className="ms-1 text-muted-foreground">({project.currentVersion})</span> : null}
                    </TD>
                    <TD className="text-[11px] text-muted-foreground">{formatDate(project.updatedAt, locale)}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </CardContent>
        </Card>
      )}

      {projects.data && projects.data.totalPages > 1 ? (
        <div className="flex items-center justify-end gap-2 text-[11px] text-muted-foreground">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
            Prev
          </Button>
          <span>
            {projects.data.page} / {projects.data.totalPages}
          </span>
          <Button variant="outline" size="sm" disabled={page >= projects.data.totalPages} onClick={() => setPage((value) => value + 1)}>
            Next
          </Button>
        </div>
      ) : null}

      <ProjectForm open={formOpen} onOpenChange={setFormOpen} />
    </div>
  );
}
