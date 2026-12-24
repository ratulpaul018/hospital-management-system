/** Application-level AES-256-GCM for clinical text and files: 12-byte nonce, then ciphertext with its tag. */
import { Buffer } from "node:buffer";
import { config } from "./config.ts";

let cached: Promise<CryptoKey> | undefined;
function key(): Promise<CryptoKey> {
  return cached ??= (() => {
    const raw = Buffer.from(config.encryptionKey, "base64");
    if (raw.length !== 32) throw new Error("DATA_ENCRYPTION_KEY must be 32 bytes, base64 encoded");
    return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  })();
}

export async function encBytes(data: Uint8Array<ArrayBuffer>): Promise<Buffer> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return Buffer.concat([iv, new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(), data))]);
}

export async function decBytes(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.subarray(0, 12) }, await key(), data.subarray(12)));
}

export const enc = async (text: string): Promise<string> => (await encBytes(new TextEncoder().encode(text))).toString("base64");
export const dec = async (text: string | null): Promise<string> =>
  text ? new TextDecoder().decode(await decBytes(Uint8Array.from(Buffer.from(text, "base64")))) : "";
export const encJson = (value: unknown): Promise<string> => enc(JSON.stringify(value));
export const decJson = async (text: string) => JSON.parse(await dec(text));
