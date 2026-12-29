import type { ImgHTMLAttributes, ReactNode } from "react";
import type { Cargoimg } from "cargoimg";
import { CargoimgError } from "cargoimg";
import type { ImageParams, ImageResult } from "cargoimg";
import { getCargoimg } from "./server.js";

export type VehicleImageServerProps = ImageParams &
  Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "width" | "color"> & {
    alt: string;
    /** Use a specific client instead of the env-based singleton. */
    client?: Cargoimg;
    /** Rendered when the API call fails. Without it, errors are thrown to the nearest error boundary. */
    fallback?: ReactNode | ((error: CargoimgError) => ReactNode);
  };

/**
 * Async Server Component that resolves the signed URL on the server and renders
 * a plain `<img>`. No API key or extra JS reaches the browser.
 *
 * ```tsx
 * <VehicleImageServer make="daf" model="xf" year={2022} view="front_left" color="red" alt="DAF XF" />
 * ```
 */
export async function VehicleImageServer(props: VehicleImageServerProps) {
  const { make, model, year, variant, view, color, shadow, plate, format, width, client, fallback, alt, ...img } =
    props;
  let result: ImageResult;
  try {
    result = await (client ?? getCargoimg()).image({ make, model, year, variant, view, color, shadow, plate, format, width });
  } catch (error) {
    if (fallback !== undefined && error instanceof CargoimgError) {
      return <>{typeof fallback === "function" ? fallback(error) : fallback}</>;
    }
    throw error;
  }
  return (
    <img
      loading="lazy"
      decoding="async"
      {...img}
      alt={alt}
      src={result.image_url}
      width={result.options.width}
      data-cargoimg-warnings={result.warnings.length ? result.warnings.join(",") : undefined}
    />
  );
}
