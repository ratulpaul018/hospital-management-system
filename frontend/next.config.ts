// Netlify has no Caddy proxy in front, so the security headers are added here when building on Netlify.
const csp = `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ${process.env.SUPABASE_URL ?? ""}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`;

const config = {
  output: "standalone" as const,
  poweredByHeader: false,
  async headers() {
    if (process.env.NETLIFY !== "true") return [];
    return [{ source: "/:path*", headers: [
      { key: "Content-Security-Policy", value: csp },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
    ] }];
  },
};
export default config;
