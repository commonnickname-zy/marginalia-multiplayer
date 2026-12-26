import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// Of a group of radio buttons, Tab only stops at the chosen one.
const FOCUSABLE =
  'button:not([disabled]), textarea:not([disabled]), [href], input:not([disabled], [type="radio"]), input[type="radio"]:checked, select:not([disabled])';

export interface FloatingPanelProps {
  label: string;
  /** Viewport coordinates of the panel's top-left corner and its width. */
  top: number;
  left: number;
  width: number;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Lightly modal dialog: a transparent backdrop (click outside closes it, and keeps pointer input
 * from reaching the book iframes), Escape closes, and Tab stays inside.
 */
export function FloatingPanel({ label, top, left, width, onClose, children }: FloatingPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // A layout effect: Escape must work from the first moment the panel can be seen.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    (panel?.querySelector<HTMLElement>('textarea') ?? panel)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current();
      } else if (event.key === 'Tab' && panel) {
        const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        if (!panel.contains(document.activeElement)) {
          event.preventDefault();
          first.focus();
        } else if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return createPortal(
    <div className="floating-backdrop" onPointerDown={() => onCloseRef.current()}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className="floating-panel"
        style={{ top, left, width, maxHeight: `min(32rem, calc(100vh - ${top}px - 1rem))` }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
