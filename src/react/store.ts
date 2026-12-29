import { CargoimgError } from "cargoimg";

export type QueryStatus = "idle" | "loading" | "success" | "error";

export interface QueryState<T> {
  status: QueryStatus;
  data: T | undefined;
  error: CargoimgError | undefined;
}

export const IDLE: QueryState<never> = Object.freeze({ status: "idle", data: undefined, error: undefined });

function toError(error: unknown): CargoimgError {
  if (error instanceof CargoimgError) return error;
  return new CargoimgError(error instanceof Error ? error.message : String(error), { cause: error });
}

/**
 * Minimal reactive query cache for `useSyncExternalStore`. One instance per
 * provider; holds immutable state objects so snapshots are referentially stable.
 */
export class QueryStore {
  #state = new Map<string, QueryState<unknown>>();
  #listeners = new Map<string, Set<() => void>>();
  #pending = new Map<string, Promise<unknown>>();

  get<T>(key: string): QueryState<T> | undefined {
    return this.#state.get(key) as QueryState<T> | undefined;
  }

  subscribe(key: string, listener: () => void): () => void {
    let set = this.#listeners.get(key);
    if (!set) this.#listeners.set(key, (set = new Set()));
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.#listeners.delete(key);
    };
  }

  /** Seed data without notifying (safe during render). */
  seed<T>(key: string, data: T): void {
    if (!this.#state.has(key)) this.#state.set(key, { status: "success", data, error: undefined });
  }

  set<T>(key: string, state: QueryState<T>): void {
    this.#state.set(key, state as QueryState<unknown>);
    this.#listeners.get(key)?.forEach((listener) => listener());
  }

  fetch<T>(key: string, fn: () => Promise<T>, options: { force?: boolean } = {}): Promise<T> {
    const pending = this.#pending.get(key);
    if (pending && !options.force) return pending as Promise<T>;

    const previous = this.get<T>(key);
    // Keep showing previous data while refreshing.
    this.set<T>(key, { status: "loading", data: previous?.data, error: undefined });

    const promise = fn().then(
      (data) => {
        if (this.#pending.get(key) === promise) {
          this.#pending.delete(key);
          this.set<T>(key, { status: "success", data, error: undefined });
        }
        return data;
      },
      (error: unknown) => {
        if (this.#pending.get(key) === promise) {
          this.#pending.delete(key);
          this.set<T>(key, { status: "error", data: previous?.data, error: toError(error) });
        }
        throw error;
      },
    );
    this.#pending.set(key, promise);
    return promise;
  }

  clear(): void {
    const keys = [...this.#state.keys()];
    this.#state.clear();
    this.#pending.clear();
    keys.forEach((key) => this.#listeners.get(key)?.forEach((l) => l()));
  }
}
