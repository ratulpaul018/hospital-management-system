/** Independent clinical safety layer. Runs before any language model; the model cannot cancel it. */
import { ADVICE, BOOKING as BOOKING_WORDS, CLINICAL, EMERGENCY, INJECTION, NO } from "./safety_rules.ts";

const WORD = "\\p{L}\\p{N}_";
/** JavaScript's own \w, \d and \b only know English letters. This makes them work for Bangla as well. */
export function pattern(source: string, flags = "iu"): RegExp {
  let out = "", inClass = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === "\\") {
      const next = source[++i];
      if (next === "w") out += inClass ? WORD : `[${WORD}]`;
      else if (next === "W") out += `[^${WORD}]`;
      else if (next === "d") out += "\\p{Nd}";
      else if (next === "b") out += `(?:(?<=[${WORD}])(?![${WORD}])|(?<![${WORD}])(?=[${WORD}]))`;
      else out += "\\" + next;
      continue;
    }
    if (ch === "[") inClass = true;
    else if (ch === "]") inClass = false;
    out += ch;
  }
  return new RegExp(out, flags);
}

/** One spelling for characters that keyboards produce in two ways, such as Bangla য় and curly quotes. */
const norm = (text: string) => text.normalize("NFC").replace(/[’‘]/g, "'").replace(/\s+/g, " ");
const compile = (rules: Record<string, string>) => Object.entries(rules).map(([name, p]) => [name, pattern(norm(p))] as const);
const emergency = compile(EMERGENCY), clinical = compile(CLINICAL);
const booking = pattern(norm(BOOKING_WORDS)), injection = pattern(INJECTION), no = pattern(norm(NO)), advice = pattern(norm(ADVICE));
export const BOOKING = BOOKING_WORDS;

export type Verdict = { level: "none" | "clinical" | "emergency"; matched: string[]; detected_by: "rules" | "model"; injection: boolean };
export const verdict = (level: Verdict["level"], matched: string[], detected_by: Verdict["detected_by"] = "rules", injection = false): Verdict => ({ level, matched, detected_by, injection });

export function check(text: string): Verdict {
  const t = norm(text), injected = injection.test(t);
  const red = emergency.filter(([, p]) => p.test(t)).map(([name]) => name);
  if (red.length) return verdict("emergency", red, "rules", injected);
  let hits = clinical.filter(([, p]) => p.test(t)).map(([name]) => name);
  // "I want an appointment for itching" is a booking. A question about medicine or results never is.
  if (hits.length === 1 && hits[0] === "symptom_report" && booking.test(t)) hits = [];
  return verdict(hits.length ? "clinical" : "none", hits, "rules", injected);
}

const PLAIN_NO = ["না", "নাই", "নেই", "জি না", "না নেই", "না, নেই"];
export function clearNo(text: string): boolean {
  const t = norm(text).trim();
  return no.test(t) || PLAIN_NO.includes(t.replace(/[।.! ]+$/, ""));
}

export const unsafeOutput = (text: string): boolean => advice.test(norm(text));
