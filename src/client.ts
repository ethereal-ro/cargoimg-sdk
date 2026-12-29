import { DEFAULT_CACHE, MemoryCache, type CacheOptions, type CacheStore } from "./cache.js";
import { DEFAULT_BASE_URL, VIEW_IDS, type ViewId } from "./constants.js";
import {
  APIConnectionError,
  CargoimgError,
  NotFoundError,
  RateLimitError,
  ValidationError,
  errorFromResponse,
} from "./errors.js";
import { buildQuery, imageRequest, slugify, vehiclePath, type Query } from "./params.js";
import { decodeImageUrl } from "./url.js";
import { VERSION } from "./version.js";
import type {
  ColorInfo,
  ImageOptions,
  ImageParams,
  ImageResult,
  Make,
  MakesResponse,
  Me,
  Model,
  ModelsResponse,
  RequestOptions,
  SearchResponse,
  SearchResult,
  Status,
  Vehicle,
  VehicleList,
  VehicleRef,
  VehicleViewsResponse,
  ViewInfo,
  YearResponse,
  YearsResponse,
} from "./types.js";

/** Minimal `fetch` the SDK relies on (WHATWG subset). */
export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export interface CargoimgOptions {
  /**
   * API key (`cimg_live_…`). Defaults to `process.env.CARGOIMG_API_KEY`.
   * Keep it on the server; see `cargoimg/next` for browser usage.
   */
  apiKey?: string;
  /**
   * API origin. Defaults to `process.env.CARGOIMG_BASE_URL`, then
   * `https://cargoimg.ethereal.ro`. A trailing `/v1` is accepted.
   */
  baseUrl?: string;
  /** Per attempt timeout in ms. Default 30000. `0` disables it. */
  timeout?: number;
  /** Retries for network errors, 5xx and per-minute rate limits. Default 2. */
  maxRetries?: number;
  /**
   * Longest single wait (ms) the client accepts before retrying a rate limited call.
   * The API uses fixed one-minute windows, so the wait is "until the next minute".
   * If that is longer than this, the `RateLimitError` is thrown immediately. Default 10000.
   */
  maxRetryDelay?: number;
  /** Custom fetch (defaults to global `fetch`). */
  fetch?: FetchLike;
  /** Extra headers on every request. */
  headers?: Record<string, string>;
  /** Response caching. Pass `false` to disable. Enabled with defaults otherwise. */
  cache?: CacheOptions | false;
  /**
   * The client throws when created in a browser with an API key, because the key
   * would be exposed to every visitor. Set this only if you know what you're doing.
   */
  dangerouslyAllowBrowser?: boolean;
  /** @internal Used by the browser client: talk to a proxy without an API key. */
  proxy?: boolean;
}

export interface ImagesOptions extends RequestOptions {
  /** Only resolve these views (default: every published view). */
  views?: ViewId[];
  /** Parallel requests. Default 3. */
  concurrency?: number;
}

type TtlFor<T> = number | ((value: T) => number);

interface GetOptions<T> extends RequestOptions {
  /** Cache TTL in ms (or computed from the value). 0 or omitted = no cache. */
  ttl?: TtlFor<T>;
  /** Send the API key. Default true. */
  auth?: boolean;
}

function env(name: string): string | undefined {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.[name];
}

function isBrowser(): boolean {
  return (
    typeof (globalThis as { window?: unknown }).window !== "undefined" &&
    typeof (globalThis as { document?: unknown }).document !== "undefined"
  );
}

/** Short non-reversible fingerprint so cache keys never contain the raw API key. */
function fingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Typed client for the cargoimg API.
 *
 * ```ts
 * import { Cargoimg } from "cargoimg";
 *
 * const cargoimg = new Cargoimg({ apiKey: process.env.CARGOIMG_API_KEY });
 * const url = await cargoimg.imageUrl({ make: "daf", model: "xf", year: 2022, view: "front_left", color: "red" });
 * ```
 */
export class Cargoimg {
  readonly baseUrl: string;
  readonly timeout: number;
  readonly maxRetries: number;
  readonly maxRetryDelay: number;

  #apiKey: string | undefined;
  #fetch: FetchLike;
  #headers: Record<string, string>;
  #prefix: string;
  #cache: CacheStore | null;
  #cacheOptions: Required<Omit<CacheOptions, "store">>;
  #ns: string;
  #inflight = new Map<string, Promise<unknown>>();

  constructor(options: CargoimgOptions = {}) {
    const proxy = options.proxy === true;
    const apiKey = proxy ? undefined : (options.apiKey ?? env("CARGOIMG_API_KEY"));
    const baseUrl = options.baseUrl || env("CARGOIMG_BASE_URL") || (proxy ? undefined : DEFAULT_BASE_URL);

    if (!proxy && !apiKey) {
      throw new CargoimgError(
        "A cargoimg API key is required. Pass `new Cargoimg({ apiKey })` or set CARGOIMG_API_KEY.",
      );
    }
    if (!baseUrl) {
      throw new CargoimgError("A cargoimg proxy endpoint is required. Pass `baseUrl`, e.g. `/api/cargoimg`.");
    }
    if (!proxy && isBrowser() && !options.dangerouslyAllowBrowser) {
      throw new CargoimgError(
        "Refusing to create a cargoimg client with an API key in the browser: the key would be public. " +
          "Use `cargoimg/next` (createRouteHandler) + `cargoimg/react`, or pass `dangerouslyAllowBrowser: true`.",
      );
    }

    const fetchImpl = options.fetch ?? (globalThis.fetch?.bind(globalThis) as FetchLike | undefined);
    if (!fetchImpl) {
      throw new CargoimgError("No global `fetch` found. Use Node 18+ or pass `fetch` in the options.");
    }

    this.#apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
    this.#prefix = proxy ? "" : "/v1";
    this.#fetch = fetchImpl;
    this.#headers = options.headers ?? {};
    this.timeout = options.timeout ?? 30_000;
    this.maxRetries = Math.max(0, options.maxRetries ?? 2);
    this.maxRetryDelay = options.maxRetryDelay ?? 10_000;

    const cacheOpts = options.cache === false ? undefined : (options.cache ?? {});
    this.#cacheOptions = {
      catalogTtl: cacheOpts?.catalogTtl ?? DEFAULT_CACHE.catalogTtl,
      meTtl: cacheOpts?.meTtl ?? DEFAULT_CACHE.meTtl,
      imageTtl: cacheOpts?.imageTtl ?? DEFAULT_CACHE.imageTtl,
      imageExpiryMargin: cacheOpts?.imageExpiryMargin ?? DEFAULT_CACHE.imageExpiryMargin,
      maxEntries: cacheOpts?.maxEntries ?? DEFAULT_CACHE.maxEntries,
    };
    this.#cache =
      options.cache === false ? null : (cacheOpts?.store ?? new MemoryCache(this.#cacheOptions.maxEntries));
    this.#ns = `cargoimg:${fingerprint(this.baseUrl + "|" + (apiKey ?? "proxy"))}:`;
  }

  // ---------------------------------------------------------------------------
  // Account & reference
  // ---------------------------------------------------------------------------

  /** API health/version. Not authenticated, not billed. */
  status(options?: RequestOptions): Promise<Status> {
    return this.get<Status>("/", undefined, { ...options, auth: false });
  }

  /** Contract limits, allowed categories/formats and current usage. Counts as a request. */
  me(options?: RequestOptions): Promise<Me> {
    return this.get<Me>("/me", undefined, { ...options, ttl: this.#cacheOptions.meTtl });
  }

  /** Named paint colors. Also available offline as `NAMED_COLORS`. */
  async colors(options?: RequestOptions): Promise<ColorInfo[]> {
    const res = await this.get<{ colors: ColorInfo[] }>("/colors", undefined, this.#catalog(options));
    return res.colors;
  }

  /** The 9 camera views. Also available offline as `VIEWS`. */
  async views(options?: RequestOptions): Promise<ViewInfo[]> {
    const res = await this.get<{ views: ViewInfo[] }>("/views", undefined, this.#catalog(options));
    return res.views;
  }

  // ---------------------------------------------------------------------------
  // Catalog
  // ---------------------------------------------------------------------------

  /** Makes with at least one published vehicle, sorted by name. */
  async makes(options?: RequestOptions): Promise<Make[]> {
    return (await this.get<MakesResponse>("/makes", undefined, this.#catalog(options))).makes;
  }

  /** Models of a make (slug or display name). */
  async models(make: string, options?: RequestOptions): Promise<Model[]> {
    const path = `/makes/${encodeURIComponent(slugify(make))}/models`;
    return (await this.get<ModelsResponse>(path, undefined, this.#catalog(options))).models;
  }

  /** Model years, newest first. */
  async years(make: string, model: string, options?: RequestOptions): Promise<number[]> {
    const path = `/makes/${encodeURIComponent(slugify(make))}/models/${encodeURIComponent(slugify(model))}`;
    return (await this.get<YearsResponse>(path, undefined, this.#catalog(options))).years;
  }

  /**
   * Vehicles for make/model/year allowed by your contract. The API answers with
   * either a single vehicle or a variant list; this always returns a list.
   */
  async vehicles(ref: Omit<VehicleRef, "variant">, options?: RequestOptions): Promise<VehicleList> {
    const path = vehiclePath({ ...ref, variant: null });
    const res = await this.get<YearResponse>(path, undefined, this.#catalog(options));
    if ("vehicle" in res) {
      return { make: res.make, model: res.model, year: res.vehicle.year, vehicles: [res.vehicle], views: res.views };
    }
    return { make: res.make, model: res.model, year: res.year, vehicles: res.variants };
  }

  /**
   * Published views of one vehicle. Pass `variant` when the year has several named variants.
   * Omit `variant` for the unnamed vehicle (`variant_slug: null`), even if siblings exist.
   * The API does not list views for that unnamed sibling, so this then returns every studio view.
   */
  async vehicleViews(ref: VehicleRef, options?: RequestOptions): Promise<VehicleViewsResponse> {
    const resolved = await this.#resolveVehicleViews(ref, options);
    return { make: resolved.make, model: resolved.model, vehicle: resolved.vehicle, views: resolved.views };
  }

  /**
   * Search the catalog (max 25 results). Every word must match the make, model,
   * year or variant; spaces, dashes and accents are ignored (`fh460` finds FH 460).
   */
  async search(query: string, options?: RequestOptions): Promise<SearchResult[]> {
    const res = await this.get<SearchResponse>("/search", { q: query.trim() }, this.#catalog(options));
    return res.results;
  }

  // ---------------------------------------------------------------------------
  // Images
  // ---------------------------------------------------------------------------

  /**
   * Resolve a signed image URL for a vehicle view. Input is validated locally first,
   * so typos never cost a request. Omit `variant` for the unnamed vehicle
   * (`variant_slug: null`). Results are cached until shortly before the URL expires.
   */
  async image(params: ImageParams, options?: RequestOptions): Promise<ImageResult> {
    const { path, query } = imageRequest(params);
    return this.get<ImageResult>(path, query, { ...options, ttl: (res) => this.#imageTtl(res) });
  }

  /** Like {@link image} but returns only `image_url`. */
  async imageUrl(params: ImageParams, options?: RequestOptions): Promise<string> {
    return (await this.image(params, options)).image_url;
  }

  /**
   * Resolve every published view of a vehicle (or the subset in `options.views`).
   * Costs one request for the view list plus one per view (cache hits are free).
   */
  async images(
    ref: VehicleRef,
    imageOptions: ImageOptions = {},
    options: ImagesOptions = {},
  ): Promise<ImageResult[]> {
    const { views: wanted, concurrency = 3, ...requestOptions } = options;
    let views: ViewId[];
    let skipUnpublished = false;
    if (wanted) {
      views = VIEW_IDS.filter((id) => wanted.includes(id));
    } else {
      const resolved = await this.#resolveVehicleViews(ref, requestOptions);
      views = resolved.views;
      skipUnpublished = resolved.skipUnpublished;
    }
    const results: Array<ImageResult | undefined> = new Array(views.length);
    let next = 0;
    const worker = async () => {
      while (next < views.length) {
        const index = next++;
        try {
          results[index] = await this.image({ ...ref, ...imageOptions, view: views[index]! }, requestOptions);
        } catch (error) {
          if (skipUnpublished && error instanceof NotFoundError) continue;
          throw error;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), views.length || 1) }, worker));
    return results.filter((result): result is ImageResult => result !== undefined);
  }

  // ---------------------------------------------------------------------------
  // Low level
  // ---------------------------------------------------------------------------

  /**
   * GET any API path (relative to `/v1`) with retries, typed errors, optional caching
   * and in-flight de-duplication.
   */
  async get<T = unknown>(path: string, query?: Query, options: GetOptions<T> = {}): Promise<T> {
    const url = this.baseUrl + this.#prefix + (path === "/" ? "" : path) + buildQuery(query);
    const ttl = options.ttl ?? 0;
    const cacheable = this.#cache !== null && ttl !== 0;
    const key = this.#ns + url;

    if (cacheable && !options.fresh) {
      const hit = (await this.#cache!.get(key)) as T | undefined;
      if (hit !== undefined) return hit;
    }

    // De-duplicate identical concurrent requests (only when the caller can't abort just theirs).
    if (!options.signal) {
      const pending = this.#inflight.get(key);
      if (pending) return pending as Promise<T>;
    }

    const promise = (async () => {
      const value = await this.#send<T>(url, options);
      if (cacheable) {
        const ms = typeof ttl === "function" ? ttl(value) : ttl;
        if (ms > 0) await this.#cache!.set(key, value, ms);
      }
      return value;
    })();

    if (!options.signal) {
      this.#inflight.set(key, promise);
      promise.then(
        () => this.#inflight.delete(key),
        () => this.#inflight.delete(key),
      );
    }
    return promise;
  }

  /** Drop everything from the SDK cache (if the store supports it). */
  async clearCache(): Promise<void> {
    await this.#cache?.clear?.();
  }

  // ---------------------------------------------------------------------------

  #catalog(options?: RequestOptions): GetOptions<unknown> {
    return { ...options, ttl: this.#cacheOptions.catalogTtl };
  }

  async #resolveVehicleViews(
    ref: VehicleRef,
    options?: RequestOptions,
  ): Promise<VehicleViewsResponse & { skipUnpublished: boolean }> {
    if (ref.variant == null || String(ref.variant).trim() === "") {
      const list = await this.vehicles(ref, options);
      const only = list.vehicles[0];
      if (list.vehicles.length === 1 && only && list.views) {
        return { make: list.make, model: list.model, vehicle: only, views: list.views, skipUnpublished: false };
      }
      const unnamed = list.vehicles.filter(isUnnamedVehicle);
      if (list.vehicles.length > 1 && unnamed.length === 1 && unnamed[0]) {
        // `/{year}` returns the variant list, not views, when siblings exist.
        // Image requests omit the variant segment, which the API maps to this vehicle.
        return {
          make: list.make,
          model: list.model,
          vehicle: unnamed[0],
          views: [...VIEW_IDS],
          skipUnpublished: true,
        };
      }
      throw new ValidationError(
        list.vehicles.length === 0
          ? `No vehicle available for ${ref.make} ${ref.model} ${ref.year}`
          : `Several variants exist for ${ref.make} ${ref.model} ${ref.year}; pass \`variant\` (one of: ${list.vehicles
              .map((vehicle) => JSON.stringify(vehicle.variant_slug ?? vehicle.variant))
              .join(", ")})`,
        { code: "validation" },
      );
    }
    const response = await this.get<VehicleViewsResponse>(vehiclePath(ref), undefined, this.#catalog(options));
    return { ...response, skipUnpublished: false };
  }

  #imageTtl(result: ImageResult): number {
    const payload = decodeImageUrl(result.image_url);
    const max = this.#cacheOptions.imageTtl;
    if (!payload) return Math.min(max, 5 * 60_000);
    const untilExpiry = payload.exp * 1000 - Date.now() - this.#cacheOptions.imageExpiryMargin;
    return Math.max(0, Math.min(max, untilExpiry));
  }

  async #send<T>(url: string, options: GetOptions<T>): Promise<T> {
    const headers: Record<string, string> = {
      accept: "application/json",
      "x-cargoimg-sdk": `cargoimg-js/${VERSION}`,
      ...this.#headers,
    };
    if (options.auth !== false && this.#apiKey) headers["x-api-key"] = this.#apiKey;
    if (!isBrowser()) headers["user-agent"] = `cargoimg-js/${VERSION}`;

    let lastError: CargoimgError | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (options.signal?.aborted) {
        throw new APIConnectionError("Request was aborted", { code: "aborted", url, cause: options.signal.reason });
      }
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      options.signal?.addEventListener("abort", onAbort, { once: true });
      let timedOut = false;
      const timer =
        this.timeout > 0
          ? setTimeout(() => {
              timedOut = true;
              controller.abort();
            }, this.timeout)
          : undefined;

      try {
        const response = await this.#fetch(url, { method: "GET", headers, signal: controller.signal });
        const body = await parseBody(response);

        if (response.ok) return body as T;

        const error = errorFromResponse(response.status, body, url);
        const delay = this.#retryDelay(error, response.headers.get("retry-after"), attempt);
        if (delay === null) throw error;
        lastError = error;
        await sleep(delay, options.signal);
      } catch (err) {
        if (err instanceof CargoimgError) throw err;
        const connection = toConnectionError(err, url, timedOut, options.signal);
        if (connection.code === "aborted" || attempt >= this.maxRetries) throw connection;
        lastError = connection;
        await sleep(backoff(attempt), options.signal);
      } finally {
        if (timer) clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
      }
    }

    throw lastError ?? new APIConnectionError("Request failed", { code: "network", url });
  }

  /** ms to wait before retrying, or `null` to give up. */
  #retryDelay(error: CargoimgError, retryAfter: string | null, attempt: number): number | null {
    if (attempt >= this.maxRetries) return null;
    if (error instanceof RateLimitError) {
      const fromHeader = parseRetryAfter(retryAfter);
      // Fixed one-minute windows on the server: next window opens at the next minute boundary.
      const wait = fromHeader ?? 60_000 - (Date.now() % 60_000) + Math.floor(Math.random() * 250);
      return wait <= this.maxRetryDelay ? wait : null;
    }
    if (error.status !== undefined && error.status >= 500) return backoff(attempt);
    return null;
  }
}

async function parseBody(response: { headers: { get(name: string): string | null }; text(): Promise<string> }) {
  let text: string;
  try {
    text = await response.text();
  } catch {
    return undefined;
  }
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function parseRetryAfter(value: string | null): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

function backoff(attempt: number): number {
  const base = Math.min(8000, 500 * 2 ** attempt);
  return base / 2 + Math.floor(Math.random() * (base / 2));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new APIConnectionError("Request was aborted", { code: "aborted", cause: signal.reason }));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new APIConnectionError("Request was aborted", { code: "aborted", cause: signal?.reason }));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** True when the vehicle has no named variant (`variant_slug` / `variant` is empty). */
function isUnnamedVehicle(vehicle: Vehicle): boolean {
  if (vehicle.variant_slug != null && String(vehicle.variant_slug).trim() !== "") return false;
  if (vehicle.variant_slug === null) return true;
  return vehicle.variant == null || String(vehicle.variant).trim() === "";
}

function toConnectionError(err: unknown, url: string, timedOut: boolean, signal?: AbortSignal) {
  if (signal?.aborted) return new APIConnectionError("Request was aborted", { code: "aborted", url, cause: err });
  if (timedOut) return new APIConnectionError("Request timed out", { code: "timeout", url, cause: err });
  const message = err instanceof Error ? err.message : "Network request failed";
  return new APIConnectionError(message, { code: "network", url, cause: err });
}
