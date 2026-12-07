import { zodResolver } from '@hookform/resolvers/zod';
import { ShieldCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Navigate } from 'react-router-dom';
import { z } from 'zod';
import { useLogin, useSession } from '../hooks/useAuth';
import { useI18n } from '../lib/i18n';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Field, Input } from '../components/ui/input';

const schema = z.object({
  email: z.string().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});

type Values = z.infer<typeof schema>;

export function LoginPage(): JSX.Element {
  const { t } = useI18n();
  const { data: session } = useSession();
  const login = useLogin();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  if (session) return <Navigate to="/" replace />;

  return (
    <div className="grid min-h-screen place-items-center bg-background px-4">
      <div className="w-full max-w-sm space-y-5">
        <div className="flex items-center justify-center gap-2">
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-primary/15 text-primary">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="font-display text-base font-semibold">{t('app.name')}</p>
            <p className="text-[11px] text-muted-foreground">{t('app.tagline')}</p>
          </div>
        </div>
        <Card>
          <CardContent className="space-y-4 p-6">
            <div className="space-y-1">
              <h1 className="font-display text-lg font-semibold">{t('auth.title')}</h1>
              <p className="text-xs text-muted-foreground">{t('auth.subtitle')}</p>
            </div>
            <form className="space-y-3" onSubmit={form.handleSubmit((values) => login.mutate(values))}>
              <Field label={t('auth.email')} htmlFor="email" error={form.formState.errors.email?.message}>
                <Input id="email" type="email" autoComplete="email" dir="ltr" {...form.register('email')} />
              </Field>
              <Field label={t('auth.password')} htmlFor="password" error={form.formState.errors.password?.message}>
                <Input id="password" type="password" autoComplete="current-password" dir="ltr" {...form.register('password')} />
              </Field>
              {login.error ? <p className="text-xs font-medium text-destructive">{login.error.message}</p> : null}
              <Button type="submit" className="w-full" disabled={login.isPending}>
                {login.isPending ? t('auth.signingIn') : t('auth.signIn')}
              </Button>
            </form>
          </CardContent>
        </Card>
        <p className="text-center text-[11px] text-muted-foreground">DevProof · local-first developer proof platform</p>
      </div>
    </div>
  );
}
