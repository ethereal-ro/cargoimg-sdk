/**
 * Static reference data mirrored from the cargoimg API (`lib/constants.ts`).
 * Shipping these with the SDK lets you validate input and build UIs
 * without spending billed requests on `/v1/views` or `/v1/colors`.
 */

/** Left and right are the vehicle's own sides, so every `*_left` view points left. */
export const VIEWS = [
  { id: "front_left", label: "Front left", shows: "Front and left side, pointing left" },
  { id: "front", label: "Front", shows: "Straight from the front" },
  { id: "front_right", label: "Front right", shows: "Front and right side, pointing right" },
  { id: "side_right", label: "Side right", shows: "Right side, pointing right" },
  { id: "rear_right", label: "Rear right", shows: "Rear and right side, pointing right" },
  { id: "rear", label: "Rear", shows: "Straight from the rear" },
  { id: "rear_left", label: "Rear left", shows: "Rear and left side, pointing left" },
  { id: "side_left", label: "Side left", shows: "Left side, pointing left" },
  { id: "top_down", label: "Top down", shows: "From above, front at the top" },
] as const;

/** One of the 9 camera positions, in canonical order. */
export type ViewId = (typeof VIEWS)[number]["id"];

export const VIEW_IDS: readonly ViewId[] = VIEWS.map((view) => view.id);

export const NAMED_COLORS = {
  red: "#C41E3A",
  blue: "#1E4B8C",
  green: "#2E7D32",
  white: "#F5F5F5",
  black: "#1A1A1A",
  silver: "#C0C0C0",
  yellow: "#F5C518",
  orange: "#E85D04",
} as const;

export type NamedColor = keyof typeof NAMED_COLORS;

export const IMAGE_FORMATS = ["webp", "png", "jpeg"] as const;
export type ImageFormat = (typeof IMAGE_FORMATS)[number];

export const DEFAULT_IMAGE_WIDTH = 1600;
export const MIN_IMAGE_WIDTH = 200;
export const MAX_IMAGE_WIDTH = 2400;
/** The plate renderer keeps at most this many characters. */
export const MAX_PLATE_LENGTH = 12;

export const API_KEY_PREFIX = "cimg_live_";

/** Production API origin. Override with `baseUrl` or `CARGOIMG_BASE_URL`. */
export const DEFAULT_BASE_URL = "https://cargoimg.ethereal.ro";

/** Non-fatal fallbacks reported in `ImageResult.warnings`. */
export const WARNINGS = {
  SHADOW_UNAVAILABLE: "A shadow was requested but this view has no shadow layer.",
  PLATE_UNMAPPED: "A plate was requested but this view has no plate position mapped.",
} as const;

export function isViewId(value: unknown): value is ViewId {
  return typeof value === "string" && (VIEW_IDS as readonly string[]).includes(value);
}

export function isImageFormat(value: unknown): value is ImageFormat {
  return typeof value === "string" && (IMAGE_FORMATS as readonly string[]).includes(value);
}
