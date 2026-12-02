import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { dayLabel } from "../lib/dashboard";
import {
  copyToClipboard, downloadFile, getShareSupport, ShareError, shareToWhatsApp, toShareFile,
} from "../lib/repost";
import { shareNative } from "../lib/nativeShare";
import { isNative } from "../lib/platform";
import { confirmRepost, downloadMedia, getStatus, resumeStatus } from "../lib/statuses";
import { formatDue } from "../lib/time";
import type { ConfirmResult, Status } from "../lib/types";

type MediaState = "none" | "loading" | "ready" | "error";
type Phase = "ready" | "confirm" | "saving" | "done";

const errMsg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

export default function Repost() {
  const { id = "" } = useParams();
  const [status, setStatus] = useState<Status | null | undefined>(undefined); // undefined = loading, null = not found
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState(() => Date.now());

  const [file, setFile] = useState<File | null>(null);
  const [media, setMedia] = useState<MediaState>("none");
  const [mediaError, setMediaError] = useState<string | null>(null);

  const [phase, setPhase] = useState<Phase>("ready");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ConfirmResult | null>(null);
  const [forceFallback, setForceFallback] = useState(false);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const [busy, setBusy] = useState(false);

  // ---- load the status ----
  const load = async () => {
    setStatus(undefined);
    setLoadError(null);
    try {
      const s = await getStatus(id);
      setLoadedAt(Date.now());
      setStatus(s);
    } catch (e) {
      setLoadError(errMsg(e, "Could not load this status."));
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const view: "loading" | "missing" | "completed" | "paused" | "notdue" | "due" =
    status === undefined ? "loading"
    : status === null ? "missing"
    : status.state === "completed" ? "completed"
    : status.state === "paused" ? "paused"
    : !status.next_due_at || Date.parse(status.next_due_at) > loadedAt ? "notdue"
    : "due";

  // ---- download the media up front so the share call can run straight from the tap ----
  const mediaPath = status?.media_path ?? null;
  const mediaType = status?.media_type;
  const loadMedia = async () => {
    if (!mediaPath || (mediaType !== "image" && mediaType !== "video")) return;
    setMedia("loading");
    setMediaError(null);
    try {
      const blob = await downloadMedia(mediaPath);
      setFile(toShareFile(blob, mediaPath, mediaType));
      setMedia("ready");
    } catch (e) {
      setMedia("error");
      setMediaError(errMsg(e, "Could not download the media."));
    }
  };
  useEffect(() => {
    if (view === "due" && mediaPath) void loadMedia();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, mediaPath]);

  const previewUrl = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  const mediaReady = mediaType === "text" || media === "ready";
  const native = isNative();
  const support = !mediaReady || forceFallback ? "fallback" : native ? "share" : getShareSupport(file);
  const caption = status?.caption?.trim() ?? "";

  // ---- actions ----
  async function onShare() {
    setError(null);
    setNote(null);
    try {
      const outcome = native ? await shareNative({ file, text: caption }) : await shareToWhatsApp({ file, text: caption });
      if (outcome === "cancelled") setNote("The share sheet was closed before sharing.");
      setPhase("confirm");
    } catch (e) {
      if (e instanceof ShareError && e.reason === "unsupported") setForceFallback(true);
      else setError(errMsg(e, "Could not open the share sheet."));
    }
  }

  async function onConfirm() {
    if (!status) return;
    setPhase("saving");
    setError(null);
    try {
      setResult(await confirmRepost(status.id));
      setPhase("done");
    } catch (e) {
      setError(errMsg(e, "Could not save. Please try again."));
      setPhase("confirm");
    }
  }

  async function onCopy() {
    setCopied((await copyToClipboard(caption)) ? "yes" : "no");
  }

  async function onResume() {
    if (!status) return;
    setBusy(true);
    setError(null);
    try {
      setStatus(await resumeStatus(status));
      setLoadedAt(Date.now());
    } catch (e) {
      setError(errMsg(e, "Could not resume."));
    } finally {
      setBusy(false);
    }
  }

  // ---- render ----
  const back = <p><Link to="/" className="link">← Back to dashboard</Link></p>;

  if (loadError) {
    return (
      <main className="container">
        {back}
        <p className="error" role="alert">{loadError}</p>
        <button className="btn ghost" onClick={() => void load()}>Try again</button>
      </main>
    );
  }
  if (view === "loading") return <main className="container"><p className="muted">Loading…</p></main>;
  if (view === "missing" || !status) {
    return (
      <main className="container">
        {back}
        <h1>Status not found</h1>
        <p className="muted">It may have been deleted from this device.</p>
      </main>
    );
  }

  if (phase === "done" && result) {
    const s = result.status;
    return (
      <main className="container">
        <div className="card done" role="status">
          {!result.logged ? (
            <>
              <h1>Already recorded</h1>
              <p className="muted">Today’s repost was already logged, so nothing changed.</p>
            </>
          ) : s.state === "completed" ? (
            <>
              <h1>🎉 All done!</h1>
              <p>You reposted {s.total_days} of {s.total_days} days. This status is complete.</p>
            </>
          ) : (
            <>
              <h1>Logged ✓</h1>
              <p>{s.days_completed} of {s.total_days} days done.</p>
              {s.next_due_at && <p className="muted">Next reminder: <strong>{formatDue(s.next_due_at, s.timezone)}</strong> ({s.timezone})</p>}
            </>
          )}
          <Link to="/" className="btn primary">Back to dashboard</Link>
        </div>
      </main>
    );
  }

  if (view === "completed") {
    return (
      <main className="container">
        {back}
        <h1>Already complete</h1>
        <p className="muted">All {status.total_days} days of this status are done.</p>
      </main>
    );
  }

  if (view === "paused") {
    return (
      <main className="container">
        {back}
        <h1>Paused</h1>
        <p className="muted">Reminders for this status are paused. Resume to continue from the next reminder time.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary" onClick={() => void onResume()} disabled={busy}>Resume reminders</button>
      </main>
    );
  }

  if (view === "notdue") {
    return (
      <main className="container">
        {back}
        <h1>Not due yet</h1>
        <p className="muted">
          {status.next_due_at
            ? <>Your next reminder is <strong>{formatDue(status.next_due_at, status.timezone)}</strong> ({status.timezone}).</>
            : "No reminder is scheduled."}
        </p>
      </main>
    );
  }

  // view === "due"
  const showConfirm = phase === "confirm" || phase === "saving" || (support === "fallback" && mediaReady);
  const saving = phase === "saving";

  return (
    <main className="container">
      {back}
      <h1>Repost now</h1>
      <p className="muted">{dayLabel(status)}</p>

      <div className="card stack">
        {status.media_type === "text" ? (
          <div className="text-preview">{caption}</div>
        ) : media === "loading" ? (
          <p className="muted" data-testid="media-loading">Preparing your {status.media_type}…</p>
        ) : media === "error" ? (
          <>
            <p className="error" role="alert">{mediaError}</p>
            <button className="btn ghost" onClick={() => void loadMedia()}>Try again</button>
          </>
        ) : previewUrl ? (
          status.media_type === "image"
            ? <img className="preview" src={previewUrl} alt="Your status" />
            : <video className="preview" src={previewUrl} controls muted playsInline />
        ) : null}

        {status.media_type !== "text" && caption && <p className="caption">{caption}</p>}

        {support === "share" && phase !== "confirm" && phase !== "saving" && (
          <>
            <button className="btn primary" onClick={() => void onShare()} disabled={!mediaReady}>Repost now</button>
            <p className="muted small-text">Pick <strong>WhatsApp</strong>, then <strong>My status</strong>. You stay in control — StatusLoop never posts for you.</p>
          </>
        )}

        {support === "fallback" && mediaReady && (
          <div className="fallback" data-testid="fallback">
            <p><strong>Sharing isn’t available here.</strong> Do it manually in three steps:</p>
            <ol>
              {status.media_type !== "text" && (
                <li>
                  <button className="btn ghost" onClick={() => file && downloadFile(file)}>Download {status.media_type}</button>
                </li>
              )}
              <li>
                <button className="btn ghost" onClick={() => void onCopy()} disabled={!caption}>Copy {status.media_type === "text" ? "text" : "caption"}</button>
                {copied === "yes" && <span className="notice"> Copied ✓</span>}
                {copied === "no" && <span className="error"> Couldn’t copy — select the text below instead.</span>}
                {copied === "no" && <textarea readOnly rows={3} value={caption} onFocus={(e) => e.currentTarget.select()} />}
              </li>
              <li>Open WhatsApp → <strong>Status</strong> → add it{caption ? " and paste the caption" : ""}.</li>
            </ol>
          </div>
        )}

        {showConfirm && (
          <div className="confirm" data-testid="confirm">
            <h2>Did you post it?</h2>
            {note && <p className="muted small-text">{note}</p>}
            {error && <p className="error" role="alert">{error}</p>}
            <div className="row">
              <button className="btn primary grow" onClick={() => void onConfirm()} disabled={saving}>{saving ? "Saving…" : "Yes, I posted it"}</button>
              {support === "share" && (
                <button className="btn ghost grow" onClick={() => { setPhase("ready"); setNote(null); }} disabled={saving}>Not yet</button>
              )}
            </div>
          </div>
        )}

        {!showConfirm && error && <p className="error" role="alert">{error}</p>}
      </div>
    </main>
  );
}
