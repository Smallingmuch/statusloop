import { describe, expect, it, vi } from "vitest";
import {
  baseName, buildShareData, copyToClipboard, getShareSupport, mimeFromName, shareToWhatsApp, ShareError, toShareFile,
} from "./repost";

const file = new File(["x"], "pic.png", { type: "image/png" });
const domErr = (name: string) => Object.assign(new Error(name), { name });

describe("file helpers", () => {
  it("baseName takes the last path segment", () => {
    expect(baseName("u/s/My_Pic.png")).toBe("My_Pic.png");
    expect(baseName(null, "image")).toBe("image");
    expect(baseName("")).toBe("status");
  });
  it("mimeFromName maps known extensions case-insensitively", () => {
    expect(mimeFromName("a.JPG")).toBe("image/jpeg");
    expect(mimeFromName("clip.mov")).toBe("video/quicktime");
    expect(mimeFromName("noext")).toBeUndefined();
    expect(mimeFromName("a.xyz")).toBeUndefined();
  });
  it("toShareFile fixes an octet-stream blob using the file name", () => {
    const f = toShareFile(new Blob(["abc"], { type: "application/octet-stream" }), "u/s/clip.mp4", "video");
    expect(f.name).toBe("clip.mp4");
    expect(f.type).toBe("video/mp4");
    expect(f.size).toBe(3);
  });
  it("toShareFile keeps a real blob type and falls back to <kind>/* when unknown", () => {
    expect(toShareFile(new Blob(["a"], { type: "image/webp" }), "u/s/a.bin", "image").type).toBe("image/webp");
    expect(toShareFile(new Blob(["a"]), "u/s/a.bin", "image").type).toBe("image/*");
  });
});

describe("getShareSupport", () => {
  it("falls back when navigator.share is missing", () => {
    expect(getShareSupport(file, {})).toBe("fallback");
    expect(getShareSupport(null, {})).toBe("fallback");
  });
  it("text-only just needs share()", () => {
    expect(getShareSupport(null, { share: vi.fn() })).toBe("share");
  });
  it("files need canShare({files}) to say yes", () => {
    expect(getShareSupport(file, { share: vi.fn(), canShare: () => true })).toBe("share");
    expect(getShareSupport(file, { share: vi.fn(), canShare: () => false })).toBe("fallback");
    expect(getShareSupport(file, { share: vi.fn() })).toBe("fallback"); // share without canShare can't do files
  });
  it("asks canShare about the actual file", () => {
    const canShare = vi.fn(() => true);
    getShareSupport(file, { share: vi.fn(), canShare });
    expect(canShare).toHaveBeenCalledWith({ files: [file] });
  });
});

describe("buildShareData", () => {
  it("includes files and trimmed text; omits empties", () => {
    expect(buildShareData(file, "  hi  ")).toEqual({ files: [file], text: "hi" });
    expect(buildShareData(file, "   ")).toEqual({ files: [file] });
    expect(buildShareData(null, "text only")).toEqual({ text: "text only" });
  });
});

describe("shareToWhatsApp", () => {
  const nav = (share: (d: ShareData) => Promise<void>) => ({ share, canShare: () => true });

  it("calls navigator.share({ files, text }) and reports shared", async () => {
    const share = vi.fn(async () => {});
    expect(await shareToWhatsApp({ file, text: "Big sale" }, nav(share))).toBe("shared");
    expect(share).toHaveBeenCalledWith({ files: [file], text: "Big sale" });
  });
  it("shares text-only statuses without files", async () => {
    const share = vi.fn(async () => {});
    await shareToWhatsApp({ file: null, text: "Open today" }, { share });
    expect(share).toHaveBeenCalledWith({ text: "Open today" });
  });
  it("treats a dismissed share sheet (AbortError) as cancelled, not an error", async () => {
    expect(await shareToWhatsApp({ file, text: "" }, nav(async () => { throw domErr("AbortError"); }))).toBe("cancelled");
  });
  it("maps NotAllowedError to a needs-gesture error", async () => {
    await expect(shareToWhatsApp({ file, text: "" }, nav(async () => { throw domErr("NotAllowedError"); }))).rejects.toMatchObject({ name: "ShareError", reason: "needs-gesture" });
  });
  it("maps TypeError/DataError to unsupported", async () => {
    for (const n of ["TypeError", "DataError"]) {
      await expect(shareToWhatsApp({ file, text: "" }, nav(async () => { throw domErr(n); }))).rejects.toMatchObject({ reason: "unsupported" });
    }
  });
  it("throws unsupported up front when sharing isn't available (and never calls share)", async () => {
    const share = vi.fn();
    await expect(shareToWhatsApp({ file, text: "" }, { share, canShare: () => false })).rejects.toBeInstanceOf(ShareError);
    expect(share).not.toHaveBeenCalled();
  });
  it("rethrows unexpected errors", async () => {
    await expect(shareToWhatsApp({ file, text: "" }, nav(async () => { throw domErr("SomethingElse"); }))).rejects.toMatchObject({ name: "SomethingElse" });
  });
});

describe("copyToClipboard", () => {
  it("uses the async Clipboard API when available", async () => {
    const writeText = vi.fn(async () => {});
    expect(await copyToClipboard("hello", { clipboard: { writeText } as unknown as Clipboard })).toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello");
  });

  const fakeDoc = (execResult: boolean | "throw") => {
    const ta: Record<string, unknown> = { style: {}, setAttribute: vi.fn(), select: vi.fn() };
    const doc = {
      createElement: vi.fn(() => ta),
      body: { appendChild: vi.fn(), removeChild: vi.fn() },
      execCommand: vi.fn(() => { if (execResult === "throw") throw new Error("nope"); return execResult; }),
    } as unknown as Document;
    return { doc, ta };
  };

  it("falls back to execCommand when the Clipboard API is missing", async () => {
    const { doc, ta } = fakeDoc(true);
    expect(await copyToClipboard("caption", {}, doc)).toBe(true);
    expect(ta.value).toBe("caption");
    expect(doc.execCommand).toHaveBeenCalledWith("copy");
    expect(doc.body.removeChild).toHaveBeenCalled();
  });
  it("falls back to execCommand when the Clipboard API rejects (e.g. permission denied)", async () => {
    const { doc } = fakeDoc(true);
    const writeText = vi.fn(async () => { throw domErr("NotAllowedError"); });
    expect(await copyToClipboard("x", { clipboard: { writeText } as unknown as Clipboard }, doc)).toBe(true);
  });
  it("returns false when every path fails", async () => {
    expect(await copyToClipboard("x", {}, fakeDoc(false).doc)).toBe(false);
    expect(await copyToClipboard("x", {}, fakeDoc("throw").doc)).toBe(false);
  });
});
