import { driver } from 'driver.js';
import type { DriveStep, Driver, PopoverDOM } from 'driver.js';
import { pickLocale, type PlayerStep } from '@devproof/tour-core/player';
import type { InteractionResult, PlayerHost } from './controller.js';

export interface DriverHostOptions {
  locale?: string;
  defaultLocale: string;
  onNext: () => void;
  onPrevious: () => void;
  onSkip: () => void;
  /**
   * The row the narration controls are drawn into. It lives inside the popover so
   * the controls are above Driver's overlay; the caller portals React into it.
   */
  onNarrationSlot?: (node: HTMLElement | null) => void;
}

export interface DriverHost extends PlayerHost {
  driver: Driver;
}

/**
 * Driver.js is the renderer, not the brain: the controller decides which step is
 * current, and this host only draws it. Navigation lives in our own footer so a
 * paused, skipped or action-driven step behaves the same in every mode.
 */
export function createDriverHost(options: DriverHostOptions): DriverHost {
  const instance = driver({
    animate: true,
    allowClose: false,
    overlayOpacity: 0.6,
    stagePadding: 8,
    stageRadius: 8,
    smoothScroll: true,
    showButtons: [],
    showProgress: false,
    allowKeyboardControl: false,
  });

  const locale = options.locale ?? options.defaultLocale;

  function elementFor(step: PlayerStep): Element | null {
    const candidates = [step.selector.primary, ...step.selector.fallbacks].filter((value) => value.trim().length > 0);
    for (const candidate of candidates) {
      try {
        const element = document.querySelector(candidate);
        if (element) return element;
      } catch {
        // A selector the browser cannot parse is not fatal: the next fallback is tried.
      }
    }
    return null;
  }

  function decorate(popover: PopoverDOM, step: PlayerStep, index: number, total: number): void {
    popover.wrapper.setAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
    popover.wrapper.setAttribute('data-dp-popover', '');
    popover.wrapper.setAttribute('data-dp-step', String(index + 1));

    const footer = document.createElement('div');
    footer.className = 'dp-tour-footer';
    footer.setAttribute('data-dp-footer', '');

    Object.assign(footer.style, {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '12px',
      marginTop: '10px',
    });
    const styleButton = (button: HTMLButtonElement, accent: boolean): void => {
      Object.assign(button.style, {
        padding: '5px 12px',
        borderRadius: '6px',
        border: '1px solid #d1d5db',
        background: accent ? '#2563eb' : '#ffffff',
        color: accent ? '#ffffff' : '#111827',
        fontSize: '13px',
        lineHeight: '18px',
        cursor: 'pointer',
      });
    };

    const progress = document.createElement('span');
    progress.className = 'dp-tour-progress';
    progress.setAttribute('data-dp-footer-progress', '');
    // In an RTL popover the bidi algorithm reorders "1 / 3" into "3 / 1". The
    // counter is a left-to-right number, so it is isolated and given its own
    // direction; the rest of the popover stays RTL.
    progress.dir = 'ltr';
    progress.style.unicodeBidi = 'isolate';
    progress.textContent = `${index + 1} / ${total}`;

    const buttons = document.createElement('div');
    buttons.className = 'dp-tour-buttons';

    if (index > 0) {
      const previous = document.createElement('button');
      previous.type = 'button';
      previous.textContent = locale === 'ar' ? 'السابق' : 'Previous';
      previous.setAttribute('data-dp-prev', '');
      previous.addEventListener('click', () => options.onPrevious());
      styleButton(previous, false);
      buttons.appendChild(previous);
    }

    const next = document.createElement('button');
    next.type = 'button';
    next.setAttribute('data-dp-next', '');
    next.textContent = index === total - 1 ? (locale === 'ar' ? 'تم' : 'Done') : locale === 'ar' ? 'التالي' : 'Next';
    next.addEventListener('click', () => options.onNext());
    styleButton(next, true);
    buttons.appendChild(next);

    const skip = document.createElement('button');
    skip.type = 'button';
    skip.setAttribute('data-dp-skip', '');
    skip.className = 'dp-tour-skip';
    skip.textContent = locale === 'ar' ? 'تخطي' : 'Skip';
    skip.addEventListener('click', () => options.onSkip());
    styleButton(skip, false);
    buttons.appendChild(skip);

    Object.assign(progress.style, { fontSize: '12px', opacity: '0.7', whiteSpace: 'nowrap' });
    Object.assign(buttons.style, { display: 'flex', alignItems: 'center', gap: '6px' });

    // Narration controls sit above the footer, inside the popover: a floating bar
    // elsewhere on the page is behind Driver's overlay and cannot be clicked.
    const narration = document.createElement('div');
    narration.setAttribute('data-dp-narration-slot', '');
    Object.assign(narration.style, {
      display: 'flex',
      alignItems: 'center',
      gap: '6px',
      flexWrap: 'wrap',
      marginTop: '10px',
    });
    popover.footer.parentElement?.insertBefore(narration, popover.footer);
    options.onNarrationSlot?.(narration);

    footer.appendChild(progress);
    footer.appendChild(buttons);
    popover.footer.appendChild(footer);
    // Driver hides its own footer when it has no buttons of its own; ours live here,
    // so the footer has to be shown or the navigation is invisible to the user.
    popover.footer.style.display = 'flex';

  }

  return {
    driver: instance,

    show(step: PlayerStep, index: number, total: number) {
      const element = elementFor(step);
      const definition: DriveStep = {
        ...(element ? { element } : {}),
        popover: {
          title: pickLocale(step.title, locale, options.defaultLocale),
          description: pickLocale(step.description, locale, options.defaultLocale),
          side: step.tooltipPosition === 'auto' ? 'bottom' : step.tooltipPosition,
          // Driver does not mirror itself: in Arabic the popover starts from the
          // right, so its edge and arrow stay on the side the reader starts from.
          align: locale === 'ar' ? 'end' : 'start',
          showButtons: [],
          showProgress: false,
          onPopoverRender: (popover: PopoverDOM) => decorate(popover, step, index, total),
        },
      };
      instance.highlight(definition);
    },

    hide() {
      instance.destroy();
    },

    destroy() {
      instance.destroy();
    },

    /** Watch for the interaction an ACTION step declares, and give up after the timeout. */
    waitForInteraction(step: PlayerStep, timeoutMs: number): Promise<InteractionResult> {
      const action = step.expectedAction;
      if (!action || (action.type !== 'click' && action.type !== 'input' && action.type !== 'navigate')) {
        return Promise.resolve('unsupported');
      }
      const selector = action.selector ?? step.selector.primary;

      return new Promise<InteractionResult>((resolve) => {
        let settled = false;
        const finish = (result: InteractionResult) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(result);
        };

        const onClick = (event: Event) => {
          const node = event.target as Element | null;
          if (!node) return;
          if (!selector) {
            finish('satisfied');
            return;
          }
          try {
            if (node.closest(selector)) finish('satisfied');
          } catch {
            // An unparseable selector cannot match anything; the timeout decides.
          }
        };
        const onInput = () => finish('satisfied');
        const onNavigate = () => finish('satisfied');

        const timer = setTimeout(() => finish('timeout'), Math.max(1_000, timeoutMs));

        function cleanup(): void {
          clearTimeout(timer);
          document.removeEventListener('click', onClick, true);
          document.removeEventListener('input', onInput, true);
          window.removeEventListener('popstate', onNavigate);
          window.removeEventListener('hashchange', onNavigate);
        }

        if (action.type === 'click') document.addEventListener('click', onClick, true);
        else if (action.type === 'input') document.addEventListener('input', onInput, true);
        else {
          window.addEventListener('popstate', onNavigate);
          window.addEventListener('hashchange', onNavigate);
        }
      });
    },
  };
}
