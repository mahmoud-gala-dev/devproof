import { Construction } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { useMeta } from '../hooks/useMeta';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { EmptyState } from '../components/ui/states';

export function Part2ModulePage({ title }: { title: string }): JSX.Element {
  const { t } = useI18n();
  const meta = useMeta();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="font-display text-xl font-semibold">{title}</h1>
        <Badge tone="warning">{t('common.part2')}</Badge>
      </div>
      <Card>
        <CardContent className="p-6">
          <EmptyState title={t('part2.title')} description={t('part2.body')} icon={<Construction className="h-5 w-5" />} />
        </CardContent>
      </Card>
      {meta.data ? (
        <Card>
          <CardContent className="space-y-2 p-4 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">{t('part2.list')}</p>
            <ul className="grid gap-1 sm:grid-cols-2">
              {meta.data.phase.pending.map((item) => (
                <li key={item} className="flex items-center gap-1.5">
                  <span className="h-1 w-1 rounded-full bg-muted-foreground" />
                  {item}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
