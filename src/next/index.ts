/**
 * Server-side helpers for Next.js (App Router) and any framework that speaks
 * Web `Request`/`Response` (Remix, Hono, SvelteKit endpoints, Workers...).
 *
 * Never import this module from a Client Component: it reads your API key.
 */
export { createRouteHandler, classifyProxyPath } from "./handler.js";
export type { RouteHandlerOptions, ProxyRoute, ProxyRouteKind } from "./handler.js";
export { getCargoimg, getVehicleImage, getVehicleImageUrl } from "./server.js";
export { VehicleImageServer } from "./image.js";
export type { VehicleImageServerProps } from "./image.js";
