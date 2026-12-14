import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: ["127.0.0.1"],
  // The default badge sits on the mobile tab bar.
  devIndicators: { position: "top-right" },
};

export default nextConfig;
