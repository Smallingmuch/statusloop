import { Link } from "react-router-dom";
import { dayLabel, progressPct, relativeTime } from "../lib/dashboard";
import { formatDue } from "../lib/time";
import type { Status } from "../lib/types";

interface Props {
  status: Status;
  mediaUrl?: string;
  now: number;
  variant: "due" | "active" | "paused" | "completed";
  busy?: boolean;
  onPause?: (s: Status) => void;
  onResume?: (s: Status) => void;
  onDelete?: (s: Status) => void;
}

function Thumb({ status, url }: { status: Status; url?: string }) {
  if (status.media_type === "text") {
    return <div className="thumb thumb-text" aria-hidden="true">Aa</div>;
  }
  if (!url) return <div className="thumb thumb-empty" aria-hidden="true" />;
  return status.media_type === "image" ? (
    <img className="thumb" src={url} alt="" loading="lazy" />
  ) : (
    <video className="thumb" src={`${url}#t=0.1`} preload="metadata" muted playsInline />
  );
}

export default function StatusCard({ status, mediaUrl, now, variant, busy, onPause, onResume, onDelete }: Props) {
  const title = status.caption?.trim() || (status.media_type === "text" ? "Text status" : `${status.media_type} status`);
  const pct = progressPct(status);

  return (
    <article className={`card status status-${variant}`} data-testid={`status-${variant}`}>
      <Thumb status={status} url={mediaUrl} />
      <div className="status-body">
        <h3 className="status-title">{title}</h3>
        <p className="status-day">{dayLabel(status)}</p>
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <div className="progress-fill" style={{ width: `${pct}%` }} />
        </div>

        {variant === "completed" ? (
          <p className="muted small-text">Finished {formatDue(status.updated_at)}</p>
        ) : variant === "paused" ? (
          <p className="muted small-text">Paused — no reminders until you resume</p>
        ) : status.next_due_at ? (
          <p className="status-next">
            <span className="muted">{variant === "due" ? "Reminder was due " : "Next reminder "}</span>
            <strong>{formatDue(status.next_due_at, status.timezone)}</strong>{" "}
            <span className={variant === "due" ? "badge due" : "badge"}>{relativeTime(status.next_due_at, now)}</span>
          </p>
        ) : null}

        <p className="muted small-text">{status.timezone}</p>

        {variant === "due" && (
          <Link to={`/repost/${status.id}`} className="btn primary">Repost now</Link>
        )}

        <div className="card-actions">
          {(variant === "due" || variant === "active") && onPause && (
            <button className="link" onClick={() => onPause(status)} disabled={busy}>Pause</button>
          )}
          {variant === "paused" && onResume && (
            <button className="link" onClick={() => onResume(status)} disabled={busy}>Resume</button>
          )}
          {onDelete && <button className="link danger-link" onClick={() => onDelete(status)} disabled={busy}>Delete</button>}
        </div>
      </div>
    </article>
  );
}
