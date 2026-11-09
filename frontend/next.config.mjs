import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  eslint: { ignoreDuringBuilds: true },
  // Pin the workspace root to this directory. Without it Next walks up the tree
  // looking for a lockfile and can settle on an unrelated one further up
  // (~/Codes/package-lock.json), which changes what gets file-traced.
  outputFileTracingRoot: projectRoot,
};

export default nextConfig;
