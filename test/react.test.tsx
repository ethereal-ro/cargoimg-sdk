// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { Cargoimg } from "../src/client.js";
import { CargoimgProvider, VehicleImage, useMakes, useModels, useSearch, useVehicleImage } from "../src/react/index.js";
import { imageBody, mockFetch } from "./helpers.js";

afterEach(cleanup);

function wrapper(fetch: ReturnType<typeof mockFetch>) {
  const client = new Cargoimg({ proxy: true, baseUrl: "/api/cargoimg", fetch });
  return ({ children }: { children: ReactNode }) => <CargoimgProvider client={client}>{children}</CargoimgProvider>;
}

describe("react hooks", () => {
  it("talks to the proxy without an api key", async () => {
    const fetch = mockFetch(() => ({ body: { makes: [{ id: "1", slug: "daf", name: "DAF" }] } }));
    const { result } = renderHook(() => useMakes(), { wrapper: wrapper(fetch) });
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(fetch.mock.calls[0]![0]).toBe("/api/cargoimg/makes");
    expect(fetch.mock.calls[0]![1]!.headers!["x-api-key"]).toBeUndefined();
  });

  it("skips dependent queries with null", async () => {
    const fetch = mockFetch(() => ({ body: { models: [] } }));
    const { result } = renderHook(() => useModels(null), { wrapper: wrapper(fetch) });
    expect(result.current.status).toBe("idle");
    expect(result.current.isLoading).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("useVehicleImage reports validation errors without a request", () => {
    const fetch = mockFetch(() => ({ body: imageBody() }));
    const { result } = renderHook(
      () => useVehicleImage({ make: "daf", model: "xf", year: 2022, view: "front", color: "nope" }),
      { wrapper: wrapper(fetch) },
    );
    expect(result.current.error?.name).toBe("ValidationError");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("dedupes identical images across components", async () => {
    const fetch = mockFetch(() => ({ body: imageBody() }));
    const Wrapper = wrapper(fetch);
    render(
      <Wrapper>
        <VehicleImage make="daf" model="xf" year={2022} view="front" color="red" alt="a" />
        <VehicleImage make="DAF" model="XF" year="2022" view="front" color="Red" alt="b" />
      </Wrapper>,
    );
    await waitFor(() => expect(screen.getAllByRole("img")).toHaveLength(2));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(screen.getByAltText("a").getAttribute("src")).toMatch(/\/i\//);
  });

  it("renders the fallback on error", async () => {
    const fetch = mockFetch(() => ({ status: 404, body: { error: "not_found", message: "View not published: rear" } }));
    const Wrapper = wrapper(fetch);
    render(
      <Wrapper>
        <VehicleImage make="daf" model="xf" year={2022} view="rear" alt="x" fallback={(e) => <p>{e.message}</p>} />
      </Wrapper>,
    );
    await screen.findByText("View not published: rear");
  });

  it("debounces search", async () => {
    vi.useFakeTimers();
    try {
      const fetch = mockFetch(() => ({ body: { results: [] } }));
      const { rerender } = renderHook(({ q }) => useSearch(q, { debounce: 100 }), {
        wrapper: wrapper(fetch),
        initialProps: { q: "d" },
      });
      rerender({ q: "da" });
      rerender({ q: "daf" });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(150);
      });
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch.mock.calls[0]![0]).toBe("/api/cargoimg/search?q=daf");
    } finally {
      vi.useRealTimers();
    }
  });
});
