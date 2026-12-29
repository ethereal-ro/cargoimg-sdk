import { createContext, useContext, useMemo, type ReactNode } from "react";
import { Cargoimg } from "cargoimg";
import type { CacheOptions } from "cargoimg";
import { QueryStore } from "./store.js";

export const DEFAULT_ENDPOINT = "/api/cargoimg";

export interface CargoimgContextValue {
  client: Cargoimg;
  store: QueryStore;
}

/**
 * Browser client: talks to your proxy route (see `cargoimg/next`
 * `createRouteHandler`), never to the API directly, and never holds an API key.
 */
export function createBrowserClient(endpoint: string = DEFAULT_ENDPOINT, cache?: CacheOptions | false): Cargoimg {
  return new Cargoimg({ proxy: true, baseUrl: endpoint, cache, maxRetries: 1 });
}

let fallback: CargoimgContextValue | undefined;
function defaultContext(): CargoimgContextValue {
  return (fallback ??= { client: createBrowserClient(), store: new QueryStore() });
}

const CargoimgContext = createContext<CargoimgContextValue | null>(null);

export interface CargoimgProviderProps {
  /** Where your proxy route is mounted. Default `/api/cargoimg`. */
  endpoint?: string;
  /** Provide your own (proxy) client, e.g. with custom headers. */
  client?: Cargoimg;
  children: ReactNode;
}

/**
 * Optional. Without it, hooks use `/api/cargoimg` and a shared cache.
 */
export function CargoimgProvider({ endpoint = DEFAULT_ENDPOINT, client, children }: CargoimgProviderProps) {
  const value = useMemo<CargoimgContextValue>(
    () => ({ client: client ?? createBrowserClient(endpoint), store: new QueryStore() }),
    [client, endpoint],
  );
  return <CargoimgContext.Provider value={value}>{children}</CargoimgContext.Provider>;
}

export function useCargoimg(): CargoimgContextValue {
  return useContext(CargoimgContext) ?? defaultContext();
}
