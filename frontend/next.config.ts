import type { NextConfig } from "next";

const explicitBackend = process.env.BACKEND_INTERNAL_URL || "";
const isDev = process.env.NODE_ENV === "development";
const backendOrigin = explicitBackend || (isDev ? "http://127.0.0.1:8000" : "");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  env: {
    NEXT_PUBLIC_HAS_BACKEND: backendOrigin ? "true" : "false",
  },
  async rewrites() {
    if (!backendOrigin) return [];
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backendOrigin}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
