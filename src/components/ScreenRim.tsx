import { useEffect, useState, type ComponentProps } from 'react';
import { createPortal } from 'react-dom';
import { openDesktopSurface } from '../desktop';
import { RimOverlay } from './RimOverlay';

/** Rim drawn over the whole screen, in the desktop shell's transparent click-through window. */
export function ScreenRim(props: ComponentProps<typeof RimOverlay>) {
  const [surface, setSurface] = useState<Window | null>(null);

  useEffect(() => {
    const rim = openDesktopSurface('tvos-rim');
    rim.document.body.style.cssText = 'margin:0;overflow:hidden;background:transparent';
    const style = rim.document.createElement('style');
    style.textContent = '.rim-overlay-canvas{position:fixed;inset:0;width:100vw;height:100vh}';
    rim.document.head.appendChild(style);
    setSurface(rim);
    return () => rim.close();
  }, []);

  return surface ? createPortal(<RimOverlay {...props} />, surface.document.body) : null;
}
