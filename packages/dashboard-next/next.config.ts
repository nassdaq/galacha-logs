import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow images from any domain (session replay screenshots)
  images: {
    unoptimized: true,
  },
  // Transpile rrweb ESM packages through Next.js SWC to fix webpack module errors
  transpilePackages: [
    "@rrweb/replay",
    "@rrweb/types",
    "@rrweb/utils",
    "rrweb",
    "rrweb-snapshot",
  ],
};

export default nextConfig;
