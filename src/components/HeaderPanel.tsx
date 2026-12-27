import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { FloatingPanel } from './FloatingPanel';
import { IconButton } from './IconButton';
import { closeIcon } from './icons';
import { scrollbarWidth } from '../reader/useScrollbarWidth';

const EDGE = 8;

export interface HeaderPanelProps {
  /** The button's icon, or its text. */
  icon?: ReactNode;
  text?: ReactNode;
  /** Names the window, and the button unless it has text of its own. */
  label: string;
  width: number;
  /** Mounted only while the window is open. A function is given a way to close it. */
  children: ReactNode | ((close: () => void) => ReactNode);
}

/** A header button that opens a floating window below itself. */
export function HeaderPanel({ icon, text, label, width, children }: HeaderPanelProps) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const open = place !== null;

  const show = useCallback(() => {
    const button = anchorRef.current!.getBoundingClientRect();
    const right = window.innerWidth - scrollbarWidth() - EDGE;
    setPlace({
      top: button.bottom + EDGE,
      left: Math.max(EDGE, Math.min(button.left, right - width)),
    });
  }, [width]);

  useLayoutEffect(() => {
    if (!open) return;
    window.addEventListener('resize', show);
    return () => window.removeEventListener('resize', show);
  }, [open, show]);

  const close = () => {
    setPlace(null);
    anchorRef.current?.querySelector('button')?.focus();
  };

  return (
    <span ref={anchorRef} className="header-panel">
      {text ? (
        <button
          type="button"
          className="text-button"
          title={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={show}
        >
          {text}
        </button>
      ) : (
        <IconButton
          icon={icon}
          label={label}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={show}
        />
      )}
      {place && (
        <FloatingPanel label={label} {...place} width={width} onClose={close}>
          <header className="panel__header">
            <h2 className="panel__title">{label}</h2>
            <IconButton icon={closeIcon} label="Close" onClick={close} />
          </header>
          {typeof children === 'function' ? children(close) : children}
        </FloatingPanel>
      )}
    </span>
  );
}
