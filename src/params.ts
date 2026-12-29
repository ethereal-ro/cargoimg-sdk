import {
  MAX_IMAGE_WIDTH,
  MIN_IMAGE_WIDTH,
  NAMED_COLORS,
  IMAGE_FORMATS,
  isImageFormat,
  isViewId,
  VIEW_IDS,
} from "./constants.js";
import { ValidationError } from "./errors.js";
import type { ColorInput, ImageOptions, ImageParams, VehicleRef } from "./types.js";

/**
 * Same algorithm the API uses for make/model/variant slugs, so display names
 * (`"4x2 Tractor"`) resolve to the slug the API matches on (`"4x2_tractor"`).
 */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 80);
}

/**
 * All catalog slugs are produced by `slugify` on the server, and slugify is
 * idempotent, so we can accept either a slug (`mercedes_benz`) or a display
 * name (`Mercedes-Benz`).
 */
function segment(value: string, name: string): string {
  const slug = slugify(String(value ?? ""));
  if (!slug) throw new ValidationError(`\`${name}\` is required`, { code: "validation" });
  return slug;
}

export interface NormalizedColor {
  hex: string;
  name: string | null;
}

/**
 * Parse a color exactly like the API (`lib/color.ts`): a named color
 * (case insensitive) or 3/6 digit hex with optional `#`. Returns `null` if invalid.
 */
export function parseColor(input: ColorInput | null | undefined): NormalizedColor | null {
  if (input == null || String(input).trim() === "") return { hex: NAMED_COLORS.white, name: "white" };
  const value = String(input).trim();
  const name = value.toLowerCase();
  if (Object.hasOwn(NAMED_COLORS, name)) {
    return { hex: NAMED_COLORS[name as keyof typeof NAMED_COLORS], name };
  }
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (!match?.[1]) return null;
  let hex = match[1];
  if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
  return { hex: `#${hex.toUpperCase()}`, name: null };
}

/** Clamp and round like the API does. */
export function clampWidth(width: number): number {
  return Math.min(MAX_IMAGE_WIDTH, Math.max(MIN_IMAGE_WIDTH, Math.round(width)));
}

/** Build the `/v1/makes/...` path for a vehicle ref (without the view). */
export function vehiclePath(ref: VehicleRef): string {
  const year = Number(ref.year);
  if (!Number.isInteger(year)) {
    throw new ValidationError(`\`year\` must be an integer, got ${String(ref.year)}`, {
      code: "validation",
    });
  }
  const parts = ["makes", segment(ref.make, "make"), "models", segment(ref.model, "model"), String(year)];
  if (ref.variant != null && String(ref.variant).trim() !== "") parts.push(slugify(String(ref.variant)));
  return "/" + parts.map(encodeURIComponent).join("/");
}

export type Query = Record<string, string | number | boolean | null | undefined>;

/** Validate image options and turn them into the query string the API expects. */
export function imageQuery(options: ImageOptions): Query {
  const query: Query = {};

  if (options.color !== undefined && options.color !== null && String(options.color) !== "") {
    const color = parseColor(options.color);
    if (!color) {
      throw new ValidationError(
        `Invalid color "${String(options.color)}". Use one of ${Object.keys(NAMED_COLORS).join(", ")} or a hex value like #C41E3A.`,
        { code: "validation" },
      );
    }
    // Send canonical form: named colors by name, hex without '#'
    // (avoids the classic unencoded `#` fragment bug).
    query.color = color.name ?? color.hex.slice(1);
  }

  if (options.format !== undefined) {
    const format = String(options.format).toLowerCase();
    if (!isImageFormat(format)) {
      throw new ValidationError(`Invalid format "${options.format}". Use ${IMAGE_FORMATS.join(", ")}.`, {
        code: "validation",
      });
    }
    query.format = format;
  }

  if (options.width !== undefined) {
    if (typeof options.width !== "number" || !Number.isFinite(options.width)) {
      throw new ValidationError("`width` must be a finite number", { code: "validation" });
    }
    query.width = clampWidth(options.width);
  }

  if (options.shadow !== undefined) query.shadow = options.shadow ? "true" : "false";

  if (options.plate != null && options.plate.trim() !== "") query.plate = options.plate.trim();

  return query;
}

export function assertView(view: unknown): asserts view is ImageParams["view"] {
  if (!isViewId(view)) {
    throw new ValidationError(`Invalid view "${String(view)}". Use one of ${VIEW_IDS.join(", ")}.`, {
      code: "validation",
    });
  }
}

/** Path + query for an image request. Shared by the client and the Next.js proxy. */
export function imageRequest(params: ImageParams): { path: string; query: Query } {
  assertView(params.view);
  const { make, model, year, variant, view, ...options } = params;
  return {
    path: `${vehiclePath({ make, model, year, variant })}/${view}`,
    query: imageQuery(options),
  };
}

export function buildQuery(query?: Query): string {
  if (!query) return "";
  const pairs: string[] = [];
  for (const key of Object.keys(query).sort()) {
    const value = query[key];
    if (value === undefined || value === null) continue;
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  }
  return pairs.length ? `?${pairs.join("&")}` : "";
}
