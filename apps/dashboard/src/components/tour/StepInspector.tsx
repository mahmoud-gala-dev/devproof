import type { TourStepInput } from '@devproof/tour-core/player';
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
  if (!step) {
    return (
      <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground" data-testid="inspector-empty">
        Select a step to edit its copy, route, selector and tooltip.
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
        <h3 className="text-sm font-medium">Step {step.position}</h3>
        <div className="flex gap-1" role="group" aria-label="Editing locale">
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
          This step has neither a selector nor a screenshot, so it cannot be saved.
        </p>
      ) : null}

      <label className="block text-xs font-medium">
        Title ({locale})
        <input
          className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
          value={title}
          onChange={(event) => onChange({ title: { ...step.title, [locale]: event.target.value } })}
          data-testid="inspector-title"
        />
      </label>

      <label className="block text-xs font-medium">
        Description ({locale})
        <textarea
          className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
          rows={3}
          value={description}
          onChange={(event) => onChange({ description: { ...step.description, [locale]: event.target.value } })}
          data-testid="inspector-description"
        />
      </label>

      <label className="block text-xs font-medium">
        Route
        <input
          className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
          value={step.route}
          onChange={(event) => onChange({ route: event.target.value })}
          data-testid="inspector-route"
        />
      </label>

      <label className="block text-xs font-medium">
        Selector
        <input
          className="mt-1 w-full rounded-md border bg-background p-2 font-mono text-xs"
          value={selector}
          onChange={(event) => onChange({ selector: { ...step.selector, primary: event.target.value } })}
          data-testid="inspector-selector"
        />
      </label>

      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-medium">
          Kind
          <select
            className="mt-1 w-full rounded-md border bg-background p-2 text-sm"
            value={step.kind}
            onChange={(event) => onChange({ kind: event.target.value as TourStepInput['kind'] })}
            data-testid="inspector-kind"
          >
            <option value="EXPLAIN">Explain</option>
            <option value="ACTION">Action</option>
          </select>
        </label>
        <label className="block text-xs font-medium">
          Tooltip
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
          <Badge tone="warning">Sandbox only</Badge>
          An action step is validated in the sandbox; it is never replayed against a production URL.
        </p>
      ) : null}
    </div>
  );
}
