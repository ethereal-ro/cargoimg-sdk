import type { ImageFormat, NamedColor, ViewId } from "./constants.js";

/** `GET /v1` (no auth). */
export interface Status {
  name: string;
  version: string;
  docs: string;
}

export interface Make {
  id: string;
  slug: string;
  name: string;
}

export interface Model {
  id: string;
  makeId: string;
  slug: string;
  name: string;
}

/** A catalog vehicle (make + model + year + optional variant). */
export interface Vehicle {
  id: string;
  /** Only present on image responses. */
  make?: string;
  /** Only present on image responses. */
  model?: string;
  year: number;
  /** Human readable variant, or `null` when the vehicle has none. */
  variant: string | null;
  /**
   * Path slug for this variant, or `null` when the vehicle has none.
   * Prefer this over `variant` when calling `image` / `vehicleViews`.
   */
  variant_slug: string | null;
  /** Category slug, e.g. `truck`. */
  category: string;
  category_id: string;
}

export interface ViewInfo {
  id: ViewId;
  label: string;
  /** What the camera shows. Left and right are the vehicle's own sides. */
  shows: string;
}

export interface ColorInfo {
  name: string;
  hex: string;
}

export interface MakesResponse {
  makes: Make[];
}

export interface ModelsResponse {
  make: Make;
  models: Model[];
}

export interface YearsResponse {
  make: Make;
  model: Model;
  years: number[];
}

/** `GET /v1/makes/{make}/models/{model}/{year}` when exactly one vehicle matches. */
export interface SingleVehicleResponse {
  make: Make;
  model: Model;
  vehicle: Vehicle;
  views: ViewId[];
}

/** `GET /v1/makes/{make}/models/{model}/{year}` when zero or several vehicles match. */
export interface VariantsResponse {
  make: Make;
  model: Model;
  year: number;
  variants: Vehicle[];
}

export type YearResponse = SingleVehicleResponse | VariantsResponse;

/**
 * Normalized result of {@link Cargoimg.vehicles}: the API returns two shapes
 * for the year endpoint, the SDK always gives you a list.
 */
export interface VehicleList {
  make: Make;
  model: Model;
  year: number;
  vehicles: Vehicle[];
  /** Published views, present when exactly one vehicle matched. */
  views?: ViewId[];
}

export interface VehicleViewsResponse {
  make: Make;
  model: Model;
  vehicle: Vehicle;
  views: ViewId[];
}

export interface SearchResult {
  make: string;
  makeSlug: string;
  model: string;
  modelSlug: string;
  year: number;
  variant: string | null;
  /** Path slug for this variant, or `null` when the vehicle has none. */
  variantSlug: string | null;
  category: string;
  categoryId: string;
}

export interface SearchResponse {
  results: SearchResult[];
}

export interface Me {
  organization_id: string;
  key: { id: string; name: string; prefix: string };
  contract: {
    name: string;
    requests_per_month: number | null;
    requests_per_minute: number | null;
    allowed_formats: ImageFormat[];
    status: string;
  };
  usage: {
    /** Requests used in the current billing period (includes this call). */
    month: number;
    /** `null` when the contract is unlimited. */
    remaining: number | null;
  };
  categories: { slug: string; name: string }[];
}

export type Warning = "SHADOW_UNAVAILABLE" | "PLATE_UNMAPPED" | (string & {});

export interface ImageResult {
  vehicle: Vehicle & { make: string; model: string };
  view: ViewId;
  options: {
    /** Normalized `#RRGGBB`. */
    color: string;
    /** Named color if one was used, otherwise `null`. */
    color_name: string | null;
    shadow: boolean;
    plate: string | null;
    format: ImageFormat;
    width: number;
  };
  /**
   * Signed image URL. Embed it directly in an `<img>`.
   * The same request returns the same URL until Monday 00:00 UTC (valid 7 to 14 days),
   * or until the vehicle photo changes.
   */
  image_url: string;
  warnings: Warning[];
}

/** Identifies a vehicle. Slugs or display names both work (they are slugified). */
export interface VehicleRef {
  make: string;
  model: string;
  year: number | string;
  /**
   * Variant name or `variant_slug`. Required when a make/model/year has several
   * named variants. Omit it for the unnamed vehicle (`variant_slug: null`),
   * including when that year also has named variants.
   * Display names such as `"4x2 Tractor"` are slugified like the API does.
   */
  variant?: string | null;
}

/** Color name (`"red"`), hex (`"#C41E3A"`, `"C41E3A"`, `"#c13"`). */
export type ColorInput = NamedColor | (string & {});

export interface ImageOptions {
  /** Paint color. Defaults to `white` on the API. */
  color?: ColorInput;
  /** Ground shadow. Defaults to `true` on the API. */
  shadow?: boolean;
  /** Text for the generic EU plate (max 12 characters are rendered). */
  plate?: string | null;
  /** Defaults to `webp`. Must be allowed by your contract. */
  format?: ImageFormat;
  /** Output width in px, 200 to 2400. Defaults to 1600. */
  width?: number;
}

export interface ImageParams extends VehicleRef, ImageOptions {
  view: ViewId;
}

/** Per call options accepted by every method. */
export interface RequestOptions {
  signal?: AbortSignal;
  /** Skip the SDK cache for this call (the result is still stored). */
  fresh?: boolean;
}
