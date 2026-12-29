import { describe, expect, it } from "vitest";
import { buildQuery, imageRequest, parseColor, slugify, vehiclePath } from "../src/params.js";
import { ValidationError } from "../src/errors.js";
import { decodeImageUrl, isImageUrlExpired } from "../src/url.js";
import { signedUrl } from "./helpers.js";

describe("parseColor (mirrors API lib/color.ts)", () => {
  it("defaults to white", () => {
    expect(parseColor(undefined)).toEqual({ hex: "#F5F5F5", name: "white" });
  });
  it("accepts names case-insensitively", () => {
    expect(parseColor(" Red ")).toEqual({ hex: "#C41E3A", name: "red" });
  });
  it("accepts 3/6 digit hex with or without #", () => {
    expect(parseColor("#c13")).toEqual({ hex: "#CC1133", name: null });
    expect(parseColor("c41e3a")).toEqual({ hex: "#C41E3A", name: null });
  });
  it("rejects garbage", () => {
    expect(parseColor("reddish")).toBeNull();
    expect(parseColor("#12345")).toBeNull();
  });
  it("does not treat inherited object keys as named colors", () => {
    expect(parseColor("constructor")).toBeNull();
    expect(parseColor("toString")).toBeNull();
  });
});

describe("slugify (mirrors API lib/slug.ts)", () => {
  it("matches server slugs and is idempotent", () => {
    expect(slugify("Mercedes-Benz")).toBe("mercedes_benz");
    expect(slugify("4x2 Tractor")).toBe("4x2_tractor");
    expect(slugify("Citroën")).toBe("citroen");
    expect(slugify(slugify("Mercedes-Benz"))).toBe("mercedes_benz");
  });
});

describe("vehiclePath", () => {
  it("builds canonical paths from names or slugs", () => {
    expect(vehiclePath({ make: "DAF", model: "XF", year: 2022 })).toBe("/makes/daf/models/xf/2022");
    expect(vehiclePath({ make: "Mercedes-Benz", model: "Actros", year: "2021", variant: "4x2 Tractor" })).toBe(
      "/makes/mercedes_benz/models/actros/2021/4x2_tractor",
    );
  });
  it("validates year", () => {
    expect(() => vehiclePath({ make: "daf", model: "xf", year: "20x2" })).toThrow(ValidationError);
  });
});

describe("imageRequest", () => {
  it("serializes options the way the API expects", () => {
    const { path, query } = imageRequest({
      make: "daf",
      model: "xf",
      year: 2022,
      view: "front_left",
      color: "#c41e3a",
      shadow: false,
      plate: "  AB-CD-123 ",
      format: "png",
      width: 1599.6,
    });
    expect(path).toBe("/makes/daf/models/xf/2022/front_left");
    expect(query).toEqual({ color: "C41E3A", shadow: "false", plate: "AB-CD-123", format: "png", width: 1600 });
    // No raw '#' ever reaches the URL.
    expect(buildQuery(query)).toBe("?color=C41E3A&format=png&plate=AB-CD-123&shadow=false&width=1600");
  });
  it("sends named colors by name and clamps width", () => {
    const { query } = imageRequest({ make: "daf", model: "xf", year: 2022, view: "rear", color: "RED", width: 99999 });
    expect(query).toEqual({ color: "red", width: 2400 });
  });
  it("rejects invalid input before any request", () => {
    const base = { make: "daf", model: "xf", year: 2022 } as const;
    expect(() => imageRequest({ ...base, view: "frontal" as never })).toThrow(/Invalid view/);
    expect(() => imageRequest({ ...base, view: "front", color: "reddish" })).toThrow(/Invalid color/);
    expect(() => imageRequest({ ...base, view: "front", format: "gif" as never })).toThrow(/Invalid format/);
    expect(() => imageRequest({ ...base, view: "front", width: Number.NaN })).toThrow(/width/);
  });
});

describe("signed URL helpers", () => {
  it("decodes the payload and reports expiry", () => {
    const exp = Math.floor(Date.now() / 1000) + 100;
    const url = signedUrl({ exp, view: "rear", rev: 1710000000000, mk: 1 });
    expect(decodeImageUrl(url)).toMatchObject({ exp, view: "rear", rev: 1710000000000, mk: 1 });
    expect(isImageUrlExpired(url)).toBe(false);
    expect(isImageUrlExpired(url, 200)).toBe(true);
    expect(decodeImageUrl("https://example.com/not-signed.png")).toBeNull();
  });
});
