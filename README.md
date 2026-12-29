# cargoimg

Official TypeScript SDK for the **cargoimg** vehicle imagery API. It covers:
- server-side TypeScript (Node 18+, Bun, Deno, edge/Workers);
- React hooks and components;
- Next.js App Router helpers.

What it gives you:
- **Zero runtime dependencies.** It is built on native `fetch`, ships ESM + CJS with types, and is tree-shakeable.
- **Typed end to end.** It covers every `/v1` endpoint, with autocomplete for views, colors and formats.
- **Quota-aware.** Every authenticated call is billed. The SDK caches catalog responses, caches image URLs until shortly before they expire, and de-duplicates concurrent identical calls. It also validates input locally, so a typo never costs a request.
- **Robust.**
  - Typed errors.
  - Retries with backoff for network errors and 5xx.
  - Rate-limit retries aligned to the API's one-minute window.
  - Monthly quota exhaustion is never retried.
  - Timeouts and `AbortSignal` support.
- **Browser-safe by design.** Your API key never leaves the server: React code talks to a proxy route that you mount in one line.

```bash
npm install cargoimg     # pnpm add cargoimg / yarn add cargoimg / bun add cargoimg
```

## Server-side quick start

```ts
import { Cargoimg } from "cargoimg";

const cargoimg = new Cargoimg({
  apiKey: process.env.CARGOIMG_API_KEY, // default: process.env.CARGOIMG_API_KEY
  // baseUrl defaults to https://cargoimg.ethereal.ro (override with CARGOIMG_BASE_URL)
});

const image = await cargoimg.image({
  make: "daf",
  model: "xf",
  year: 2022,
  view: "front_left",
  color: "red", // or "#C41E3A" / "C41E3A" / "#c13"
  shadow: true,
  plate: "AB-CD-123",
  format: "webp",
  width: 1200,
});

image.image_url; // signed URL, stable for the rest of the week → <img src>
image.warnings; // e.g. ["SHADOW_UNAVAILABLE"]; fallbacks are warnings, not errors
image.vehicle.variant_slug; // put this in later requests; `null` means omit `variant`
```

Make, model and variant accept slugs (`mercedes_benz`) or display names (`Mercedes-Benz`, `4x2 Tractor`). They are slugified exactly like the API does. Prefer `variant_slug` from catalog responses. Omit `variant` for the unnamed vehicle (`variant_slug: null`), even when that year also has named variants.

### Catalog

```ts
const makes = await cargoimg.makes(); // Make[]
const models = await cargoimg.models("daf"); // Model[]
const years = await cargoimg.years("daf", "xf"); // number[], newest first

// The year endpoint returns one vehicle *or* a variant list; the SDK always gives a list.
const { vehicles, views } = await cargoimg.vehicles({ make: "daf", model: "xf", year: 2022 });

// Published views of one vehicle (pass `variant_slug` when there are several named variants)
const { views } = await cargoimg.vehicleViews({ make: "daf", model: "xf", year: 2022, variant: "6x2" });

// All views at once (1 request for the view list + 1 per view, cached)
const all = await cargoimg.images({ make: "daf", model: "xf", year: 2022 }, { color: "blue", width: 800 }, { concurrency: 3 });

await cargoimg.search("daf xf 2022"); // every word must match make/model/year/variant, max 25
await cargoimg.me(); // contract limits + usage (not cached)
await cargoimg.status(); // GET /v1, unauthenticated
```

Reference data ships with the SDK, so you don't spend requests on it: `VIEWS`, `VIEW_IDS`, `NAMED_COLORS`, `IMAGE_FORMATS`, `WARNINGS`, and `MIN_IMAGE_WIDTH` / `MAX_IMAGE_WIDTH`. `cargoimg.views()` and `cargoimg.colors()` still exist if you want the live list.

## Next.js (App Router)

Set server-only env vars. **Do not** use a `NEXT_PUBLIC_` prefix.

```bash
CARGOIMG_API_KEY=cimg_live_…
# CARGOIMG_BASE_URL=https://cargoimg.ethereal.ro   # optional, this is the default
```

### Server Components (recommended)

```tsx
import { VehicleImageServer, getVehicleImage } from "cargoimg/next";

export const revalidate = 86400; // see "Static rendering" below

export default async function Page() {
  const hero = await getVehicleImage({ make: "daf", model: "xf", year: 2022, view: "front", color: "red" });

  return (
    <>
      <img src={hero.image_url} alt="DAF XF" />
      <VehicleImageServer make="daf" model="xf" year={2022} view="side_left" width={1200} alt="DAF XF side" fallback={<p>Unavailable</p>} />
    </>
  );
}
```

This sends no JavaScript to the browser and never uses the proxy. Results are cached per server process by the shared singleton (`getCargoimg()`).

> **Static rendering:** signed URLs last **at least 7 days and at most 14** (they expire Monday 00:00 UTC). The same request returns the same URL for the rest of the week, and a new URL when the vehicle photo changes. If Next prerenders a page that resolves images, the URLs are frozen into the HTML. Set `export const revalidate = 86400` (or anything under 6 days), or render dynamically.

### Client Components: mount the proxy once

```ts
// app/api/cargoimg/[...path]/route.ts
import { createRouteHandler } from "cargoimg/next";

export const { GET } = createRouteHandler({
  limits: { maxWidth: 1600, formats: ["webp"] }, // optional, stricter than your contract
  allow: async (request, route) => true, // optional: require a session, check Origin…
  // routes: { me: true },                 // `/me` is off by default
});
```

The proxy mirrors `/v1`, with these safeguards:
- **Allowlisted paths only.** `/me` is off unless you enable it.
- **Validated input.** Bad input gets a 400 before any quota is spent.
- **Normalized queries.** Unknown params are dropped and the rest are canonicalized, so they can't bust caches.
- **Shared cache.** All visitors share the server cache.
- **Cache headers.** Responses get `Cache-Control` headers.
- **No auth leaks.** Upstream auth failures are reported as `502`, never as a client `401`.

> Anyone who can reach the proxy can spend your quota. On public pages, use `allow`, your own rate limiting or a CDN in front.

```tsx
"use client";
import { VehicleImage, useMakes, useModels, useYears, useVehicleImage } from "cargoimg/react";

function Truck() {
  return (
    <VehicleImage
      make="daf" model="xf" year={2022} view="front_left" color="red" width={1200}
      alt="DAF XF" aspectRatio="16 / 9" fallback={(error) => <p>{error.message}</p>}
    />
  );
}

function Picker({ make, model }: { make?: string; model?: string }) {
  const makes = useMakes();
  const models = useModels(make); // `undefined`/`null` → waits (dependent query)
  const years = useYears(make, model);
  // { data, error, status, isLoading, isFetching, refetch }
}

const { url, warnings, error, isLoading } = useVehicleImage({ make: "daf", model: "xf", year: 2022, view: "rear" });
```

**Hooks**
- Available hooks: `useMakes`, `useModels`, `useYears`, `useVehicles`, `useVehicleViews`, `useSearch(q, { debounce })`, `useVehicleImage`, plus the low-level `useCargoimgQuery`.
- Identical requests across components are fetched once.
- URLs close to expiry are re-resolved.
- `<VehicleImage>` re-resolves once if the image fails to load.

**Provider**
- `<CargoimgProvider endpoint="/custom/path">` is only needed if you mount the proxy somewhere other than `/api/cargoimg`.

**Hydration**
- To skip the first client request, pass a server-resolved result: `<VehicleImage {...params} initialData={await getVehicleImage(params)} />`.

### Other frameworks

`createRouteHandler()` returns a standard `(Request) => Response` handler, so it also works in:
- Remix/React Router loaders;
- Hono;
- SvelteKit endpoints;
- Cloudflare Workers.

Pass `basePath` if your framework doesn't provide catch-all params.

## Errors

```ts
import {
  CargoimgError, // base class: everything extends it
  ValidationError, // rejected locally, no request sent
  BadRequestError, // 400
  AuthenticationError, // 401 missing/invalid/revoked key
  PermissionError, // 403 org disabled, no contract, category/format not in contract
  NotFoundError, // 404 unknown make/model/year/variant/view, view not published
  RateLimitError, // 429 rate_limited (per minute), retried automatically
  QuotaExceededError, // 429 quota_exceeded (monthly), never retried
  APIError, // other non-2xx
  APIConnectionError, // network / timeout / aborted (err.code)
} from "cargoimg";

try {
  await cargoimg.image(params);
} catch (err) {
  if (err instanceof QuotaExceededError) notifyBilling();
  else if (err instanceof NotFoundError) showPlaceholder();
  else if (err instanceof CargoimgError) console.error(err.status, err.code, err.message);
  else throw err;
}
```

## Configuration

```ts
new Cargoimg({
  apiKey, // baseUrl defaults to https://cargoimg.ethereal.ro
  timeout: 30_000, // per attempt, 0 = off
  maxRetries: 2, // network, 5xx, rate_limited
  maxRetryDelay: 10_000, // max wait for the next rate-limit window; longer → throw RateLimitError
  fetch: customFetch,
  headers: { "x-app": "my-site" },
  cache: {
    store: myRedisStore, // { get, set(key, value, ttlMs), delete?, clear? }, default in-memory LRU
    catalogTtl: 5 * 60_000,
    imageTtl: 6 * 3600_000, // also capped by URL expiry − imageExpiryMargin
    imageExpiryMargin: 3600_000,
    meTtl: 0,
    maxEntries: 1000,
  }, // or `false`
});
```

**Per call:**
- `{ signal }` cancels the call;
- `{ fresh: true }` bypasses the cache read.

**Low level:** `cargoimg.get(path, query, { ttl })` calls any `/v1` path with retries, typed errors and caching.

**Utilities:**
- `parseColor`, `slugify`, `clampWidth`, `imageRequest`, `buildQuery`;
- `decodeImageUrl`, `imageUrlExpiresAt`, `isImageUrlExpired`.

## API notes

- **Billing:** every authenticated call counts toward your monthly quota and per-minute limit. That includes `me`, `views`, `colors`, catalog and search. Leave caching on.
- **Variants:** catalog and image responses include `variant_slug`. Search results use `variantSlug`. Prefer the slug in later requests. The unnamed vehicle (`variant_slug: null`) is addressed with no extra path segment.
- **Search:** every word must match the make, model, year or variant. Spaces, dashes and accents are ignored (`"daf xf 2022"` and `"fh460"` work).
- **Width:** it is clamped to 200–2400 by the API. The SDK applies the same clamp so cache keys match.
- **Shadow:** `shadow=true` adds a strip below the vehicle, so the image is a little taller than with `shadow=false`.

## License

MIT
