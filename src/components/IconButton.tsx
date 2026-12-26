import type { ReactNode } from 'react';
import { Button, type ButtonProps } from './Button';

export interface IconButtonProps extends Omit<ButtonProps, 'children'> {
  icon: ReactNode;
  /** Names the button, and shows as a tooltip on hover and keyboard focus. */
  label: string;
  /** Shorter text for the tooltip, where the label says more than can be seen. */
  'data-tooltip'?: string;
}

export function IconButton({ icon, label, variant = 'quiet', ...rest }: IconButtonProps) {
  return (
    <Button
      variant={variant}
      className="btn--icon"
      aria-label={label}
      data-tooltip={label}
      {...rest}
    >
      {icon}
    </Button>
  );
}
