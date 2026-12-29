import { defineConfig } from "tsup";

const shared = {
  format: ["esm", "cjs"] as ("esm" | "cjs")[],
  dts: true,
  sourcemap: true,
  target: "es2022",
  // Subpath entries import the core as "cargoimg" so there is a single copy at runtime
  // (one error class identity, one cache).
  external: ["react", "react/jsx-runtime", "cargoimg"],
  outExtension({ format }: { format: string }) {
    return { js: format === "cjs" ? ".cjs" : ".js" };
  },
};

export default defineConfig([
  {
    ...shared,
    entry: { index: "src/index.ts" },
    clean: true,
  },
  {
    ...shared,
    entry: { "next/index": "src/next/index.ts" },
  },
  {
    ...shared,
    entry: { "react/index": "src/react/index.ts" },
    // Client components/hooks: keep the directive at the top of the bundle.
    banner: { js: '"use client";' },
  },
]);
