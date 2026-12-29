import { describe, expect, it } from "vitest";
import { Cargoimg } from "../src/client.js";
import { classifyProxyPath, createRouteHandler } from "../src/next/handler.js";
import { BASE, imageBody, mockFetch } from "./helpers.js";

function ctx(path?: string[]) {
  return { params: Promise.resolve({ path }) };
}

function setup(options: Parameters<typeof createRouteHandler>[0] = {}) {
  const fetch = mockFetch((url) => {
    if (url.pathname === "/v1/makes") return { body: { makes: [{ id: "1", slug: "daf", name: "DAF" }] } };
    if (url.pathname.startsWith("/v1/makes/daf/models/xf/2022/")) return { body: imageBody() };
    if (url.pathname === "/v1/me") return { body: { organization_id: "org" } };
    if (url.pathname === "/v1/makes/nope/models") return { status: 404, body: { error: "not_found", message: "Unknown make: nope" } };
    return { status: 401, body: { error: "unauthorized", message: "Invalid API key" } };
  });
  const client = new Cargoimg({ apiKey: "cimg_live_x", baseUrl: BASE, fetch });
  const { GET } = createRouteHandler({ client, ...options });
  return { GET, fetch };
}

const req = (path: string, init?: RequestInit) => new Request(`http://app.test/api/cargoimg${path}`, init);

describe("classifyProxyPath", () => {
  it("mirrors /v1 routing", () => {
    expect(classifyProxyPath([])).toMatchObject({ kind: "status" });
    expect(classifyProxyPath(["makes"])).toMatchObject({ kind: "makes", path: "/makes" });
    expect(classifyProxyPath(["makes", "DAF"])).toMatchObject({ kind: "models", path: "/makes/daf/models" });
    expect(classifyProxyPath(["makes", "daf", "xf"])).toMatchObject({ kind: "years", path: "/makes/daf/models/xf" });
    expect(classifyProxyPath(["makes", "daf", "models", "xf", "2022"])).toMatchObject({ kind: "vehicles" });
    expect(classifyProxyPath(["makes", "daf", "models", "xf", "2022", "6x2"])).toMatchObject({ kind: "vehicleViews" });
    expect(classifyProxyPath(["makes", "daf", "models", "xf", "2022", "front"])).toMatchObject({ kind: "image" });
    expect(classifyProxyPath(["makes", "daf", "models", "xf", "2022", "6x2", "rear"])).toMatchObject({
      kind: "image",
      path: "/makes/daf/models/xf/2022/6x2/rear",
    });
    expect(classifyProxyPath(["makes", "daf", "models", "xf", "2022", "6x2", "nope"])).toBeNull();
    expect(classifyProxyPath(["admin"])).toBeNull();
  });

  it("sanitizes the query (unknown params can't bust caches)", () => {
    const route = classifyProxyPath(
      ["makes", "daf", "models", "xf", "2022", "front"],
      new URLSearchParams("color=Red&width=1200&shadow=0&cachebust=123"),
    );
    expect(route?.query).toEqual({ color: "red", width: 1200, shadow: "false" });
  });
});

describe("createRouteHandler", () => {
  it("proxies catalog calls with the server key and cache headers", async () => {
    const { GET, fetch } = setup();
    const res = await GET(req("/makes"), ctx(["makes"]));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toMatch(/s-maxage/);
    expect(await res.json()).toEqual({ makes: [{ id: "1", slug: "daf", name: "DAF" }] });
    expect(fetch.mock.calls[0]![1]!.headers!["x-api-key"]).toBe("cimg_live_x");
  });

  it("serves image requests and shares the cache across visitors", async () => {
    const { GET, fetch } = setup();
    const path = ["makes", "daf", "models", "xf", "2022", "front"];
    const [a, b] = await Promise.all([GET(req("/x?color=red"), ctx(path)), GET(req("/x?color=RED&utm=1"), ctx(path))]);
    expect(a.status).toBe(200);
    expect((await b.json()).image_url).toMatch(/\/i\//);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("works without framework params using basePath", async () => {
    const { GET } = setup();
    const res = await GET(req("/makes"));
    expect(res.status).toBe(200);
  });

  it("blocks /me unless enabled", async () => {
    expect((await setup().GET(req("/me"), ctx(["me"]))).status).toBe(404);
    expect((await setup({ routes: { me: true } }).GET(req("/me"), ctx(["me"]))).status).toBe(200);
  });

  it("rejects invalid input with 400 without calling the API", async () => {
    const { GET, fetch } = setup();
    const res = await GET(req("/x?color=reddish"), ctx(["makes", "daf", "models", "xf", "2022", "front"]));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "bad_request" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("applies limits and the allow hook before spending quota", async () => {
    const { GET, fetch } = setup({
      limits: { maxWidth: 800, formats: ["webp"] },
      allow: (request) => request.headers.get("cookie")?.includes("session=") ?? false,
    });
    const path = ["makes", "daf", "models", "xf", "2022", "front"];
    expect((await GET(req("/x"), ctx(path))).status).toBe(403);
    expect((await GET(req("/x?format=png", { headers: { cookie: "session=1" } }), ctx(path))).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
    const ok = await GET(req("/x?width=2000", { headers: { cookie: "session=1" } }), ctx(path));
    expect(ok.status).toBe(200);
    expect(fetch.mock.calls[0]![0]).toContain("width=800");
  });

  it("forwards API errors but hides upstream auth problems from browsers", async () => {
    const { GET } = setup();
    const notFound = await GET(req("/makes/nope"), ctx(["makes", "nope"]));
    expect(notFound.status).toBe(404);
    expect(notFound.headers.get("cache-control")).toBe("no-store");
    const auth = await GET(req("/views"), ctx(["views"]));
    expect(auth.status).toBe(502);
    expect(await auth.json()).toMatchObject({ error: "upstream_auth" });
  });
});
