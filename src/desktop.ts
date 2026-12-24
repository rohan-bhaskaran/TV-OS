import type { MusicProvider } from './types';

export type UpdateStatus =
  | { state: 'idle' }
  | { state: 'dev' }
  | { state: 'checking' }
  | { state: 'available'; version: string; releaseDate?: string }
  | { state: 'not-available'; version?: string }
  | { state: 'downloading'; version?: string; percent: number }
  | { state: 'downloaded'; version: string }
  | { state: 'error'; message: string };

/** Bridge exposed by desktop/preload.cjs. Undefined when TV-OS runs in a normal browser. */
export interface DesktopBridge {
  appVersion: string;
  showMain(): void;
  /** window.resizeTo() cannot go below 100px, which is taller than the compact overlay. */
  resizeOverlay(width: number, height: number): void;
  onMainHidden(callback: (hidden: boolean) => void): () => void;
  openAuthLogin(provider: MusicProvider): void;
  onAuthHandoff(callback: (payload: { token: string; provider: MusicProvider }) => void): () => void;
  checkForUpdates(): void;
  downloadUpdate(): void;
  installUpdate(): void;
  onUpdateStatus(callback: (status: UpdateStatus) => void): () => void;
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
