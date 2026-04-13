import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.tsx"],
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  clean: true,
  target: "es2020",
  external: ["react", "react-dom"],
  banner: {
    // "use client" is required for Next.js App Router — anything using
    // hooks or window-level state must be a client component.
    js: '"use client";',
  },
});
