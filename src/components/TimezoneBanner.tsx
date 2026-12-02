import { useMemo, useState } from "react";
import { statusesWithTimezoneMismatch, timezoneMismatchKey } from "../lib/schedule";
import { applyTimezone } from "../lib/statuses";
import { browserTimeZone } from "../lib/time";
import type { Status } from "../lib/types";

const KEY = "statusloop.tzKeep";

const readKept = (): string => {
  try { return localStorage.getItem(KEY) ?? ""; } catch { return ""; }
};

/**
 * Shown when the device's time zone differs from the zone stored on active/paused statuses
 * (travel, a phone setting change). Reminder *times* are wall-clock, so the choice matters:
 * "Switch" keeps 09:00 meaning 09:00 where you are now; "Keep" leaves them on the old zone's clock.
 */
export default function TimezoneBanner({ statuses, onChanged }: { statuses: Status[]; onChanged: () => void }) {
  const deviceTz = browserTimeZone();
  const key = useMemo(() => timezoneMismatchKey(statuses, deviceTz), [statuses, deviceTz]);
  const [kept, setKept] = useState(readKept);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!key || key === kept) return null;
  const mismatched = statusesWithTimezoneMismatch(statuses, deviceTz);
  const zones = [...new Set(mismatched.map((s) => s.timezone))];

  async function switchAll() {
    setBusy(true);
    setError(null);
    const results = await Promise.allSettled(mismatched.map((s) => applyTimezone(s, deviceTz)));
    const failed = results.filter((r) => r.status === "rejected").length;
    setBusy(false);
    if (failed) setError(`${failed} of ${results.length} couldn't be updated. Try again.`);
    onChanged();
  }

  function keep() {
    try { localStorage.setItem(KEY, key); } catch { /* remembered for this session only */ }
    setKept(key);
  }

  return (
    <section className="card tz" role="region" aria-label="Time zone changed">
      <h2 className="push-title">Your time zone changed</h2>
      <p className="muted">
        This device is now on <strong>{deviceTz}</strong>, but {mismatched.length === 1 ? "1 status reminds" : `${mismatched.length} statuses remind`} you
        on <strong>{zones.join(", ")}</strong> time. Switch to keep the same reminder time (for example 09:00) on your local clock.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button className="btn primary grow" onClick={() => void switchAll()} disabled={busy}>{busy ? "Updating…" : `Switch to ${deviceTz}`}</button>
        <button className="btn ghost grow" onClick={keep} disabled={busy}>Keep {zones.length === 1 ? zones[0] : "current"}</button>
      </div>
    </section>
  );
}
