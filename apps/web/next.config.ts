import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  output: "standalone",
  async rewrites() {
    const api = process.env.HOOKD_API_ORIGIN;
    return api ? [{ source: "/api/:path*", destination: api.replace(/\\/$/, "") + "/api/v1/:path*" }] : [];
  }
};
export default nextConfig;
