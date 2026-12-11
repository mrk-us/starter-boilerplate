import type { NextConfig } from "next";

const nextConfig = {
  agentRules: false,
  reactCompiler: true,
  transpilePackages: ["@repo/ui"],
} satisfies NextConfig;

export default nextConfig;
