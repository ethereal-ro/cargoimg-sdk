import { Cargoimg, type CargoimgOptions } from "cargoimg";
import { isViewId, MAX_IMAGE_WIDTH, type ImageFormat } from "cargoimg";
import { APIConnectionError, CargoimgError, ValidationError } from "cargoimg";
import { imageRequest, slugify, type Query } from "cargoimg";
import type { ImageParams, ImageResult } from "cargoimg";
import { getCargoimg } from "./server.js";

export type ProxyRouteKind =
  | "status"
  | "me"
  | "views"
  | "colors"
  | "search"
  | "makes"
  | "models"
  | "years"
  | "vehicles"
  | "vehicleViews"
  | "image";

export interface ProxyRoute {
  kind: ProxyRouteKind;
  /** Canonical `/v1`-relative API path. */
  path: string;
  /** Sanitized query (unknown params are dropped, so they can't bust caches). */
  query?: Query;
  /** Present for `image` routes. */
  image?: ImageParams;
}

type MaybePromise<T> = T | Promise<T>;

export interface RouteHandlerOptions extends CargoimgOptions {
  /** Use an existing client (otherwise one is built from the options / env). */
  client?: Cargoimg;
  /**
   * Which route kinds the proxy exposes. Everything except `me` is on by default
   * (`me` reveals your contract and usage, so you have to opt in).
   */
  routes?: Partial<Record<ProxyRouteKind, boolean>>;
  /**
   * Authorize a request before it costs quota. Return `false` (403), a `Response`
   * to send instead, or `true` to continue. Use it to require a session, check
   * `Origin`, or rate limit per user.
   */
  allow?: (request: Request, route: ProxyRoute) => MaybePromise<boolean | Response>;
  /** Restrict image options further than the contract does. */
  limits?: {
    /** Widths above this are clamped. Default 2400 (API max). */
    maxWidth?: number;
    /** Formats the proxy accepts. */
    formats?: ImageFormat[];
  };
  /** `Cache-Control` for successful responses. `false` sends `no-store`. */
  cacheControl?: { catalog?: string; image?: string } | false;
  /**
   * Mount path, used only when the framework doesn't pass catch-all params
   * (Next.js does). Default `/api/cargoimg`.
   */
  basePath?: string;
}

type Params = Record<string, string | string[] | undefined>;
interface RouteContext {
  params?: Promise<Params> | Params;
}

const DEFAULT_ROUTES: Record<ProxyRouteKind, boolean> = {
  status: true,
  me: false,
  views: true,
  colors: true,
  search: true,
  makes: true,
  models: true,
  years: true,
  vehicles: true,
  vehicleViews: true,
  image: true,
};

const DEFAULT_CACHE_CONTROL = {
  catalog: "public, max-age=60, s-maxage=300, stale-while-revalidate=600",
  image: "public, max-age=300, s-maxage=3600, stale-while-revalidate=600",
};

function enc(value: string) {
  return encodeURIComponent(value);
}

function parseBool(value: string | null): boolean | undefined {
  if (value == null) return undefined;
  return value === "1" || value.toLowerCase() === "true";
}

/**
 * Map proxy path segments (everything after the mount point) to an API route.
 * Mirrors the `/v1` routing, including the optional `models` segment.
 * Returns `null` for paths the API doesn't have.
 */
export function classifyProxyPath(segments: string[], search: URLSearchParams = new URLSearchParams()): ProxyRoute | null {
  const parts = segments.filter((s) => s !== "");
  const [head, ...rest] = parts;

  if (!head) return { kind: "status", path: "/" };
  if (rest.length === 0) {
    if (head === "me") return { kind: "me", path: "/me" };
    if (head === "views") return { kind: "views", path: "/views" };
    if (head === "colors") return { kind: "colors", path: "/colors" };
    if (head === "search") return { kind: "search", path: "/search", query: { q: (search.get("q") ?? "").trim() } };
  }
  if (head !== "makes") return null;
  if (rest.length === 0) return { kind: "makes", path: "/makes" };

  const tail = rest[1] === "models" ? [rest[0]!, ...rest.slice(2)] : rest;
  const [make, model, yearRaw, a, b, ...extra] = tail;
  if (extra.length) return null;
  const makeSlug = slugify(make!);
  if (!makeSlug) return null;
  if (model === undefined) return { kind: "models", path: `/makes/${enc(makeSlug)}/models` };

  const modelSlug = slugify(model);
  if (!modelSlug) return null;
  const base = `/makes/${enc(makeSlug)}/models/${enc(modelSlug)}`;
  if (yearRaw === undefined) return { kind: "years", path: base };

  const year = Number(yearRaw);
  if (!Number.isInteger(year)) return null;
  if (a === undefined) return { kind: "vehicles", path: `${base}/${year}` };

  let variant: string | undefined;
  let view: string | undefined;
  if (b !== undefined) {
    variant = a;
    view = b;
  } else if (isViewId(a)) {
    view = a;
  } else {
    variant = a;
  }

  if (view === undefined) {
    return { kind: "vehicleViews", path: `${base}/${year}/${enc(slugify(variant!))}` };
  }
  if (!isViewId(view)) return null;

  const width = search.get("width");
  const image: ImageParams = {
    make: makeSlug,
    model: modelSlug,
    year,
    variant: variant ?? null,
    view,
    color: search.get("color") ?? undefined,
    shadow: parseBool(search.get("shadow")),
    plate: search.get("plate"),
    format: (search.get("format")?.toLowerCase() as ImageFormat | undefined) ?? undefined,
    width: width != null && width !== "" ? Number(width) : undefined,
  };
  const { path, query } = imageRequest(image); // throws ValidationError on bad input
  return { kind: "image", path, query, image };
}

function json(body: unknown, status: number, cacheControl: string) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": cacheControl },
  });
}

function errorResponse(error: unknown) {
  if (error instanceof ValidationError) {
    return json({ error: "bad_request", message: error.message }, 400, "no-store");
  }
  if (error instanceof APIConnectionError) {
    return json({ error: "upstream_unavailable", message: error.message }, 502, "no-store");
  }
  if (error instanceof CargoimgError && error.status) {
    const status = error.status === 401 ? 502 : error.status; // never leak "your key is bad" as a client auth error
    return json(
      { error: error.status === 401 ? "upstream_auth" : error.code, message: error.message },
      status,
      "no-store",
    );
  }
  console.error("[cargoimg] proxy error", error);
  return json({ error: "internal", message: "Unexpected error" }, 500, "no-store");
}

async function segmentsFrom(request: Request, ctx: RouteContext | undefined, basePath: string): Promise<string[]> {
  const params = ctx?.params ? await ctx.params : undefined;
  if (params) {
    for (const value of Object.values(params)) {
      if (Array.isArray(value)) return value;
    }
    // Optional catch-all at the mount point: `{ path: undefined }`.
    if (Object.keys(params).length > 0) return [];
  }
  const pathname = new URL(request.url).pathname;
  const base = basePath.replace(/\/+$/, "");
  const rest = pathname.startsWith(base) ? pathname.slice(base.length) : pathname;
  return rest.split("/").filter(Boolean).map((s) => decodeURIComponent(s));
}

/**
 * Create a `GET` handler that proxies the cargoimg API for browser code.
 * The API key stays on the server; responses go through the SDK cache.
 *
 * ```ts
 * // app/api/cargoimg/[...path]/route.ts
 * import { createRouteHandler } from "cargoimg/next";
 * export const { GET } = createRouteHandler();
 * ```
 */
export function createRouteHandler(options: RouteHandlerOptions = {}) {
  const { client: givenClient, routes, allow, limits, cacheControl, basePath = "/api/cargoimg", ...clientOptions } =
    options;
  const enabled = { ...DEFAULT_ROUTES, ...routes };
  const cc = cacheControl === false ? { catalog: "no-store", image: "no-store" } : { ...DEFAULT_CACHE_CONTROL, ...cacheControl };
  const hasClientOptions = Object.keys(clientOptions).length > 0;
  let client: Cargoimg | undefined = givenClient;
  const getClient = () => (client ??= hasClientOptions ? new Cargoimg(clientOptions) : getCargoimg());

  async function GET(request: Request, ctx?: RouteContext): Promise<Response> {
    try {
      const url = new URL(request.url);
      const segments = await segmentsFrom(request, ctx, basePath);
      const route = classifyProxyPath(segments, url.searchParams);
      if (!route || !enabled[route.kind]) {
        return json({ error: "not_found", message: "Unknown endpoint" }, 404, "no-store");
      }

      if (route.kind === "image" && route.image) {
        const maxWidth = Math.min(limits?.maxWidth ?? MAX_IMAGE_WIDTH, MAX_IMAGE_WIDTH);
        if (route.image.width !== undefined && route.image.width > maxWidth) {
          route.image.width = maxWidth;
          route.query = imageRequest(route.image).query;
        }
        const format = route.image.format ?? "webp";
        if (limits?.formats && !limits.formats.includes(format)) {
          return json({ error: "forbidden", message: `Format ${format} is not allowed` }, 403, "no-store");
        }
      }

      if (allow) {
        const verdict = await allow(request, route);
        if (verdict instanceof Response) return verdict;
        if (!verdict) return json({ error: "forbidden", message: "Forbidden" }, 403, "no-store");
      }

      const api = getClient();
      if (route.kind === "image" && route.image) {
        const result: ImageResult = await api.image(route.image);
        return json(result, 200, cc.image);
      }
      if (route.kind === "me") {
        return json(await api.me(), 200, "private, no-store");
      }
      // No per-request signal: identical concurrent requests share one upstream
      // call, and a visitor navigating away shouldn't discard a result we can cache.
      const body = await api.get(route.path, route.query, {
        auth: route.kind !== "status",
        ttl: route.kind === "status" ? 0 : 5 * 60_000,
      });
      return json(body, 200, cc.catalog);
    } catch (error) {
      return errorResponse(error);
    }
  }

  return { GET };
}
