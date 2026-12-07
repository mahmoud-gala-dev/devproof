import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { Settings } from '../lib/types';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Field, Input, Select } from '../components/ui/input';
import { ErrorState, LoadingBlock } from '../components/ui/states';
import { TD, TH, THead, TR, Table } from '../components/ui/table';

interface Member {
  id: string;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  lastLoginAt: string | null;
}

interface FormValues {
  name: string;
  defaultLocale: 'en' | 'ar';
  defaultTheme: 'dark' | 'light';
}

export function SettingsPage(): JSX.Element {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const settings = useQuery<Settings>({ queryKey: ['settings'], queryFn: () => api.get<Settings>('/settings') });
  const members = useQuery<{ items: Member[] }>({ queryKey: ['members'], queryFn: () => api.get<{ items: Member[] }>('/users') });

  const form = useForm<FormValues>({ defaultValues: { name: '', defaultLocale: 'en', defaultTheme: 'dark' } });

  useEffect(() => {
    if (!settings.data) return;
    form.reset({ name: settings.data.name, defaultLocale: settings.data.defaultLocale, defaultTheme: settings.data.defaultTheme });
  }, [settings.data, form]);

  const save = useMutation({
    mutationFn: (values: FormValues) => api.patch<void>('/settings', values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
      void queryClient.invalidateQueries({ queryKey: ['session'] });
    },
  });

  if (settings.isLoading) return <LoadingBlock rows={4} />;
  if (settings.error) return <ErrorState message={settings.error.message} onRetry={() => void settings.refetch()} />;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-xl font-semibold">{t('settings.title')}</h1>
        <p className="text-xs text-muted-foreground">{t('settings.subtitle')}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('settings.workspace')}</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="grid gap-3 sm:grid-cols-3" onSubmit={form.handleSubmit((values) => save.mutate(values))}>
            <Field label={t('settings.workspaceName')} htmlFor="org-name">
              <Input id="org-name" {...form.register('name')} />
            </Field>
            <Field label={t('settings.defaultLocale')} htmlFor="org-locale">
              <Select id="org-locale" {...form.register('defaultLocale')}>
                <option value="en">English</option>
                <option value="ar">العربية</option>
              </Select>
            </Field>
            <Field label={t('settings.defaultTheme')} htmlFor="org-theme">
              <Select id="org-theme" {...form.register('defaultTheme')}>
                <option value="dark">{t('common.dark')}</option>
                <option value="light">{t('common.light')}</option>
              </Select>
            </Field>
            <div className="sm:col-span-3">
              <Button type="submit" disabled={save.isPending}>
                {save.isPending ? t('common.loading') : t('common.save')}
              </Button>
              {save.isSuccess ? <span className="ms-2 text-[11px] text-success">Saved</span> : null}
              {save.error ? <span className="ms-2 text-[11px] text-destructive">{save.error.message}</span> : null}
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>{t('settings.members')}</CardTitle>
          <Badge tone="neutral">{t('settings.inviteNote')}</Badge>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <THead>
              <TR>
                <TH>{t('common.name')}</TH>
                <TH>Email</TH>
                <TH>{t('settings.memberRole')}</TH>
                <TH>{t('settings.lastLogin')}</TH>
              </TR>
            </THead>
            <tbody>
              {(members.data?.items ?? []).map((member) => (
                <TR key={member.id}>
                  <TD className="text-[11px] font-medium">{member.name}</TD>
                  <TD className="text-[11px]" dir="ltr">
                    {member.email}
                  </TD>
                  <TD>
                    <Badge tone="outline">{member.role}</Badge>
                  </TD>
                  <TD className="text-[11px] text-muted-foreground">{member.lastLoginAt ? new Date(member.lastLoginAt).toLocaleString() : '—'}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
