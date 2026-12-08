import type { TourStepInput } from '@devproof/tour-core/player';
import { useI18n } from '../../lib/i18n';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';

const TOOLTIP_POSITIONS = ['auto', 'top', 'right', 'bottom', 'left'] as const;

export interface StepInspectorProps {
  step: TourStepInput | null;
  locale: 'en' | 'ar';
  onLocaleChange: (locale: 'en' | 'ar') => void;
  onChange: (patch: Partial<TourStepInput>) => void;
}

/**
 * The inspector edits one step in one locale. Switching the locale switches which
 * copy is written, so editing Arabic never touches English.
 */
export function StepInspector({ step, locale, onLocaleChange, onChange }: StepInspectorProps): JSX.Element {
  const { t } = useI18n();
  if (!step) {
    return (
      <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground" data-testid="inspector-empty">
        {t('editor.inspectorEmpty')}
      </div>
    );
  }

  const title = step.title?.[locale] ?? '';
  const description = step.description?.[locale] ?? '';
  const selector = step.selector?.primary ?? '';
  const missing = !selector.trim();

  return (
    <div className="space-y-3" data-testid="step-inspector">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">
          {t('editor.stepNumber', { position: step.position })}
        </h3>
        <div className="flex gap-1" role="group" aria-label={t('editor.editingLocale')}>
          {(['en', 'ar'] as const).map((option) => (
            <Button
              key={option}
              size="sm"
              variant={locale === option ? 'primary' : 'outline'}
              onClick={() => onLocaleChange(option)}
              data-testid={`locale-${option}`}
            >
              {option === 'en' ? 'English' : 'العربية'}
            </Button>
          ))}
        </div>
      </div>

      {missing ? (
        <p className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs" data-testid="inspector-missing-target">
          {t('editor.missingTarget')}
        </p>
      ) : null}

      <label className="block text-xs font-medium">
        {t('editor.titleField', { locale })}
        <input
          className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
          value={title}
          onChange={(event) => onChange({ title: { ...step.title, [locale]: event.target.value } })}
          data-testid="inspector-title"
        />
      </label>

      <label className="block text-xs font-medium">
        {t('editor.descriptionField', { locale })}
        <textarea
          className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
          rows={3}
          value={description}
          onChange={(event) => onChange({ description: { ...step.description, [locale]: event.target.value } })}
          data-testid="inspector-description"
        />
      </label>

      <label className="block text-xs font-medium">
        {t('editor.narrationScript', { locale })}
        <textarea
          className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
          rows={3}
          value={step.narrationScript?.[locale] ?? ''}
          placeholder={t('editor.narrationScriptHint')}
          onChange={(event) =>
            onChange({ narrationScript: { ...(step.narrationScript ?? {}), [locale]: event.target.value } })
          }
          data-testid="inspector-narration-script"
        />
      </label>

      <label className="block text-xs font-medium">
        {t('editor.route')}
        <input
          className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
          value={step.route}
          onChange={(event) => onChange({ route: event.target.value })}
          data-testid="inspector-route"
        />
      </label>

      <label className="block text-xs font-medium">
        {t('editor.selector')}
        <input
          className="mt-1 w-full rounded-md border bg-background p-2 font-mono text-xs"
          value={selector}
          onChange={(event) => onChange({ selector: { ...step.selector, primary: event.target.value } })}
          data-testid="inspector-selector"
        />
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-medium">
          {t('editor.kind')}
          <select
            className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
            value={step.kind}
            onChange={(event) => onChange({ kind: event.target.value as TourStepInput['kind'] })}
            data-testid="inspector-kind"
          >
            <option value="EXPLAIN">{t('editor.kindExplain')}</option>
            <option value="ACTION">{t('editor.kindAction')}</option>
          </select>
        </label>
        <label className="block text-xs font-medium">
          {t('editor.tooltip')}
          <select
            className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
            value={step.tooltipPosition ?? 'auto'}
            onChange={(event) => onChange({ tooltipPosition: event.target.value as TourStepInput['tooltipPosition'] })}
            data-testid="inspector-tooltip"
          >
            {TOOLTIP_POSITIONS.map((position) => (
              <option key={position} value={position}>
                {position}
              </option>
            ))}
          </select>
        </label>
      </div>

      {step.kind === 'ACTION' ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge tone="warning">{t('editor.sandboxOnly')}</Badge>
          {t('editor.actionStepNote')}
        </p>
      ) : null}
    </div>
  );
}
