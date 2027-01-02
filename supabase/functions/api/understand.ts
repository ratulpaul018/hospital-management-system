/** Helps the rule-based assistant read misspelt and Banglish words. Used only to choose what to do, never for the safety check. */
const SPELLINGS: [RegExp, string][] = [
  [/\b(daktar|dakter|doktor|dactor|docter|docor)\b/g, "doctor"],
  [/\b(haspatal|hashpatal|hasptal|hospatal)\b/g, "hospital"],
  [/\b(batil|baatil)\b/g, "cancel"],
  [/\b(motamot)\b/g, "feedback"],
  [/\b(jogajog|jogayog)\b/g, "contact"],
];
const KNOWN = ["appointment", "hospital", "directory", "feedback", "settings", "schedule", "cancel", "doctor", "booking"];

/** True when one letter was added, dropped, changed or swapped, or two for long words. */
function near(a: string, b: string): boolean {
  const limit = b.length >= 9 ? 2 : 1;
  if (Math.abs(a.length - b.length) > limit) return false;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length] <= limit;
}

export function tidy(text: string): string {
  const spelt = SPELLINGS.reduce((t, [from, to]) => t.replace(from, to), text.toLowerCase().normalize("NFC"));
  // Short words are left alone: too many real words are one letter apart.
  return spelt.replace(/[a-z]{6,}/g, (w) => KNOWN.find((k) => w === k || w === `${k}s`) ? w : KNOWN.find((k) => near(w, k)) ?? w);
}
