import { vi } from "vitest";
import type { FetchLike } from "../src/client.js";

export interface MockResponse {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export type Route = (url: URL, init: Parameters<FetchLike>[1]) => MockResponse | Promise<MockResponse>;

/** A fetch mock that routes by URL and records calls. */
export function mockFetch(route: Route) {
  const fn = vi.fn(async (input: string, init?: Parameters<FetchLike>[1]) => {
    const url = new URL(input, "http://localhost");
    if (init?.signal?.aborted) throw Object.assign(new Error("aborted"), { name: "AbortError" });
    const res = await route(url, init);
    const status = res.status ?? 200;
    const headers = new Map(Object.entries({ "content-type": "application/json", ...res.headers }));
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null },
      text: async () => (res.body === undefined ? "" : JSON.stringify(res.body)),
    };
  });
  return fn;
}

export function signedUrl(payload: Partial<Record<string, unknown>> & { exp: number }) {
  const body = Buffer.from(
    JSON.stringify({ vehicleId: "v1", view: "front", color: "#F5F5F5", shadow: true, plate: null, format: "webp", width: 1600, ...payload }),
  ).toString("base64url");
  return `https://img.test/i/${body}.signature`;
}

export function imageBody(overrides: { exp?: number; view?: string; warnings?: string[] } = {}) {
  const exp = overrides.exp ?? Math.floor(Date.now() / 1000) + 7 * 24 * 3600;
  return {
    vehicle: {
      id: "v1",
      make: "DAF",
      model: "XF",
      year: 2022,
      variant: null,
      variant_slug: null,
      category: "truck",
      category_id: "c1",
    },
    view: overrides.view ?? "front",
    options: { color: "#C41E3A", color_name: "red", shadow: true, plate: null, format: "webp", width: 1600 },
    image_url: signedUrl({ exp, view: overrides.view ?? "front" }),
    warnings: overrides.warnings ?? [],
  };
}

export const BASE = "https://api.test";
