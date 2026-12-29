import { afterEach, describe, expect, it, vi } from "vitest";
import { Cargoimg } from "../src/client.js";
import {
  APIConnectionError,
  AuthenticationError,
  BadRequestError,
  CargoimgError,
  NotFoundError,
  PermissionError,
  QuotaExceededError,
  RateLimitError,
  ValidationError,
} from "../src/errors.js";
import { BASE, imageBody, mockFetch } from "./helpers.js";

const KEY = "cimg_live_test";

function client(fetch: ReturnType<typeof mockFetch>, extra: Partial<ConstructorParameters<typeof Cargoimg>[0]> = {}) {
  return new Cargoimg({ apiKey: KEY, baseUrl: BASE, fetch, ...extra });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("construction", () => {
  it("requires an api key", () => {
    expect(() => new Cargoimg({ baseUrl: BASE })).toThrow(/API key/);
  });
  it("defaults baseUrl to the production origin", async () => {
    vi.stubEnv("CARGOIMG_API_KEY", KEY);
    vi.stubEnv("CARGOIMG_BASE_URL", "");
    const fetch = mockFetch(() => ({ body: { makes: [] } }));
    const c = new Cargoimg({ fetch });
    expect(c.baseUrl).toBe("https://cargoimg.ethereal.ro");
    await c.makes();
    expect(fetch.mock.calls[0]![0]).toBe("https://cargoimg.ethereal.ro/v1/makes");
  });
  it("reads env vars and normalizes a trailing /v1", async () => {
    vi.stubEnv("CARGOIMG_API_KEY", KEY);
    vi.stubEnv("CARGOIMG_BASE_URL", `${BASE}/v1/`);
    const fetch = mockFetch(() => ({ body: { makes: [] } }));
    const c = new Cargoimg({ fetch });
    expect(c.baseUrl).toBe(BASE);
    await c.makes();
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/v1/makes`);
    expect(fetch.mock.calls[0]![1]!.headers!["x-api-key"]).toBe(KEY);
  });
  it("refuses to run with a key in a browser", () => {
    vi.stubGlobal("window", {});
    vi.stubGlobal("document", {});
    try {
      expect(() => new Cargoimg({ apiKey: KEY, baseUrl: BASE })).toThrow(/browser/);
      expect(() => new Cargoimg({ apiKey: KEY, baseUrl: BASE, dangerouslyAllowBrowser: true })).not.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("catalog", () => {
  it("walks makes → models → years and unwraps arrays", async () => {
    const fetch = mockFetch((url) => {
      switch (url.pathname) {
        case "/v1/makes":
          return { body: { makes: [{ id: "m1", slug: "daf", name: "DAF" }] } };
        case "/v1/makes/daf/models":
          return { body: { make: {}, models: [{ id: "x", makeId: "m1", slug: "xf", name: "XF" }] } };
        case "/v1/makes/daf/models/xf":
          return { body: { make: {}, model: {}, years: [2023, 2022] } };
        default:
          return { status: 404, body: { error: "not_found", message: "nope" } };
      }
    });
    const c = client(fetch);
    expect((await c.makes())[0]!.slug).toBe("daf");
    expect((await c.models("DAF"))[0]!.slug).toBe("xf");
    expect(await c.years("DAF", "XF")).toEqual([2023, 2022]);
  });

  it("normalizes both shapes of the year endpoint", async () => {
    const vehicle = { id: "v1", year: 2022, variant: null, variant_slug: null, category: "truck", category_id: "c1" };
    let single = true;
    const fetch = mockFetch(() =>
      single
        ? { body: { make: { slug: "daf" }, model: { slug: "xf" }, vehicle, views: ["front", "rear"] } }
        : {
            body: {
              make: { slug: "daf" },
              model: { slug: "xf" },
              year: 2022,
              variants: [vehicle, { ...vehicle, id: "v2", variant: "6x2", variant_slug: "6x2" }],
            },
          },
    );
    const c = client(fetch, { cache: false });
    expect(await c.vehicles({ make: "daf", model: "xf", year: 2022 })).toMatchObject({
      year: 2022,
      vehicles: [vehicle],
      views: ["front", "rear"],
    });
    single = false;
    const list = await c.vehicles({ make: "daf", model: "xf", year: 2022 });
    expect(list.vehicles).toHaveLength(2);
    expect(list.views).toBeUndefined();
    const unnamed = await c.vehicleViews({ make: "daf", model: "xf", year: 2022 });
    expect(unnamed.vehicle).toMatchObject({ id: "v1", variant_slug: null });
    expect(unnamed.views).toHaveLength(9);
  });

  it("requires variant_slug when every variant is named", async () => {
    const fetch = mockFetch(() => ({
      body: {
        make: { slug: "daf" },
        model: { slug: "xf" },
        year: 2022,
        variants: [
          { id: "v1", year: 2022, variant: "4x2", variant_slug: "4x2", category: "truck", category_id: "c1" },
          { id: "v2", year: 2022, variant: "6x2", variant_slug: "6x2", category: "truck", category_id: "c1" },
        ],
      },
    }));
    await expect(client(fetch, { cache: false }).vehicleViews({ make: "daf", model: "xf", year: 2022 })).rejects.toThrow(
      /variant_slug|"4x2"|"6x2"/,
    );
  });

  it("search sends the raw query and returns variantSlug", async () => {
    const fetch = mockFetch((url) => {
      expect(url.pathname).toBe("/v1/search");
      expect(url.searchParams.get("q")).toBe("daf xf 2022");
      return {
        body: {
          results: [
            {
              make: "DAF",
              makeSlug: "daf",
              model: "XF",
              modelSlug: "xf",
              year: 2022,
              variant: null,
              variantSlug: null,
              category: "truck",
              categoryId: "c1",
            },
          ],
        },
      };
    });
    const results = await client(fetch).search("daf xf 2022");
    expect(results[0]).toMatchObject({ makeSlug: "daf", variantSlug: null });
  });

  it("caches catalog calls (they are billed) and dedupes concurrent ones", async () => {
    const fetch = mockFetch(() => ({ body: { makes: [] } }));
    const c = client(fetch);
    await Promise.all([c.makes(), c.makes(), c.makes()]);
    await c.makes();
    expect(fetch).toHaveBeenCalledTimes(1);
    await c.makes({ fresh: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("never caches me() by default", async () => {
    const fetch = mockFetch(() => ({ body: { usage: { month: 1 } } }));
    const c = client(fetch);
    await c.me();
    await c.me();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("status() is unauthenticated", async () => {
    const fetch = mockFetch(() => ({ body: { name: "cargoimg", version: "1.0.0", docs: "/docs" } }));
    await client(fetch).status();
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/v1`);
    expect(fetch.mock.calls[0]![1]!.headers!["x-api-key"]).toBeUndefined();
  });
});

describe("images", () => {
  it("requests the canonical path/query and caches by token expiry", async () => {
    const fetch = mockFetch(() => ({ body: imageBody() }));
    const c = client(fetch);
    const params = { make: "DAF", model: "XF", year: 2022, view: "front", color: "#C41E3A", width: 1200 } as const;
    const url = await c.imageUrl(params);
    expect(url).toMatch(/^https:\/\/img\.test\/i\//);
    await c.image({ ...params, color: "c41e3a" }); // same canonical request → cache hit
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![0]).toBe(`${BASE}/v1/makes/daf/models/xf/2022/front?color=C41E3A&width=1200`);
  });

  it("encodes plate text with spaces", async () => {
    const fetch = mockFetch(() => ({ body: imageBody() }));
    await client(fetch).image({
      make: "daf",
      model: "xf",
      year: 2022,
      view: "front_left",
      color: "red",
      plate: "CV 17 ETH",
      format: "png",
    });
    expect(fetch.mock.calls[0]![0]).toBe(
      `${BASE}/v1/makes/daf/models/xf/2022/front_left?color=red&format=png&plate=CV%2017%20ETH`,
    );
  });

  it("does not cache URLs that are about to expire", async () => {
    const fetch = mockFetch(() => ({ body: imageBody({ exp: Math.floor(Date.now() / 1000) + 60 }) }));
    const c = client(fetch);
    const params = { make: "daf", model: "xf", year: 2022, view: "front" } as const;
    await c.image(params);
    await c.image(params);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("validates locally without spending a request", async () => {
    const fetch = mockFetch(() => ({ body: imageBody() }));
    await expect(client(fetch).image({ make: "daf", model: "xf", year: 2022, view: "front", color: "nope" })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("images() resolves every published view with bounded concurrency", async () => {
    let active = 0;
    let peak = 0;
    const fetch = mockFetch(async (url) => {
      if (url.pathname === "/v1/makes/daf/models/xf/2022") {
        return { body: { make: {}, model: {}, vehicle: { id: "v1", year: 2022 }, views: ["front_left", "front", "rear", "top_down"] } };
      }
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return { body: imageBody({ view: url.pathname.split("/").pop() }) };
    });
    const results = await client(fetch).images({ make: "daf", model: "xf", year: 2022 }, { color: "red" }, { concurrency: 2 });
    expect(results.map((r) => r.view)).toEqual(["front_left", "front", "rear", "top_down"]);
    expect(peak).toBeLessThanOrEqual(2);
  });

  it("requests the unnamed variant without a path segment", async () => {
    const fetch = mockFetch((url) => {
      expect(url.pathname).toBe("/v1/makes/daf/models/xf/2022/front");
      return { body: imageBody() };
    });
    await client(fetch).image({ make: "daf", model: "xf", year: 2022, view: "front" });
  });

  it("images() resolves the unnamed vehicle when siblings exist and skips unpublished views", async () => {
    const unnamed = { id: "v1", year: 2022, variant: null, variant_slug: null, category: "truck", category_id: "c1" };
    const fetch = mockFetch((url) => {
      if (url.pathname === "/v1/makes/daf/models/xf/2022") {
        return {
          body: {
            make: { slug: "daf" },
            model: { slug: "xf" },
            year: 2022,
            variants: [unnamed, { ...unnamed, id: "v2", variant: "6x2", variant_slug: "6x2" }],
          },
        };
      }
      const view = url.pathname.split("/").pop();
      if (view === "top_down") return { status: 404, body: { error: "not_found", message: "View not published: top_down" } };
      expect(url.pathname).toBe(`/v1/makes/daf/models/xf/2022/${view}`);
      return { body: imageBody({ view }) };
    });
    const results = await client(fetch, { cache: false }).images({ make: "daf", model: "xf", year: 2022 });
    expect(results.map((result) => result.view)).toEqual([
      "front_left",
      "front",
      "front_right",
      "side_right",
      "rear_right",
      "rear",
      "rear_left",
      "side_left",
    ]);
  });
});

describe("errors and retries", () => {
  const cases: [number, string, new (...args: never[]) => CargoimgError][] = [
    [400, "bad_request", BadRequestError],
    [401, "unauthorized", AuthenticationError],
    [403, "forbidden", PermissionError],
    [404, "not_found", NotFoundError],
    [429, "quota_exceeded", QuotaExceededError],
  ];
  it.each(cases)("maps %i %s to the right class without retrying", async (status, code, Cls) => {
    const fetch = mockFetch(() => ({ status, body: { error: code, message: `msg ${code}` } }));
    const err = await client(fetch, { cache: false })
      .makes()
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Cls);
    expect(err).toMatchObject({ status, code, message: `msg ${code}` });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("retries 5xx with backoff", async () => {
    let n = 0;
    const fetch = mockFetch(() => (++n < 3 ? { status: 500, body: { error: "internal", message: "x" } } : { body: { makes: [] } }));
    vi.useFakeTimers();
    const promise = client(fetch, { cache: false }).makes();
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it("retries rate_limited at the next minute window when it is close enough", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:58.000Z")); // 2s before the window resets
    let n = 0;
    const fetch = mockFetch(() => (++n === 1 ? { status: 429, body: { error: "rate_limited", message: "rpm" } } : { body: { makes: [] } }));
    const promise = client(fetch, { cache: false }).makes();
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("fails fast on rate_limited when the window is too far away", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:05.000Z")); // 55s to wait > maxRetryDelay
    const fetch = mockFetch(() => ({ status: 429, body: { error: "rate_limited", message: "rpm" } }));
    await expect(client(fetch, { cache: false }).makes()).rejects.toBeInstanceOf(RateLimitError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("honours Retry-After when present", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:05.000Z"));
    let n = 0;
    const fetch = mockFetch(() =>
      ++n === 1 ? { status: 429, headers: { "retry-after": "1" }, body: { error: "rate_limited", message: "rpm" } } : { body: { makes: [] } },
    );
    const promise = client(fetch, { cache: false }).makes();
    await vi.runAllTimersAsync();
    await expect(promise).resolves.toEqual([]);
  });

  it("wraps network failures and supports abort", async () => {
    const fetch = mockFetch(() => {
      throw new TypeError("fetch failed");
    });
    vi.useFakeTimers();
    const promise = client(fetch, { cache: false, maxRetries: 1 }).makes().catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    const err = await promise;
    expect(err).toBeInstanceOf(APIConnectionError);
    expect(err).toMatchObject({ code: "network" });
    expect(fetch).toHaveBeenCalledTimes(2);

    const controller = new AbortController();
    controller.abort();
    await expect(client(mockFetch(() => ({ body: {} }))).makes({ signal: controller.signal })).rejects.toMatchObject({
      code: "aborted",
    });
  });

  it("times out", async () => {
    const fetch = vi.fn(
      (_url: string, init?: { signal?: AbortSignal }) =>
        new Promise<never>((_, reject) =>
          init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))),
        ),
    );
    const err = await new Cargoimg({ apiKey: KEY, baseUrl: BASE, fetch, timeout: 20, maxRetries: 0, cache: false })
      .makes()
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "timeout" });
  });
});
