export { CargoimgProvider, useCargoimg, createBrowserClient, DEFAULT_ENDPOINT } from "./provider.js";
export type { CargoimgProviderProps, CargoimgContextValue } from "./provider.js";
export {
  useCargoimgQuery,
  useMakes,
  useModels,
  useYears,
  useVehicles,
  useVehicleViews,
  useSearch,
  useVehicleImage,
} from "./hooks.js";
export type { QueryResult, VehicleImageResult } from "./hooks.js";
export { VehicleImage } from "./vehicle-image.js";
export type { VehicleImageProps } from "./vehicle-image.js";
export type { QueryStatus } from "./store.js";

// Re-export what client code typically needs, so `cargoimg/react` is self-sufficient.
export {
  VIEWS,
  VIEW_IDS,
  NAMED_COLORS,
  IMAGE_FORMATS,
  CargoimgError,
  ValidationError,
  NotFoundError,
  QuotaExceededError,
  RateLimitError,
} from "cargoimg";
export type { ViewId, ImageParams, ImageResult, Make, Model, Vehicle, SearchResult, Warning } from "cargoimg";
