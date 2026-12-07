import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import type { ClientDetail } from '../../lib/types';
import { Button } from '../ui/button';
import { Dialog, DialogContent } from '../ui/dialog';
import { Field, Input, Textarea } from '../ui/input';

const formSchema = z.object({
  name: z.string().min(2, 'At least 2 characters'),
  company: z.string().optional(),
  contactName: z.string().optional(),
  contactEmail: z.string().email('Enter a valid email').or(z.literal('')).optional(),
  contactPhone: z.string().optional(),
  notes: z.string().optional(),
});

type FormValues = z.infer<typeof formSchema>;

export function ClientForm({
  open,
  onOpenChange,
  client,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client?: ClientDetail | null;
}): JSX.Element {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: '', company: '', contactName: '', contactEmail: '', contactPhone: '', notes: '' },
  });

  useEffect(() => {
    if (!open) return;
    form.reset({
      name: client?.name ?? '',
      company: client?.company ?? '',
      contactName: client?.contactName ?? '',
      contactEmail: client?.contactEmail ?? '',
      contactPhone: client?.contactPhone ?? '',
      notes: client?.notes ?? '',
    });
  }, [open, client, form]);

  const save = useMutation({
    mutationFn: (values: FormValues) => {
      const payload = {
        name: values.name.trim(),
        company: values.company?.trim() || null,
        contactName: values.contactName?.trim() || null,
        contactEmail: values.contactEmail?.trim() || null,
        contactPhone: values.contactPhone?.trim() || null,
        notes: values.notes?.trim() || null,
      };
      if (client) return api.patch<ClientDetail>(`/clients/${client.id}`, payload);
      return api.post<ClientDetail>('/clients', payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['clients'] });
      void queryClient.invalidateQueries({ queryKey: ['overview'] });
      onOpenChange(false);
      form.reset();
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={client ? t('clients.form.editTitle') : t('clients.form.createTitle')}
        description={t('clients.subtitle')}
      >
        <form className="space-y-3" onSubmit={form.handleSubmit((values) => save.mutate(values))}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('clients.form.name')} htmlFor="client-name" error={form.formState.errors.name?.message}>
              <Input id="client-name" {...form.register('name')} />
            </Field>
            <Field label={t('clients.form.company')} htmlFor="client-company">
              <Input id="client-company" {...form.register('company')} />
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('clients.form.contactName')} htmlFor="client-contact">
              <Input id="client-contact" {...form.register('contactName')} />
            </Field>
            <Field label={t('clients.form.contactEmail')} htmlFor="client-email" error={form.formState.errors.contactEmail?.message}>
              <Input id="client-email" type="email" dir="ltr" {...form.register('contactEmail')} />
            </Field>
          </div>
          <Field label={t('clients.form.contactPhone')} htmlFor="client-phone">
            <Input id="client-phone" dir="ltr" {...form.register('contactPhone')} />
          </Field>
          <Field label={t('clients.form.notes')} htmlFor="client-notes">
            <Textarea id="client-notes" rows={3} {...form.register('notes')} />
          </Field>
          {save.error ? <p className="text-xs font-medium text-destructive">{save.error.message}</p> : null}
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
