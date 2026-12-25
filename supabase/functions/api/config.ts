/** Settings. SUPABASE_* values are provided by Supabase itself; the rest are Edge Function secrets (see .env.example). */
const get = (key: string, fallback = "") => Deno.env.get(key)?.trim() || fallback;

/** New API keys arrive as {"default": "sb_..."}; older projects only have the single legacy key. */
function apiKey(dictionary: string, legacy: string): string {
  try {
    const keys = JSON.parse(get(dictionary, "{}")) as Record<string, string>;
    return keys.default ?? Object.values(keys)[0] ?? get(legacy);
  } catch {
    return get(legacy);
  }
}

const supabaseUrl = get("SUPABASE_URL").replace(/\/+$/, "");

export const config = {
  appEnv: get("APP_ENV", "production"),
  /** Website addresses allowed to call the API, comma separated. The first one is used in invitation emails. */
  siteUrls: get("PUBLIC_URL", "http://localhost:3000").split(",").map((u) => u.trim().replace(/\/+$/, "")).filter(Boolean),
  timezone: get("CLINIC_TIMEZONE", "Asia/Dhaka"),
  policyVersion: "2026-12",
  databaseUrl: get("SUPABASE_DB_URL"),
  encryptionKey: get("DATA_ENCRYPTION_KEY"), // base64, 32 bytes

  authUrl: `${supabaseUrl}/auth/v1`,
  /** Only differs from authUrl when Supabase runs on your own computer. */
  authIssuer: get("AUTH_ISSUER", `${supabaseUrl}/auth/v1`),
  publishableKey: apiKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY"),
  secretKey: apiKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY"), // must never leave this function
  staffMfaRequired: get("STAFF_MFA_REQUIRED") === "true",

  aiProvider: get("AI_PROVIDER", "none"), // none | anthropic | openai
  anthropicKey: get("ANTHROPIC_API_KEY"),
  anthropicModel: get("ANTHROPIC_MODEL", "claude-opus-5-6"),
  openaiKey: get("OPENAI_API_KEY"),
  openaiModel: get("OPENAI_MODEL"),
  embeddingProvider: get("EMBEDDING_PROVIDER", "none"), // none | openai
  embeddingModel: get("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small"),

  n8nWebhookUrl: get("N8N_WEBHOOK_URL"),
  n8nSecret: get("N8N_SHARED_SECRET"),
  /** The n8n workflow has two addresses, which differ only in the last part. */
  videoWebhookUrl: get("N8N_WEBHOOK_URL").replace(/[^/]+$/, "hms-video-link"),
  videoEnabled: get("VIDEO_ENABLED") === "true" && !!get("N8N_WEBHOOK_URL"),
  smsEnabled: get("SMS_ENABLED") === "true",

  smtpHost: get("SMTP_HOST"),
  smtpPort: Number(get("SMTP_PORT", "465")), // Supabase blocks ports 25 and 587
  smtpUser: get("SMTP_USER"),
  smtpPassword: get("SMTP_PASSWORD"),
  smtpFrom: get("SMTP_FROM"),
};
