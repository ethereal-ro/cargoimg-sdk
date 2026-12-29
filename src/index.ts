export { Cargoimg } from "./client.js";
export type { CargoimgOptions, FetchLike, ImagesOptions } from "./client.js";

export {
  CargoimgError,
  ValidationError,
  BadRequestError,
  AuthenticationError,
  PermissionError,
  NotFoundError,
  RateLimitError,
  QuotaExceededError,
  APIError,
  APIConnectionError,
} from "./errors.js";
export type { ApiErrorCode, ConnectionErrorCode } from "./errors.js";

export { MemoryCache } from "./cache.js";
export type { CacheOptions, CacheStore } from "./cache.js";

export {
  VIEWS,
  VIEW_IDS,
  NAMED_COLORS,
  IMAGE_FORMATS,
  WARNINGS,
  DEFAULT_IMAGE_WIDTH,
  MIN_IMAGE_WIDTH,
  MAX_IMAGE_WIDTH,
  MAX_PLATE_LENGTH,
  API_KEY_PREFIX,
  DEFAULT_BASE_URL,
  isViewId,
  isImageFormat,
} from "./constants.js";
export type { ViewId, NamedColor, ImageFormat } from "./constants.js";

export { parseColor, clampWidth, slugify, imageRequest, buildQuery, vehiclePath } from "./params.js";
export type { Query, NormalizedColor } from "./params.js";
export { decodeImageUrl, imageUrlExpiresAt, isImageUrlExpired } from "./url.js";
export type { ImageTokenPayload } from "./url.js";

export { VERSION } from "./version.js";

export type * from "./types.js";
