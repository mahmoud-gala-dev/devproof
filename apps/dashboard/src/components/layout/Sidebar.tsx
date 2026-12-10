import {
  Activity,
  BookOpen,
  Bot,
  Boxes,
  FileText,
  FlaskConical,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  Compass,
  MonitorSmartphone,
  RefreshCw,
  GitBranch,
  X,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { NavLink } from 'react-router-dom';
import { useI18n } from '../../lib/i18n';
import { useMeta } from '../../hooks/useMeta';
import { cn } from '../../lib/utils';
import { useUiStore } from '../../store/ui';
import { Badge } from '../ui/badge';

interface NavItem {
  to: string;
  labelKey: string;
  icon: ComponentType<{ className?: string }>;
  part2?: boolean;
  done?: boolean;
}

const sections: Array<{ titleKey: string; items: NavItem[] }> = [
  {
    titleKey: 'nav.section.workspace',
    items: [
      { to: '/', labelKey: 'nav.overview', icon: LayoutDashboard },
      { to: '/projects', labelKey: 'nav.projects', icon: FolderKanban },
      { to: '/clients', labelKey: 'nav.clients', icon: Users },
    ],
  },
  {
    titleKey: 'nav.section.automation',
    items: [
      { to: '/analyzer', done: true, labelKey: 'nav.analyzer', icon: Boxes, part2: true },
      { to: '/qa', done: true, labelKey: 'nav.qa', icon: FlaskConical, part2: true },
      { to: '/demo-studio', done: true, labelKey: 'nav.demoStudio', icon: Video, part2: true },
      { to: '/tours', done: true, labelKey: 'nav.tours', icon: Compass, part2: true },
      { to: '/agents', labelKey: 'nav.agents', icon: MonitorSmartphone },
      { to: '/jobs', labelKey: 'nav.jobs', icon: ListChecks },
    ],
  },
  {
    titleKey: 'nav.section.delivery',
    items: [
      { to: '/documentation', done: true, labelKey: 'nav.documentation', icon: FileText, part2: true },
      { to: '/reports', done: true, labelKey: 'nav.reports', icon: FileText, part2: true },
      { to: '/ai', done: true, labelKey: 'nav.ai', icon: Sparkles, part2: true },
      { to: '/approvals', done: true, labelKey: 'nav.approvals', icon: ShieldCheck, part2: true },
      { to: '/portals', done: true, labelKey: 'nav.portals', icon: Bot, part2: true },
      { to: '/synchronization', done: true, labelKey: 'nav.sync', icon: RefreshCw, part2: true },
      { to: '/workflows', done: true, labelKey: 'nav.workflows', icon: GitBranch, part2: true },
    ],
  },
  {
    titleKey: '',
    items: [
      { to: '/activity', labelKey: 'nav.activity', icon: Activity },
      { to: '/guide', done: true, labelKey: 'nav.guide', icon: BookOpen },
      { to: '/settings', labelKey: 'nav.settings', icon: Settings },
    ],
  },
];

export function Sidebar(): JSX.Element {
  const { t } = useI18n();
  const meta = useMeta();
  const sidebarOpen = useUiStore((state) => state.sidebarOpen);
  const setSidebarOpen = useUiStore((state) => state.setSidebarOpen);

  return (
    <>
      {sidebarOpen ? (
        <button
          type="button"
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      ) : null}
      <aside
        className={cn(
          'fixed inset-y-0 start-0 z-40 flex w-64 shrink-0 flex-col border-e border-border bg-surface/95 backdrop-blur transition-transform lg:static lg:translate-x-0',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full lg:rtl:translate-x-0',
        )}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-4">
          <div className="flex items-center gap-2">
            <div className="grid h-8 w-8 place-items-center rounded-md bg-primary/15 text-primary">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div className="leading-tight">
              <p className="font-display text-sm font-semibold">{t('app.name')}</p>
              <p className="text-[10px] text-muted-foreground">{t('app.tagline')}</p>
            </div>
          </div>
          <button
            type="button"
            className="rounded-md p-1 text-muted-foreground hover:bg-muted lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="scroll-thin flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {sections.map((section, index) => (
            <div key={section.titleKey || `section-${index}`} className="space-y-1">
              {section.titleKey ? (
                <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                  {t(section.titleKey)}
                </p>
              ) : null}
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setSidebarOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition',
                      isActive
                        ? 'bg-primary/10 text-primary'
                        : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                    )
                  }
                >
                  <item.icon className="h-4 w-4 shrink-0" />
                  <span className="flex-1 truncate">{t(item.labelKey)}</span>
                  {item.part2 && !item.done ? (
                    <Badge tone="neutral" className="shrink-0 px-1.5 text-[9px]">
                      {t('common.part2')}
                    </Badge>
                  ) : null}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="border-t border-border/70 px-4 py-3 text-[10px] text-muted-foreground">
          <p>{meta.data ? `Part ${meta.data.phase.part} · ${meta.data.phase.implemented.length} phases implemented` : 'DevProof'}</p>
        </div>
      </aside>
    </>
  );
}
