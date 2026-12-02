import { isValidTimeZone, parseTimeOfDay } from "./time";
import type { MediaType } from "./types";

export const MAX_FILE_BYTES = 50 * 1024 * 1024; // matches the bucket limit
export const MIN_DAYS = 1;
export const MAX_DAYS = 30;
export const MAX_TEXT_CHARS = 700; // WhatsApp text status limit
export const MAX_CAPTION_CHARS = 1024;

export interface NewStatusInput {
  mediaType: MediaType;
  file: { name: string; type: string; size: number } | null;
  caption: string;
  totalDays: number;
  reminderTime: string; // "HH:MM"
  timezone: string;
}

export type FieldErrors = Partial<Record<"file" | "caption" | "totalDays" | "reminderTime" | "timezone", string>>;

export function validateNewStatus(input: NewStatusInput): FieldErrors {
  const errors: FieldErrors = {};
  const caption = input.caption.trim();

  if (input.mediaType === "text") {
    if (!caption) errors.caption = "Write the text for your status.";
    else if (caption.length > MAX_TEXT_CHARS) errors.caption = `Text status is limited to ${MAX_TEXT_CHARS} characters.`;
  } else {
    if (!input.file) {
      errors.file = `Choose ${input.mediaType === "image" ? "an image" : "a video"}.`;
    } else if (!input.file.type.startsWith(`${input.mediaType}/`)) {
      errors.file = `That file is not ${input.mediaType === "image" ? "an image" : "a video"}.`;
    } else if (input.file.size > MAX_FILE_BYTES) {
      errors.file = "File is larger than 50 MB.";
    } else if (input.file.size === 0) {
      errors.file = "File is empty.";
    }
    if (caption.length > MAX_CAPTION_CHARS) errors.caption = `Caption is limited to ${MAX_CAPTION_CHARS} characters.`;
  }

  if (!Number.isInteger(input.totalDays) || input.totalDays < MIN_DAYS || input.totalDays > MAX_DAYS) {
    errors.totalDays = `Choose between ${MIN_DAYS} and ${MAX_DAYS} days.`;
  }
  if (!parseTimeOfDay(input.reminderTime)) errors.reminderTime = "Pick a reminder time.";
  if (!isValidTimeZone(input.timezone)) errors.timezone = "Unknown time zone.";
  return errors;
}

/** Storage-safe file name: keeps the extension, strips everything unusual. */
export function safeFileName(name: string): string {
  const cleaned = name.normalize("NFKD").replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^[._]+/, "");
  return (cleaned || "file").slice(-80);
}
