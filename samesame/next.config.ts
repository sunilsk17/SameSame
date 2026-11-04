import type { NextConfig } from "next";

// Static export: the whole product runs in the browser, so any static host works.
// Set BASE_PATH (e.g. "/exploration") when serving from a sub-path such as GitHub Pages.
const basePath = process.env.BASE_PATH ?? "";

const nextConfig: NextConfig = {
  output: "export",
  basePath: basePath || undefined,
  trailingSlash: true,
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  reactStrictMode: true,
};

export default nextConfig;
