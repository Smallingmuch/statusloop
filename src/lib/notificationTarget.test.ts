import { describe, expect, it } from "vitest";
import { resolveTargetUrl } from "./notificationTarget";

describe("resolveTargetUrl", () => {
  const origin = "https://app.example.com";
  it("keeps same-origin paths, queries and hashes", () => {
    expect(resolveTargetUrl("/repost/1?x=1#h", origin)).toBe("/repost/1?x=1#h");
    expect(resolveTargetUrl("https://app.example.com/repost/1", origin)).toBe("/repost/1");
  });
  it("rejects other origins, protocols and junk", () => {
    expect(resolveTargetUrl("https://evil.example/phish", origin)).toBe("/");
    expect(resolveTargetUrl("//evil.example/x", origin)).toBe("/");
    expect(resolveTargetUrl("javascript:alert(1)", origin)).toBe("/");
    expect(resolveTargetUrl(undefined, origin)).toBe("/");
    expect(resolveTargetUrl(123, origin)).toBe("/");
  });
});
