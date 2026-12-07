import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SOURCE_KINDS, type SourceKind } from '@devproof/shared-types';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useMeta } from '../../hooks/useMeta';
import type { ClientListItem, Paginated, ProjectDetail } from '../../lib/types';
import { Button } from '../ui/button';
import { Dialog, DialogContent } from '../ui/dialog';
import { Field, Input, Select, Textarea } from '../ui/input';

const formSchema = z.object({
  name: z.string().min(2, 'At least 2 characters'),
  description: z.string().max(2000).optional(),
  type: z.string().min(1),
  status: z.string().min(1),
  clientId: z.string().optional(),
  tags: z.string().optional(),
  localPath: z.string().optional(),
  repoUrl: z.string().optional(),
  deployedUrl: z.string().optional(),
});

type FormValues = z.infer<typeof formSchema>;

type SourceField = 'localPath' | 'repoUrl' | 'deployedUrl';

/**
 * One input per source kind. The kind strings come from the shared constant and
 * the record is exhaustive over it, so renaming or adding a kind fails the build
 * here instead of producing a request the API rejects with "Request validation
 * failed".
 */
const SOURCE_FIELD_BY_KIND: Record<SourceKind, SourceField> = {
  LOCAL_DIRECTORY: 'localPath',
  GIT_REPOSITORY: 'repoUrl',
  PUBLIC_WEBSITE: 'deployedUrl',
};

export function ProjectForm({
  open,
  onOpenChange,
  project,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project?: ProjectDetail | null;
}): JSX.Element {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const meta = useMeta();
  const clients = useQuery<Paginated<ClientListItem>>({
    queryKey: ['clients', 'options'],
    queryFn: () => api.get<Paginated<ClientListItem>>('/clients?page=1&pageSize=100'),
    enabled: open,
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: '', description: '', type: 'WEB_APP', status: 'ACTIVE', clientId: '', tags: '', localPath: '', repoUrl: '', deployedUrl: '' },
  });

  useEffect(() => {
    if (!open) return;
    const sources = project?.sources ?? [];
    const locatorFor = (field: SourceField): string =>
      sources.find((source) => SOURCE_FIELD_BY_KIND[source.kind] === field)?.locator ?? '';
    form.reset({
      name: project?.name ?? '',
      description: project?.description ?? '',
      type: project?.type ?? 'WEB_APP',
      status: project?.status ?? 'ACTIVE',
      clientId: project?.clientId ?? '',
      tags: project?.technologyTags?.join(', ') ?? '',
      localPath: locatorFor('localPath'),
      repoUrl: locatorFor('repoUrl'),
      deployedUrl: locatorFor('deployedUrl'),
    });
  }, [open, project, form]);

  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      const sources = SOURCE_KINDS.map((kind) => {
        const locator = values[SOURCE_FIELD_BY_KIND[kind]]?.trim();
        return locator ? { kind, locator } : null;
      }).filter((source): source is { kind: SourceKind; locator: string } => source !== null);
      const payload = {
        name: values.name.trim(),
        description: values.description?.trim() ?? '',
        type: values.type,
        status: values.status,
        clientId: values.clientId ? values.clientId : null,
        technologyTags: (values.tags ?? '')
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        sources,
      };
      if (project) return api.patch<ProjectDetail>(`/projects/${project.id}`, payload);
      return api.post<ProjectDetail>('/projects', payload);
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['project', (result as ProjectDetail).id] });
      void queryClient.invalidateQueries({ queryKey: ['overview'] });
      onOpenChange(false);
      form.reset();
    },
  });

  const serverError = save.error instanceof Error ? save.error.message : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={project ? t('projects.form.editTitle') : t('projects.form.createTitle')}
        description={t('projects.subtitle')}
      >
        <form className="space-y-3" onSubmit={form.handleSubmit((values) => save.mutate(values))}>
          <Field label={t('common.name')} htmlFor="project-name" error={form.formState.errors.name?.message}>
            <Input id="project-name" {...form.register('name')} placeholder="Checkout redesign" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('common.type')} htmlFor="project-type">
              <Select id="project-type" {...form.register('type')}>
                {(meta.data?.projectTypes ?? ['WEB_APP']).map((type) => (
                  <option key={type} value={type}>
                    {type.replaceAll('_', ' ')}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('common.status')} htmlFor="project-status">
              <Select id="project-status" {...form.register('status')}>
                {(meta.data?.projectStatuses ?? ['ACTIVE']).map((status) => (
                  <option key={status} value={status}>
                    {status}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label={t('common.client')} htmlFor="project-client">
            <Select id="project-client" {...form.register('clientId')}>
              <option value="">{t('common.optional')}</option>
              {(clients.data?.items ?? []).map((client) => (
                <option key={client.id} value={client.id}>
                  {client.company ? `${client.name} · ${client.company}` : client.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('projects.tags')} htmlFor="project-tags" hint="Comma separated, e.g. React, Fastify, Postgres">
            <Input id="project-tags" {...form.register('tags')} placeholder="React, Fastify, Postgres" />
          </Field>
          <Field label={t('projects.form.localPath')} htmlFor="project-path" hint={t('projects.form.localPathHint')}>
            <Input id="project-path" {...form.register('localPath')} placeholder="E:\projects\checkout" dir="ltr" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('projects.form.repoUrl')} htmlFor="project-repo">
              <Input id="project-repo" {...form.register('repoUrl')} placeholder="https://github.com/acme/checkout" dir="ltr" />
            </Field>
            <Field label={t('projects.form.deployedUrl')} htmlFor="project-url">
              <Input id="project-url" {...form.register('deployedUrl')} placeholder="https://checkout.acme.com" dir="ltr" />
            </Field>
          </div>
          <Field label="Description" htmlFor="project-description" error={form.formState.errors.description?.message}>
            <Textarea id="project-description" rows={3} {...form.register('description')} />
          </Field>
          {serverError ? <p className="text-xs font-medium text-destructive">{serverError}</p> : null}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? t('common.loading') : t('common.save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
