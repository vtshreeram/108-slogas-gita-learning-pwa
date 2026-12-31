import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

// Loader path from orchids-visual-edits - use direct resolve to get the actual file
const loaderPath = require.resolve('orchids-visual-edits/loader.js');

const audioOrigin = (() => { try { return new URL(process.env.NEXT_PUBLIC_CHAPTER_AUDIO_BASE ?? "").origin; } catch { return ""; } })();
// 'unsafe-eval' is only needed by the dev server (React refresh); production does not allow it.
const scriptEval = process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'";
// Preview deployments load the Vercel toolbar (comments, feedback); production does not.
const preview = process.env.VERCEL_ENV === "preview" ? " https://vercel.live" : "";
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${scriptEval} https://apis.google.com${preview}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.googleusercontent.com",
  "font-src 'self' data:",
  `media-src 'self' blob: ${audioOrigin}`.trim(),
  `connect-src 'self' ${audioOrigin} https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebaseapp.com https://apis.google.com${preview}`.replace(/\s+/g, " "),
  `frame-src https://*.firebaseapp.com https://accounts.google.com${preview}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// The full policy is enforced: every screen, playback and the Google sign-in popup run clean under it.
// Emergency switch: build with CSP_REPORT_ONLY=1 to enforce only the small core again (clickjacking, plugins,
// <base>, form targets) and log the rest in the console, without a code change.
const CSP_CORE = ["object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"].join("; ");
const REPORT_ONLY = process.env.CSP_REPORT_ONLY === "1";

const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  outputFileTracingIncludes: {
    "/api/chapters/*": ["./src/data/gita/*.json"],
  },
  turbopack: {
    rules: {
      "*.{jsx,tsx}": {
        loaders: [loaderPath]
      }
    }
  },
  // Security headers to prevent common attacks
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        {
          key: "X-Content-Type-Options",
          value: "nosniff"
        },
        {
          key: "X-Frame-Options",
          value: "DENY"
        },
        {
          key: "Referrer-Policy",
          value: "strict-origin-when-cross-origin"
        },
        {
          key: "Permissions-Policy",
          value: "geolocation=(), microphone=(), camera=()"
        },
        // Next.js hydration and next-themes need inline scripts ('unsafe-inline').
        { key: "Content-Security-Policy", value: REPORT_ONLY ? CSP_CORE : CSP },
        ...(REPORT_ONLY ? [{ key: "Content-Security-Policy-Report-Only", value: CSP }] : []),
      ],
    },
  ],
} as NextConfig;

const configForPhase = (phase: string): NextConfig => ({
  ...nextConfig,
  // Locally, a production build must not overwrite a running Turbopack dev server, so it uses its
  // own folder. Vercel (which sets VERCEL=1) expects the default ".next" output directory.
  distDir: phase === PHASE_DEVELOPMENT_SERVER || process.env.VERCEL ? ".next" : ".next-build",
});

export default configForPhase;
