import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, safeFileName, validateNewStatus, type NewStatusInput } from "./validate";

const base: NewStatusInput = {
  mediaType: "image",
  file: { name: "a.jpg", type: "image/jpeg", size: 1000 },
  caption: "hi",
  totalDays: 5,
  reminderTime: "09:00",
  timezone: "Africa/Lagos",
};
const v = (o: Partial<NewStatusInput>) => validateNewStatus({ ...base, ...o });

describe("validateNewStatus", () => {
  it("accepts a valid image status", () => expect(v({})).toEqual({}));

  it("requires a file for image/video", () => {
    expect(v({ file: null }).file).toMatch(/image/);
    expect(v({ mediaType: "video", file: null }).file).toMatch(/video/);
  });
  it("rejects a mismatched file type", () => {
    expect(v({ mediaType: "video" }).file).toMatch(/not a video/);
    expect(v({ file: { name: "a.mp4", type: "video/mp4", size: 10 } }).file).toMatch(/not an image/);
  });
  it("rejects empty and oversize files", () => {
    expect(v({ file: { name: "a.jpg", type: "image/jpeg", size: 0 } }).file).toMatch(/empty/);
    expect(v({ file: { name: "a.jpg", type: "image/jpeg", size: MAX_FILE_BYTES + 1 } }).file).toMatch(/50 MB/);
    expect(v({ file: { name: "a.jpg", type: "image/jpeg", size: MAX_FILE_BYTES } }).file).toBeUndefined();
  });

  it("text statuses need text, not a file", () => {
    expect(v({ mediaType: "text", file: null, caption: "  " }).caption).toBeDefined();
    expect(v({ mediaType: "text", file: null, caption: "hello" })).toEqual({});
    expect(v({ mediaType: "text", file: null, caption: "x".repeat(701) }).caption).toMatch(/700/);
  });
  it("caps media captions", () => {
    expect(v({ caption: "x".repeat(1025) }).caption).toMatch(/1024/);
    expect(v({ caption: "" })).toEqual({});
  });

  it.each([0, 31, 2.5, NaN, -3])("rejects days = %s", (n) => expect(v({ totalDays: n }).totalDays).toBeDefined());
  it.each([1, 30])("accepts days = %s", (n) => expect(v({ totalDays: n }).totalDays).toBeUndefined());

  it("validates time and time zone", () => {
    expect(v({ reminderTime: "" }).reminderTime).toBeDefined();
    expect(v({ reminderTime: "25:00" }).reminderTime).toBeDefined();
    expect(v({ timezone: "Nope/Zone" }).timezone).toBeDefined();
  });
});

describe("safeFileName", () => {
  it("strips unsafe characters but keeps the extension", () => {
    expect(safeFileName("My Photo (1).JPG")).toBe("My_Photo_1_.JPG");
    expect(safeFileName("../../etc/passwd")).toBe("etc_passwd");
    expect(safeFileName("???")).toBe("file"); // nothing usable left -> fallback name
    expect(safeFileName("")).toBe("file");
  });
  it("limits length", () => expect(safeFileName("a".repeat(300) + ".png").length).toBeLessThanOrEqual(80));
});
