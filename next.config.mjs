import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/**
 * Reads the package version. Falls back to "dev" if package.json cannot be read.
 */
function readAppVersion() {
  try {
    const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    return pkg.version || 'dev';
  } catch {
    return 'dev';
  }
}

/**
 * Returns a short commit sha for the build. Prefers the CI/hosting provider's
 * sha, then `git rev-parse`, and falls back to "dev" when neither is available.
 */
function readCommitSha() {
  const fromEnv = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
  if (fromEnv) return fromEnv.slice(0, 7);
  try {
    const sha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    return sha || 'dev';
  } catch {
    return 'dev';
  }
}

function originFromUrl(value, fallback) {
  try {
    return new URL(value || fallback).origin;
  } catch {
    return null;
  }
}

function buildReportOnlyContentSecurityPolicy() {
  const appOrigin = originFromUrl(process.env.NEXT_PUBLIC_SITE_URL, "http://localhost:3000");
  const rpcOrigin = originFromUrl(
    process.env.NEXT_PUBLIC_SOROBAN_RPC_URL,
    "https://soroban-testnet.stellar.org"
  );
  const apiOrigin = originFromUrl(process.env.NEXT_PUBLIC_API_BASE_URL, "");
  const connectSources = ["'self'", rpcOrigin, apiOrigin].filter(Boolean);
  const selfSources = ["'self'", appOrigin].filter(Boolean);
  const uniqueSelfSources = [...new Set(selfSources)];

  return [
    "default-src " + uniqueSelfSources.join(" "),
    "base-uri " + uniqueSelfSources.join(" "),
    "object-src 'none'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "script-src " + uniqueSelfSources.join(" ") + " 'unsafe-inline' 'unsafe-eval'",
    "style-src " + uniqueSelfSources.join(" ") + " 'unsafe-inline'",
    "img-src " + uniqueSelfSources.join(" ") + " data: blob:",
    "font-src " + uniqueSelfSources.join(" "),
    "connect-src " + [...new Set([...connectSources, appOrigin].filter(Boolean))].join(" "),
    "worker-src " + uniqueSelfSources.join(" ") + " blob:",
    "manifest-src " + uniqueSelfSources.join(" "),
  ].join("; ");
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Produces a self-contained `standalone` output that bundles only the
  // server files needed to run, used by the Dockerfile for production images.
  output: "standalone",
  env: {
    NEXT_PUBLIC_APP_VERSION: readAppVersion(),
    NEXT_PUBLIC_APP_COMMIT: readCommitSha(),
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          {
            key: "Content-Security-Policy-Report-Only",
            value: buildReportOnlyContentSecurityPolicy(),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
