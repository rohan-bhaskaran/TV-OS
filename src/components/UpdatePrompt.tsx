import { Download, RefreshCw, Sparkles, X } from 'lucide-react';
import type { UpdateStatus } from '../desktop';

interface UpdatePromptProps {
  status: UpdateStatus;
  dismissed: boolean;
  onDownload: () => void;
  onInstall: () => void;
  onDismiss: () => void;
}

export function UpdatePrompt({
  status,
  dismissed,
  onDownload,
  onInstall,
  onDismiss,
}: UpdatePromptProps) {
  if (dismissed) return null;
  if (
    status.state !== 'available' &&
    status.state !== 'downloading' &&
    status.state !== 'downloaded'
  ) {
    return null;
  }

  return (
    <div className="tvos-update-prompt liquid-glass" role="status" aria-live="polite">
      <div className="tvos-update-head">
        <span className="tvos-update-icon" aria-hidden="true">
          {status.state === 'downloaded' ? (
            <RefreshCw size={15} />
          ) : status.state === 'downloading' ? (
            <Download size={15} />
          ) : (
            <Sparkles size={15} />
          )}
        </span>
        <div className="tvos-update-copy">
          {status.state === 'available' && (
            <>
              <div className="tvos-update-title">Update available · v{status.version}</div>
              <div className="tvos-update-sub">A newer version of TV-OS is ready to download.</div>
            </>
          )}
          {status.state === 'downloading' && (
            <>
              <div className="tvos-update-title">
                Downloading update · {Math.round(status.percent)}%
              </div>
              <div className="tvos-update-bar" aria-hidden="true">
                <div
                  className="tvos-update-bar-fill"
                  style={{ width: `${Math.max(4, Math.min(100, status.percent))}%` }}
                />
              </div>
            </>
          )}
          {status.state === 'downloaded' && (
            <>
              <div className="tvos-update-title">TV-OS v{status.version} is ready</div>
              <div className="tvos-update-sub">Restart now to finish installing the update.</div>
            </>
          )}
        </div>
        {status.state !== 'downloading' && (
          <button
            type="button"
            className="tvos-update-close"
            onClick={onDismiss}
            aria-label="Dismiss update notification"
          >
            <X size={13} />
          </button>
        )}
      </div>

      {status.state === 'available' && (
        <div className="tvos-update-actions">
          <button type="button" className="tvos-update-btn is-primary" onClick={onDownload}>
            <Download size={13} />
            <span>Update now</span>
          </button>
          <button type="button" className="tvos-update-btn" onClick={onDismiss}>
            Later
          </button>
        </div>
      )}

      {status.state === 'downloaded' && (
        <div className="tvos-update-actions">
          <button type="button" className="tvos-update-btn is-primary" onClick={onInstall}>
            <RefreshCw size={13} />
            <span>Restart &amp; install</span>
          </button>
          <button type="button" className="tvos-update-btn" onClick={onDismiss}>
            On next quit
          </button>
        </div>
      )}
    </div>
  );
}
