import type { NextConfig } from "next";

const API = process.env.API_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // The browser only ever talks to this origin; /api/* is proxied to FastAPI.
  // That way a phone on the same Wi-Fi can open http://<laptop-ip>:3000 and everything works.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/:path*` }];
  },
  compress: false, // keeps server-sent events streaming through the proxy
};

export default nextConfig;
