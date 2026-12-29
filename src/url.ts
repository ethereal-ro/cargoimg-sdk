/**
 * Helpers for signed image URLs (`{origin}/i/{payload}.{signature}`).
 * The payload is plain base64url JSON, so expiry can be read without the secret.
 * These helpers never verify the signature: that is the image origin's job.
 */

export interface ImageTokenPayload {
  vehicleId: string;
  view: string;
  color: string;
  shadow: boolean;
  plate: string | null;
  format: string;
  width: number;
  /** Source revision of the view. Present on current tokens; the URL changes when the photo does. */
  rev?: number;
  /** Watermark decision made at signing time (`1` = marked). */
  mk?: 0 | 1;
  /** Expiry, unix seconds. Valid for 7 to 14 days (next Monday 00:00 UTC after at least 7 days). */
  exp: number;
}

function base64UrlDecode(input: string): string {
  const base64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  if (typeof atob === "function") {
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }
  // Very old runtimes without atob.
  return (globalThis as { Buffer?: { from(s: string, e: string): { toString(e: string): string } } })
    .Buffer!.from(padded, "base64")
    .toString("utf8");
}

/** Decode the (unverified) payload of a signed image URL. Returns `null` if it isn't one. */
export function decodeImageUrl(url: string): ImageTokenPayload | null {
  try {
    const path = new URL(url, "http://x").pathname;
    const token = path.split("/i/")[1];
    const body = token?.split(".")[0];
    if (!body) return null;
    const payload = JSON.parse(base64UrlDecode(body)) as ImageTokenPayload;
    return typeof payload?.exp === "number" ? payload : null;
  } catch {
    return null;
  }
}

/** Expiry of a signed image URL as a `Date`, or `null` if unknown. */
export function imageUrlExpiresAt(url: string): Date | null {
  const payload = decodeImageUrl(url);
  return payload ? new Date(payload.exp * 1000) : null;
}

/** `true` if the URL expires within `marginSeconds` (default 0). Unknown URLs count as not expired. */
export function isImageUrlExpired(url: string, marginSeconds = 0, now = Date.now()): boolean {
  const payload = decodeImageUrl(url);
  if (!payload) return false;
  return payload.exp * 1000 - marginSeconds * 1000 <= now;
}
