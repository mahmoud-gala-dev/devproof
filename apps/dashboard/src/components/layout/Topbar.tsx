import { useQuery } from '@tanstack/react-query';
import { Bell, Globe, LogOut, Menu, Moon, Search, Sun } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { relativeTime } from '../../lib/utils';
import { useTheme } from '../../lib/theme';
import { useLogout, useSession } from '../../hooks/useAuth';
import { useUiStore } from '../../store/ui';
import type { NotificationItem, Paginated } from '../../lib/types';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

export function Topbar(): JSX.Element {
  const { t, locale, setLocale } = useI18n();
  const { theme, toggle } = useTheme();
  const { data: session } = useSession();
  const logout = useLogout();
  const toggleSidebar = useUiStore((state) => state.toggleSidebar);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [showNotifications, setShowNotifications] = useState(false);

  const notifications = useQuery<Paginated<NotificationItem> & { unread: number }>({
    queryKey: ['notifications'],
    queryFn: () => api.get<Paginated<NotificationItem> & { unread: number }>('/notifications?page=1&pageSize=5'),
    enabled: Boolean(session),
  });

  return (
    <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-border bg-background/85 px-4 py-3 backdrop-blur">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={toggleSidebar} aria-label="Open navigation">
        <Menu className="h-4 w-4" />
      </Button>

      <form
        className="relative hidden max-w-md flex-1 md:block"
        onSubmit={(event) => {
          event.preventDefault();
          navigate(query ? `/projects?q=${encodeURIComponent(query)}` : '/projects');
        }}
      >
        <Search className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" style={{ insetInlineStart: '0.75rem' }} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('common.searchPlaceholder')}
          aria-label={t('common.search')}
          className="h-9 w-full rounded-md border border-input bg-surface pe-3 ps-9 text-xs text-foreground placeholder:text-muted-foreground/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </form>

      <div className="ms-auto flex items-center gap-1">
        <Button variant="ghost" size="icon" onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')} aria-label={t('common.language')} title={t('common.language')}>
          <Globe className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" onClick={toggle} aria-label={t('common.theme')} title={t('common.theme')}>
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>

        <div className="relative">
          <Button variant="ghost" size="icon" aria-label="Notifications" onClick={() => setShowNotifications((value) => !value)}>
            <Bell className="h-4 w-4" />
            {notifications.data && notifications.data.unread > 0 ? (
              <span className="absolute end-1 top-1 h-2 w-2 rounded-full bg-primary" />
            ) : null}
          </Button>
          {showNotifications ? (
            <div className="absolute end-0 top-11 z-30 w-72 rounded-lg border border-border bg-surface p-2 shadow-card">
              {notifications.data && notifications.data.items.length > 0 ? (
                notifications.data.items.map((item) => (
                  <div key={item.id} className="rounded-md px-2 py-2 text-xs hover:bg-muted/50">
                    <p className="font-medium text-foreground">{item.title}</p>
                    {item.body ? <p className="text-muted-foreground">{item.body}</p> : null}
                    <p className="mt-1 text-[10px] text-muted-foreground/80">{relativeTime(item.createdAt, locale)}</p>
                  </div>
                ))
              ) : (
                <p className="px-2 py-6 text-center text-xs text-muted-foreground">{t('common.empty')}</p>
              )}
            </div>
          ) : null}
        </div>

        {session ? (
          <div className="ms-1 flex items-center gap-2 border-s border-border ps-2">
            <div className="hidden text-end sm:block">
              <p className="text-xs font-medium leading-tight">{session.user.name}</p>
              <p className="text-[10px] text-muted-foreground">{session.user.role}</p>
            </div>
            <Badge tone="primary" className="hidden sm:inline-flex">
              {session.user.organizationName}
            </Badge>
            <Button variant="ghost" size="icon" onClick={() => logout.mutate()} aria-label={t('common.signOut')} title={t('common.signOut')}>
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        ) : null}
      </div>
    </header>
  );
}
