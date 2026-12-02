import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import ReminderSettings from "../components/ReminderSettings";
import TimezoneBanner from "../components/TimezoneBanner";
import StatusCard from "../components/StatusCard";
import { groupStatuses } from "../lib/dashboard";
import { deleteStatus, getMediaUrls, getStore, isStoragePersistent, listStatuses, pauseStatus, resumeStatus, revokeUrls } from "../lib/statuses";
import type { Status } from "../lib/types";

export default function Dashboard() {
  const [items, setItems] = useState<Status[] | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await listStatuses();
      setItems(list);
      setError(null);
      const paths = list.map((s) => s.media_path).filter((p): p is string => !!p);
      // Thumbnails are best-effort; a failure must not hide the list.
      getMediaUrls(paths).then((next) => setUrls((prev) => { revokeUrls(prev); return next; })).catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load statuses.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => () => setUrls((prev) => { revokeUrls(prev); return {}; }), []);

  // Keep "due now" and the relative times fresh, and refetch when the app returns to the foreground.
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        setNow(Date.now());
        void load();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  async function act(s: Status, fn: () => Promise<unknown>) {
    setBusyId(s.id);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Please try again.");
    } finally {
      setBusyId(null);
    }
  }
  const onPause = (s: Status) => void act(s, () => pauseStatus(s.id));
  const onResume = (s: Status) => void act(s, () => resumeStatus(s));
  const onDelete = (s: Status) => {
    const what = s.caption?.trim() ? `“${s.caption.trim().slice(0, 40)}”` : "this status";
    if (window.confirm(`Delete ${what}? Reminders stop and the saved media is removed from this device.`)) void act(s, () => deleteStatus(s));
  };

  const groups = useMemo(() => groupStatuses(items ?? [], now), [items, now]);
  const empty = items !== null && items.length === 0;

  const section = (title: string, list: Status[], variant: "due" | "active" | "paused" | "completed") =>
    list.length > 0 && (
      <section aria-labelledby={`h-${variant}`}>
        <h2 id={`h-${variant}`} className="section-title">
          {title} <span className="count">{list.length}</span>
        </h2>
        {list.map((s) => (
          <StatusCard
            key={s.id}
            status={s}
            variant={variant}
            now={now}
            mediaUrl={s.media_path ? urls[s.media_path] : undefined}
            busy={busyId === s.id}
            onPause={onPause}
            onResume={onResume}
            onDelete={onDelete}
          />
        ))}
      </section>
    );

  return (
    <main className="container">
      <div className="page-head">
        <h1>Your statuses</h1>
        <Link to="/new" className="btn primary">Add status</Link>
      </div>

      <ReminderSettings />
      {items && <TimezoneBanner statuses={items} onChanged={() => void load()} />}

      {!isStoragePersistent() && <p className="error" role="alert">Your browser is blocking storage, so statuses will be lost when you close this tab.</p>}
      {getStore().recoveredFrom && <p className="error" role="alert">Some saved data couldn't be read. A backup copy was kept on this device ({getStore().recoveredFrom}).</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {items === null && !error && <p className="muted">Loading…</p>}

      {empty && (
        <div className="card empty">
          <h2>Nothing scheduled yet</h2>
          <p className="muted">Add a photo, video or text status and we’ll remind you to repost it every 24 hours. Everything stays on this device.</p>
        </div>
      )}

      {section("Due now", groups.due, "due")}
      {section("Active", groups.active, "active")}
      {section("Paused", groups.paused, "paused")}
      {section("Completed", groups.completed, "completed")}
    </main>
  );
}
