import { Cargoimg, type CargoimgOptions } from "cargoimg";
import type { ImageParams, ImageResult, RequestOptions } from "cargoimg";

let singleton: Cargoimg | undefined;

/**
 * Process-wide client built from `CARGOIMG_API_KEY` (and optional
 * `CARGOIMG_BASE_URL`, default `https://cargoimg.ethereal.ro`)
 * or the options passed on the first call. Sharing one instance shares its
 * cache, which is what keeps repeated renders from spending quota.
 */
export function getCargoimg(options?: CargoimgOptions): Cargoimg {
  if (!singleton) singleton = new Cargoimg(options);
  return singleton;
}

/** Resolve an image in a Server Component, Server Action or Route Handler. */
export function getVehicleImage(params: ImageParams, options?: RequestOptions): Promise<ImageResult> {
  return getCargoimg().image(params, options);
}

/** Resolve just the signed URL. */
export function getVehicleImageUrl(params: ImageParams, options?: RequestOptions): Promise<string> {
  return getCargoimg().imageUrl(params, options);
}

/** @internal test hook */
export function __resetCargoimgSingleton() {
  singleton = undefined;
}
