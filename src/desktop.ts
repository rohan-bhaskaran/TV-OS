/** Bridge exposed by desktop/preload.cjs. Undefined when TV-OS runs in a normal browser. */
export interface DesktopBridge {
  showMain(): void;
  /** window.resizeTo() cannot go below 100px, which is taller than the compact overlay. */
  resizeOverlay(width: number, height: number): void;
  onMainHidden(callback: (hidden: boolean) => void): () => void;
}

export const desktop: DesktopBridge | undefined =
  typeof window === 'undefined'
    ? undefined
    : (window as Window & { tvosDesktop?: DesktopBridge }).tvosDesktop;

export function focusMain(): void {
  if (desktop) desktop.showMain();
  else window.focus();
}

/** Open a blank window that shares this page's scripts and styles, so React can portal into it. */
export function openDesktopSurface(name: 'tvos-overlay' | 'tvos-rim', size?: { width: number; height: number }): Window {
  const surface = window.open('about:blank', name, size ? `width=${size.width},height=${size.height}` : '');
  if (!surface) throw new Error('The desktop window could not be opened.');
  return surface;
}
