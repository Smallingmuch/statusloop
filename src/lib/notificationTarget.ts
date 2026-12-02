// Pure helper shared by the service worker and the app (no DOM / SW globals).

/** Only ever navigate within our own origin; anything else falls back to "/". */
export function resolveTargetUrl(url: unknown, origin: string): string {
  if (typeof url !== "string" || !url) return "/";
  try {
    const u = new URL(url, origin);
    return u.origin === origin ? u.pathname + u.search + u.hash : "/";
  } catch {
    return "/";
  }
}
