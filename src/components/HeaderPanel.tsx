import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { FloatingPanel } from './FloatingPanel';
import { IconButton } from './IconButton';
import { scrollbarWidth } from '../reader/useScrollbarWidth';

const EDGE = 8;

export interface HeaderPanelProps {
  icon: ReactNode;
  /** Names both the button and the window. */
  label: string;
  width: number;
  /** Mounted only while the window is open. */
  children: ReactNode;
}

/** A header button that opens a floating window below itself. */
export function HeaderPanel({ icon, label, width, children }: HeaderPanelProps) {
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
      <IconButton
        icon={icon}
        label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={show}
      />
      {place && (
        <FloatingPanel label={label} {...place} width={width} onClose={close}>
          <header className="panel__header">
            <h2 className="panel__title">{label}</h2>
            <Button variant="quiet" onClick={close}>
              Close
            </Button>
          </header>
          {children}
        </FloatingPanel>
      )}
    </span>
  );
}
