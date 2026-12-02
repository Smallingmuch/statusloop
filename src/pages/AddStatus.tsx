import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createStatus } from "../lib/statuses";
import { browserTimeZone, formatDue, listTimeZones, nextOccurrence } from "../lib/time";
import type { MediaType } from "../lib/types";
import { MAX_DAYS, MAX_TEXT_CHARS, MIN_DAYS, validateNewStatus, type FieldErrors } from "../lib/validate";

export default function AddStatus() {
  const navigate = useNavigate();

  const [mediaType, setMediaType] = useState<MediaType>("image");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [totalDays, setTotalDays] = useState(7);
  const [reminderTime, setReminderTime] = useState("09:00");
  const [timezone, setTimezone] = useState(browserTimeZone());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const zones = useMemo(() => listTimeZones(), []);

  useEffect(() => {
    if (!file) return setPreviewUrl(null);
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const firstDue = useMemo(() => {
    try {
      return nextOccurrence(timezone, reminderTime);
    } catch {
      return null;
    }
  }, [timezone, reminderTime]);

  function pickType(t: MediaType) {
    setMediaType(t);
    setFile(null);
    setErrors({});
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const input = {
      mediaType,
      file: file ? { name: file.name, type: file.type, size: file.size } : null,
      caption,
      totalDays,
      reminderTime,
      timezone,
    };
    const found = validateNewStatus(input);
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true);
    setSubmitError(null);
    try {
      await createStatus({ ...input, fileBlob: file });
      navigate("/", { replace: true });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Could not save the status.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="container">
      <p><Link to="/" className="link">← Back</Link></p>
      <h1>Add a status</h1>
      <p className="muted">
        We’ll remind you every 24 hours. You post it to WhatsApp yourself — StatusLoop never touches your account.
      </p>

      <form onSubmit={onSubmit} className="card stack" noValidate>
        <fieldset className="segmented" aria-label="Status type">
          {(["image", "video", "text"] as MediaType[]).map((t) => (
            <label key={t} className={mediaType === t ? "seg active" : "seg"}>
              <input type="radio" name="type" value={t} checked={mediaType === t} onChange={() => pickType(t)} />
              {t[0].toUpperCase() + t.slice(1)}
            </label>
          ))}
        </fieldset>

        {mediaType !== "text" && (
          <label className="field">
            <span>{mediaType === "image" ? "Image" : "Video"}</span>
            <input
              type="file"
              accept={mediaType === "image" ? "image/*" : "video/*"}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            {errors.file && <small className="error">{errors.file}</small>}
            {previewUrl && mediaType === "image" && <img className="preview" src={previewUrl} alt="Selected" />}
            {previewUrl && mediaType === "video" && <video className="preview" src={previewUrl} controls muted playsInline />}
          </label>
        )}

        <label className="field">
          <span>{mediaType === "text" ? "Status text" : "Caption (optional)"}</span>
          <textarea
            rows={mediaType === "text" ? 5 : 3}
            value={caption}
            maxLength={mediaType === "text" ? MAX_TEXT_CHARS : 1024}
            onChange={(e) => setCaption(e.target.value)}
          />
          {errors.caption && <small className="error">{errors.caption}</small>}
        </label>

        <label className="field">
          <span>Repost for how many days? ({MIN_DAYS}–{MAX_DAYS})</span>
          <input
            type="number"
            inputMode="numeric"
            min={MIN_DAYS}
            max={MAX_DAYS}
            value={Number.isNaN(totalDays) ? "" : totalDays}
            onChange={(e) => setTotalDays(e.target.value === "" ? NaN : Number(e.target.value))}
          />
          {errors.totalDays && <small className="error">{errors.totalDays}</small>}
        </label>

        <div className="row">
          <label className="field grow">
            <span>Reminder time</span>
            <input type="time" value={reminderTime} onChange={(e) => setReminderTime(e.target.value)} />
            {errors.reminderTime && <small className="error">{errors.reminderTime}</small>}
          </label>
          <label className="field grow">
            <span>Time zone</span>
            <input list="tz-list" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
            <datalist id="tz-list">
              {zones.map((z) => <option key={z} value={z} />)}
            </datalist>
            {errors.timezone && <small className="error">{errors.timezone}</small>}
          </label>
        </div>

        {firstDue && (
          <p className="muted" data-testid="first-due">
            First reminder: <strong>{formatDue(firstDue, timezone)}</strong> ({timezone})
          </p>
        )}

        {submitError && <p className="error" role="alert">{submitError}</p>}
        <button className="btn primary" type="submit" disabled={busy}>
          {busy ? "Saving…" : "Schedule reminders"}
        </button>
      </form>
    </main>
  );
}
