import { useState } from "react";
import { isNative } from "../lib/platform";
import { useInstallPrompt } from "../lib/useInstallPrompt";

const DISMISS_KEY = "statusloop.installDismissed";

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

export default function InstallPrompt() {
  const { canInstall, showIOSHint, promptInstall } = useInstallPrompt();
  const [dismissed, setDismissed] = useState(readDismissed);

  if (isNative() || dismissed || (!canInstall && !showIOSHint)) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* storage unavailable; just hide for this session */
    }
    setDismissed(true);
  };

  return (
    <div className="install-banner" role="region" aria-label="Install StatusLoop">
      <div className="install-text">
        <strong>Install StatusLoop</strong>
        {canInstall ? (
          <span>Add it to your home screen to get reminder notifications.</span>
        ) : (
          <span>
            On iPhone/iPad: tap the Share icon, then “Add to Home Screen”. Reminders
            work best after installing (iOS 16.4+).
          </span>
        )}
      </div>
      <div className="install-actions">
        {canInstall && (
          <button className="btn primary" onClick={() => void promptInstall()}>
            Install
          </button>
        )}
        <button className="btn ghost" onClick={dismiss}>
          Not now
        </button>
      </div>
    </div>
  );
}
