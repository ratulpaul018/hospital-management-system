/** One small interface over Claude and OpenAI. Returns schema-checked JSON or null.
 *
 * null always means "carry on without the model": callers must have a safe rule-based path. */
import { config } from "./config.ts";
import { pattern } from "./safety.ts";

const PHONE = pattern(String.raw`(?:\+?\d[\s-]?){8,}\d|[০-৯]{9,}`, "gu");
const EMAIL = pattern(String.raw`[\w.+-]+@[\w-]+\.[\w.]+`, "gu");

/** Hides emails, phone numbers and the person's own name before text leaves the clinic's system. */
export function mask(text: string, names: string[] = []): string {
  let out = text.replace(PHONE, "[number]").replace(EMAIL, "[email]");
  for (const name of names) {
    for (const part of [name, ...name.split(/\s+/)]) {
      if (part.length > 2) out = out.replace(new RegExp(part.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&"), "giu"), "[name]");
    }
  }
  return out;
}

export type Provider = "anthropic" | "openai" | "none";
export function provider(): Provider {
  if (config.aiProvider === "anthropic" && config.anthropicKey) return "anthropic";
  if (config.aiProvider === "openai" && config.openaiKey && config.openaiModel) return "openai";
  return "none";
}

type Schema = Record<string, unknown> & { required: string[] };

async function askClaude(system: string, user: string, schema: Schema): Promise<string | null> {
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const client = new Anthropic({ apiKey: config.anthropicKey, timeout: 30_000, maxRetries: 1 });
  const r = await client.beta.messages.create({
    model: config.anthropicModel, max_tokens: 4000, system, messages: [{ role: "user", content: user }],
    output_config: { effort: "low", format: { type: "json_schema", schema } },
    // The server-side refusal fallback is not offered for Haiku.
    ...(config.anthropicModel.includes("haiku") ? {} : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }),
  });
  if (r.stop_reason !== "end_turn") {
    console.warn("no usable model output:", r.stop_reason);
    return null;
  }
  const last = r.content.findLast((b) => b.type === "text");
  return last?.type === "text" ? last.text : null;
}

async function openai() {
  const { default: OpenAI } = await import("openai");
  return new OpenAI({ apiKey: config.openaiKey, timeout: 30_000, maxRetries: 1 });
}

async function askOpenAi(system: string, user: string, schema: Schema): Promise<string | null> {
  const r = await (await openai()).chat.completions.create({
    model: config.openaiModel, messages: [{ role: "system", content: system }, { role: "user", content: user }],
    response_format: { type: "json_schema", json_schema: { name: "result", strict: true, schema } },
  });
  return r.choices[0]?.message.content ?? null;
}

export async function askJson<T>(system: string, user: string, schema: Schema): Promise<T | null> {
  const p = provider();
  if (p === "none") return null;
  try {
    const text = await (p === "anthropic" ? askClaude : askOpenAi)(system, user, schema);
    const data = text && JSON.parse(text);
    return data && typeof data === "object" && schema.required.every((k) => k in data) ? data as T : null;
  } catch (ex) {
    console.warn(`model call failed (${p}):`, (ex as Error).name);
    return null;
  }
}

export const embedModel = (): string | null => config.embeddingProvider === "openai" && config.openaiKey ? config.embeddingModel : null;

export async function embed(texts: string[]): Promise<number[][] | null> {
  const model = embedModel();
  if (!model || !texts.length) return null;
  try {
    const r = await (await openai()).embeddings.create({ model, input: texts, encoding_format: "float", dimensions: 768 });
    const vectors = r.data.map((d) => d.embedding);
    return vectors.every((v) => v.length === 768) ? vectors : null;
  } catch (ex) {
    console.warn("embedding failed:", (ex as Error).name);
    return null;
  }
}
