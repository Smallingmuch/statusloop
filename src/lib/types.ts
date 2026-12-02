export type MediaType = "image" | "video" | "text";
export type StatusState = "active" | "paused" | "completed";

/** A status the person wants to keep reposting. Everything lives on this device. */
export interface Status {
  id: string;
  media_type: MediaType;
  /** Key of the media bytes in the on-device media store (IndexedDB). null for text statuses. */
  media_path: string | null;
  media_mime: string | null;
  caption: string | null;
  total_days: number;
  days_completed: number;
  /** Local wall-clock reminder time, "HH:MM". */
  reminder_time: string;
  /** IANA time zone the reminder time is expressed in. */
  timezone: string;
  /** ISO instant of the next reminder; null once completed. */
  next_due_at: string | null;
  state: StatusState;
  created_at: string;
  updated_at: string;
}

export interface RepostLogEntry {
  id: string;
  status_id: string;
  posted_at: string;
}

export interface ConfirmResult {
  /** false = nothing changed (already confirmed this cycle, not due yet, or already completed). */
  logged: boolean;
  status: Status;
}
