/**
 * Error hierarchy. Everything the SDK throws extends {@link CargoimgError},
 * so `if (err instanceof CargoimgError)` catches all of it.
 */

/** Machine readable codes returned by the API in `{ error, message }`. */
export type ApiErrorCode =
  | "bad_request"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "rate_limited"
  | "quota_exceeded"
  | "internal"
  | (string & {});

export type ConnectionErrorCode = "network" | "timeout" | "aborted";

export interface CargoimgErrorOptions {
  status?: number;
  code?: ApiErrorCode | ConnectionErrorCode | "validation";
  body?: unknown;
  url?: string;
  cause?: unknown;
}

export class CargoimgError extends Error {
  /** HTTP status, when the error came from a response. */
  readonly status?: number;
  /** API error code (e.g. `quota_exceeded`) or a connection reason. */
  readonly code?: string;
  /** Parsed response body, when available. */
  readonly body?: unknown;
  /** Request URL (without the API key). */
  readonly url?: string;

  constructor(message: string, options: CargoimgErrorOptions = {}) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = new.target.name;
    this.status = options.status;
    this.code = options.code;
    this.body = options.body;
    this.url = options.url;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Input rejected by the SDK before any request was sent (no quota spent). */
export class ValidationError extends CargoimgError {}

/** 400: the API rejected a parameter (e.g. invalid color or format). */
export class BadRequestError extends CargoimgError {}

/** 401: missing, invalid or revoked API key. */
export class AuthenticationError extends CargoimgError {}

/** 403: organization disabled, no active contract, or category/format not in the contract. */
export class PermissionError extends CargoimgError {}

/** 404: unknown make/model/year/variant/view, or the view is not published. */
export class NotFoundError extends CargoimgError {}

/** 429 `rate_limited`: per minute limit hit. Retried automatically. */
export class RateLimitError extends CargoimgError {}

/** 429 `quota_exceeded`: monthly quota exhausted. Never retried. */
export class QuotaExceededError extends CargoimgError {}

/** Any other non 2xx response. */
export class APIError extends CargoimgError {}

/** No response: network failure, timeout or abort. */
export class APIConnectionError extends CargoimgError {
  declare readonly code: ConnectionErrorCode;
}

/** @internal */
export function errorFromResponse(status: number, body: unknown, url: string): CargoimgError {
  const record = body && typeof body === "object" ? (body as Record<string, unknown>) : undefined;
  const code = typeof record?.error === "string" ? record.error : undefined;
  const message =
    (typeof record?.message === "string" ? record.message : undefined) ??
    code ??
    `cargoimg API request failed with status ${status}`;
  const options: CargoimgErrorOptions = { status, code: code ?? String(status), body, url };

  if (status === 429) {
    return code === "quota_exceeded"
      ? new QuotaExceededError(message, options)
      : new RateLimitError(message, options);
  }
  switch (status) {
    case 400:
      return new BadRequestError(message, options);
    case 401:
      return new AuthenticationError(message, options);
    case 403:
      return new PermissionError(message, options);
    case 404:
      return new NotFoundError(message, options);
    default:
      return new APIError(message, options);
  }
}
