// Helpers for the "Repost now" screen. Navigator/document are injectable so this is unit-testable.
//
// StatusLoop never posts to WhatsApp. It hands the media to the OS share sheet (Web Share API);
// the person picks WhatsApp -> "My status" themselves, then tells us whether they posted.

export type ShareOutcome = "shared" | "cancelled";
export type ShareSupport = "share" | "fallback";

export class ShareError extends Error {
  constructor(public readonly reason: "needs-gesture" | "unsupported", message: string) {
    super(message);
    this.name = "ShareError";
  }
}

type NavLike = Pick<Navigator, "share" | "canShare" | "clipboard"> | Partial<Navigator>;

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  heic: "image/heic", heif: "image/heif",
  mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", "3gp": "video/3gpp",
};

export function mimeFromName(name: string): string | undefined {
  const ext = name.split(".").pop()?.toLowerCase();
  return ext ? MIME_BY_EXT[ext] : undefined;
}

/** "<user>/<status>/My_Pic.png" -> "My_Pic.png". */
export function baseName(path: string | null | undefined, fallback = "status"): string {
  const last = (path ?? "").split("/").filter(Boolean).pop();
  return last || fallback;
}

/** Wraps downloaded bytes in a File with a trustworthy MIME type (storage sometimes returns octet-stream). */
export function toShareFile(blob: Blob, path: string, mediaType: "image" | "video"): File {
  const name = baseName(path, mediaType);
  const type = blob.type && blob.type !== "application/octet-stream" ? blob.type : (mimeFromName(name) ?? `${mediaType}/*`);
  return new File([blob], name, { type });
}

/** Can the OS share sheet take this? Files need canShare({files}); text-only just needs share(). */
export function getShareSupport(file: File | null, nav: NavLike = navigator): ShareSupport {
  if (typeof nav.share !== "function") return "fallback";
  if (!file) return "share";
  return typeof nav.canShare === "function" && nav.canShare({ files: [file] }) ? "share" : "fallback";
}

export function buildShareData(file: File | null, text: string): ShareData {
  const data: ShareData = {};
  if (file) data.files = [file];
  if (text.trim()) data.text = text.trim();
  return data;
}

/**
 * Opens the share sheet. MUST be called directly from a tap handler with the file already in memory
 * (browsers drop the "user activation" if you await a network request first).
 */
export async function shareToWhatsApp(
  { file, text }: { file: File | null; text: string },
  nav: NavLike = navigator,
): Promise<ShareOutcome> {
  if (getShareSupport(file, nav) === "fallback") throw new ShareError("unsupported", "Sharing isn't supported on this browser.");
  try {
    await nav.share!(buildShareData(file, text));
    return "shared";
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    if (name === "AbortError") return "cancelled"; // person closed the share sheet
    if (name === "NotAllowedError") throw new ShareError("needs-gesture", "The browser needs a fresh tap to open the share sheet.");
    if (name === "TypeError" || name === "DataError") throw new ShareError("unsupported", "This browser can't share that file.");
    throw err;
  }
}

/** Clipboard API first, then the legacy execCommand path (works in more webviews / non-secure contexts). */
export async function copyToClipboard(text: string, nav: NavLike = navigator, docOverride?: Document): Promise<boolean> {
  try {
    if (nav.clipboard?.writeText) {
      await nav.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to legacy path */
  }
  try {
    const doc = docOverride ?? document; // only touched on the legacy path
    const ta = doc.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    doc.body.appendChild(ta);
    ta.select();
    const ok = doc.execCommand("copy");
    doc.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** Saves the file to the device via a temporary link. */
export function downloadFile(file: File, docOverride?: Document): void {
  const doc = docOverride ?? document;
  const url = URL.createObjectURL(file);
  const a = doc.createElement("a");
  a.href = url;
  a.download = file.name;
  a.rel = "noopener";
  doc.body.appendChild(a);
  a.click();
  doc.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
