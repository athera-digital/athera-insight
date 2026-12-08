import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Minimal runtime bundle in .next/standalone (Athera app contract).
  output: "standalone",
  poweredByHeader: false,
};

export default nextConfig;
