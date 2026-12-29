import { useRef, type CSSProperties, type ImgHTMLAttributes, type ReactNode } from "react";
import type { CargoimgError } from "cargoimg";
import type { ImageParams, ImageResult } from "cargoimg";
import { useVehicleImage } from "./hooks.js";

export type VehicleImageProps = ImageParams &
  Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "width" | "color"> & {
    alt: string;
    /** CSS aspect ratio reserved while loading (e.g. `"16 / 9"`), avoids layout shift. */
    aspectRatio?: CSSProperties["aspectRatio"];
    /** Shown while the URL resolves. Defaults to an empty box with the same class/style. */
    placeholder?: ReactNode;
    /** Shown when the URL can't be resolved. Defaults to nothing. */
    fallback?: ReactNode | ((error: CargoimgError) => ReactNode);
    /** Server-resolved result (e.g. from `getVehicleImage`) to skip the first request. */
    initialData?: ImageResult;
  };

/**
 * Client component that resolves a signed image URL via your proxy route and renders an `<img>`.
 * Prefer `VehicleImageServer` from `cargoimg/next` when the params are known on the server.
 */
export function VehicleImage(props: VehicleImageProps) {
  const {
    make,
    model,
    year,
    variant,
    view,
    color,
    shadow,
    plate,
    format,
    width,
    aspectRatio,
    placeholder,
    fallback,
    initialData,
    alt,
    style,
    className,
    onError,
    ...img
  } = props;

  const { data, url, error, refetch } = useVehicleImage(
    { make, model, year, variant, view, color, shadow, plate, format, width },
    { initialData },
  );
  const retried = useRef<string | null>(null);
  const mergedStyle: CSSProperties | undefined = aspectRatio ? { aspectRatio, ...style } : style;

  if (!url) {
    if (error) {
      if (fallback === undefined) return null;
      return <>{typeof fallback === "function" ? fallback(error) : fallback}</>;
    }
    if (placeholder !== undefined) return <>{placeholder}</>;
    return (
      <span
        aria-hidden="true"
        data-cargoimg-loading=""
        className={className}
        style={{ display: "inline-block", ...mergedStyle }}
      />
    );
  }

  return (
    <img
      loading="lazy"
      decoding="async"
      {...img}
      alt={alt}
      src={url}
      width={data?.options.width}
      className={className}
      style={mergedStyle}
      data-cargoimg-warnings={data?.warnings.length ? data.warnings.join(",") : undefined}
      onError={(event) => {
        // A signed URL can expire while the page stays open: re-resolve once.
        if (retried.current !== url) {
          retried.current = url;
          void refetch();
        }
        onError?.(event);
      }}
    />
  );
}
