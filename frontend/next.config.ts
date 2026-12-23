import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD } from "next/constants";

const url = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, ""), key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

/** Stops the build, so Vercel keeps the previous version online instead of publishing a site that cannot work. */
function checkSettings() {
  if (!/^https?:\/\/[^/]+$/.test(url) || !key) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. See DEPLOYMENT_GUIDE.md.");
  // Older projects use a JWT as the public key; its role must be "anon".
  const role = key.startsWith("eyJ") ? JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role : "";
  if (key.startsWith("sb_secret_") || (role && role !== "anon")) throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY holds a SECRET key. Use the publishable key: this value is visible to every visitor.");
}

const csp = `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ${url}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`;

export default function config(phase: string): NextConfig {
  if (phase === PHASE_PRODUCTION_BUILD) checkSettings();
  return {
    poweredByHeader: false,
    async headers() {
      if (phase === PHASE_DEVELOPMENT_SERVER) return []; // development tools need looser rules
      return [{ source: "/:path*", headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
      ] }];
    },
  };
}
