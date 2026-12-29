import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { CargoimgError } from "cargoimg";
import { buildQuery, imageRequest } from "cargoimg";
import { isImageUrlExpired } from "cargoimg";
import type {
  ImageParams,
  ImageResult,
  Make,
  Model,
  SearchResult,
  VehicleList,
  VehicleRef,
  VehicleViewsResponse,
  Warning,
} from "cargoimg";
import { useCargoimg } from "./provider.js";
import { IDLE, type QueryState, type QueryStatus } from "./store.js";

export interface QueryResult<T> {
  data: T | undefined;
  error: CargoimgError | undefined;
  status: QueryStatus;
  /** `true` while the first result is loading (not on background refreshes). */
  isLoading: boolean;
  /** `true` whenever a request is in flight. */
  isFetching: boolean;
  refetch: () => Promise<void>;
}

interface UseQueryOptions<T> {
  initialData?: T;
  /** Refetch on mount when this returns true for cached data. */
  isStale?: (data: T) => boolean;
}

const noopUnsubscribe = () => {};

/** Low level hook. `key: null` skips the query (dependent queries). */
export function useCargoimgQuery<T>(
  key: string | null,
  fn: () => Promise<T>,
  options: UseQueryOptions<T> = {},
): QueryResult<T> {
  const { store } = useCargoimg();
  if (key !== null && options.initialData !== undefined) store.seed(key, options.initialData);

  const subscribe = useCallback(
    (listener: () => void) => (key === null ? noopUnsubscribe : store.subscribe(key, listener)),
    [store, key],
  );
  const snapshot = () => (key === null ? IDLE : (store.get<T>(key) ?? IDLE)) as QueryState<T>;
  const state = useSyncExternalStore(subscribe, snapshot, snapshot);

  useEffect(() => {
    if (key === null) return;
    const current = store.get<T>(key);
    const stale =
      !current ||
      current.status === "error" ||
      (current.status === "success" && current.data !== undefined && options.isStale?.(current.data));
    if (stale) store.fetch(key, fn).catch(() => {});
    // `fn` intentionally omitted: the key fully describes the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, key]);

  const refetch = useCallback(async () => {
    if (key === null) return;
    await store.fetch(key, fn, { force: true }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store, key]);

  return {
    data: state.data,
    error: state.error,
    status: state.status,
    isLoading: state.data === undefined && (state.status === "loading" || (key !== null && state.status === "idle")),
    isFetching: state.status === "loading",
    refetch,
  };
}

/** Makes with published vehicles. */
export function useMakes(): QueryResult<Make[]> {
  const { client } = useCargoimg();
  return useCargoimgQuery("makes", () => client.makes());
}

/** Models for a make. Pass `null` to wait. */
export function useModels(make: string | null | undefined): QueryResult<Model[]> {
  const { client } = useCargoimg();
  return useCargoimgQuery(make ? `models:${make}` : null, () => client.models(make!));
}

/** Years for a make/model, newest first. */
export function useYears(make: string | null | undefined, model: string | null | undefined): QueryResult<number[]> {
  const { client } = useCargoimg();
  return useCargoimgQuery(make && model ? `years:${make}/${model}` : null, () => client.years(make!, model!));
}

/** Vehicles (variants) for make/model/year. */
export function useVehicles(ref: Omit<VehicleRef, "variant"> | null | undefined): QueryResult<VehicleList> {
  const { client } = useCargoimg();
  const key = ref ? `vehicles:${ref.make}/${ref.model}/${ref.year}` : null;
  return useCargoimgQuery(key, () => client.vehicles(ref!));
}

/** Published views of one vehicle. Omit `variant` for the unnamed vehicle (`variant_slug: null`). */
export function useVehicleViews(ref: VehicleRef | null | undefined): QueryResult<VehicleViewsResponse> {
  const { client } = useCargoimg();
  const key = ref ? `vehicleViews:${ref.make}/${ref.model}/${ref.year}/${ref.variant ?? ""}` : null;
  return useCargoimgQuery(key, () => client.vehicleViews(ref!));
}

/** Debounced catalog search. Queries shorter than `minLength` don't hit the API. */
export function useSearch(
  query: string,
  options: { debounce?: number; minLength?: number } = {},
): QueryResult<SearchResult[]> {
  const { debounce = 250, minLength = 2 } = options;
  const { client } = useCargoimg();
  const [debounced, setDebounced] = useState(query.trim());
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), debounce);
    return () => clearTimeout(timer);
  }, [query, debounce]);
  const key = debounced.length >= minLength ? `search:${debounced.toLowerCase()}` : null;
  return useCargoimgQuery(key, () => client.search(debounced));
}

export interface VehicleImageResult extends QueryResult<ImageResult> {
  url: string | undefined;
  warnings: Warning[];
}

/**
 * Resolve a signed image URL through your proxy route. Invalid params produce an
 * error immediately (no request). Cached URLs close to expiry are refreshed.
 */
export function useVehicleImage(
  params: ImageParams | null | undefined,
  options: { initialData?: ImageResult } = {},
): VehicleImageResult {
  const { client } = useCargoimg();

  // Canonical key: equivalent params ("Red" vs "red", 1599.6 vs 1600) share one entry.
  const { key, validationError } = useMemo(() => {
    if (!params) return { key: null, validationError: undefined };
    try {
      const { path, query } = imageRequest(params);
      return { key: `image:${path}${buildQuery(query)}`, validationError: undefined };
    } catch (error) {
      return { key: null, validationError: error as CargoimgError };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    params?.make,
    params?.model,
    params?.year,
    params?.variant,
    params?.view,
    params?.color,
    params?.shadow,
    params?.plate,
    params?.format,
    params?.width,
  ]);

  const result = useCargoimgQuery<ImageResult>(key, () => client.image(params!), {
    initialData: options.initialData,
    isStale: (data) => isImageUrlExpired(data.image_url, 60 * 60),
  });

  if (validationError) {
    return {
      ...result,
      error: validationError,
      status: "error",
      isLoading: false,
      url: undefined,
      warnings: [],
    };
  }
  return { ...result, url: result.data?.image_url, warnings: result.data?.warnings ?? [] };
}
