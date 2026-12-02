// Android share sheet via Capacitor. The file is written to the app cache, then handed to the OS share sheet.
// The person chooses WhatsApp -> My status themselves. Nothing is posted automatically.
import type { ShareOutcome } from "./repost";

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(r.error);
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.readAsDataURL(blob);
  });
}

const isCancel = (e: unknown) => /cancel/i.test(String((e as { message?: string })?.message ?? e));

export async function shareNative({ file, text }: { file: File | null; text: string }): Promise<ShareOutcome> {
  const { Share } = await import("@capacitor/share");
  const files: string[] = [];
  let written: string | null = null;
  try {
    if (file) {
      const { Filesystem, Directory } = await import("@capacitor/filesystem");
      written = `share-${Date.now()}-${file.name.replace(/[^\w.-]/g, "_")}`;
      await Filesystem.writeFile({ path: written, data: await toBase64(file), directory: Directory.Cache });
      files.push((await Filesystem.getUri({ path: written, directory: Directory.Cache })).uri);
    }
    await Share.share({ text: text.trim() || undefined, files: files.length ? files : undefined, dialogTitle: "Repost to WhatsApp" });
    return "shared";
  } catch (e) {
    if (isCancel(e)) return "cancelled";
    throw e;
  }
}
