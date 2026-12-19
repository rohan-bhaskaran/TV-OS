import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface GlassCircleButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'glass' | 'solid' | 'ghost';
  active?: boolean;
  children: ReactNode;
}

/**
 * Tactile circular liquid-glass button modeled after Lumn.UI's GlassCircleButton + Pressable.
 */
export function GlassCircleButton({
  size = 'md',
  variant = 'glass',
  active = false,
  className = '',
  children,
  ...rest
}: GlassCircleButtonProps) {
  return (
    <button
      type="button"
      className={`glass-circle-btn size-${size} variant-${variant} ${active ? 'is-active' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
