import path from "node:path";
import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.join(__dirname, "../.."),
  async rewrites() {
    const api = process.env.HOOKD_API_ORIGIN;
    const origin = api ? (api.endsWith("/") ? api.slice(0, -1) : api) : "";
    return origin ? [{ source: "/api/:path*", destination: origin + "/api/v1/:path*" }] : [];
  }
};
export default nextConfig;
