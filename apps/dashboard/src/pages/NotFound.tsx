import { Link } from 'react-router-dom';
import { useI18n } from '../lib/i18n';
import { Button } from '../components/ui/button';

export function NotFoundPage(): JSX.Element {
  const { t } = useI18n();
  return (
    <div className="grid min-h-[60vh] place-items-center text-center">
      <div className="space-y-3">
        <p className="font-display text-4xl font-semibold text-muted-foreground">404</p>
        <h1 className="font-display text-lg font-semibold">{t('notFound.title')}</h1>
        <p className="text-xs text-muted-foreground">{t('notFound.body')}</p>
        <Link to="/">
          <Button variant="outline">{t('notFound.back')}</Button>
        </Link>
      </div>
    </div>
  );
}
