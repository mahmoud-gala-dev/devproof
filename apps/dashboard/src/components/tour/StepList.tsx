import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '../../lib/i18n';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';

export interface StepListItem {
  position: number;
  title: string;
  route: string;
  selector: string;
  kind: string;
}

function SortableRow({ step, selected, onSelect, onDelete }: { step: StepListItem; selected: boolean; onSelect: () => void; onDelete: () => void }) {
  const { t } = useI18n();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: step.position });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.6 : 1 }}
      className={`flex items-start gap-2 rounded-md border p-2 ${selected ? 'border-primary bg-primary/5' : 'border-border'}`}
      data-testid={`step-row-${step.position}`}
    >
      <button
        type="button"
        className="mt-0.5 cursor-grab text-muted-foreground"
        aria-label={t('editor.reorder', { position: step.position })}
        data-testid={`step-handle-${step.position}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <button type="button" className="flex-1 text-start" onClick={onSelect} data-testid={`step-select-${step.position}`}>
        <span className="block text-sm font-medium">
          {step.position}. {step.title || t('editor.untitled')}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {step.route} · {step.selector || t('editor.noSelector')}
        </span>
      </button>
      <Badge tone={step.kind === 'ACTION' ? 'warning' : 'neutral'}>{step.kind}</Badge>
      <Button variant="ghost" size="icon" aria-label={t('editor.deleteStep', { position: step.position })} data-testid={`step-delete-${step.position}`} onClick={onDelete}>
        <Trash2 className="h-4 w-4" />
      </Button>
    </li>
  );
}

/**
 * The step list. Dragging is dnd-kit; the order that comes out is a pair of
 * positions the editor turns into a new step list, so the list itself holds no
 * state and cannot disagree with what will be saved.
 */
export function StepList({
  steps,
  selected,
  onSelect,
  onDelete,
  onMove,
  onAdd,
  canAdd,
}: {
  steps: StepListItem[];
  selected: number;
  onSelect: (position: number) => void;
  onDelete: (position: number) => void;
  onMove: (from: number, to: number) => void;
  onAdd: () => void;
  canAdd: boolean;
}): JSX.Element {
  const { t } = useI18n();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragEnd(event: DragEndEvent): void {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    // The editor owns the reorder and the renumbering; the list only reports the pair.
    onMove(Number(active.id), Number(over.id));
  }

  return (
    <div className="space-y-2" data-testid="step-list">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{t('editor.stepsCount', { count: steps.length })}</h3>
        <Button size="sm" variant="outline" onClick={onAdd} disabled={!canAdd} data-testid="step-add">
          <Plus className="me-1 h-4 w-4" /> {t('editor.addStep')}
        </Button>
      </div>
      {steps.length === 0 ? (
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          {t('editor.noStepsYet')}
        </p>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={steps.map((step) => step.position)} strategy={verticalListSortingStrategy}>
            <ul className="space-y-2">
              {steps.map((step) => (
                <SortableRow
                  key={step.position}
                  step={step}
                  selected={step.position === selected}
                  onSelect={() => onSelect(step.position)}
                  onDelete={() => onDelete(step.position)}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}
