/** Bangladeshi mobile numbers only: 11 digits starting with 01. A leading +88 or 88,
 * spaces, dashes and Bangla digits are accepted and removed. The website has the same rules in frontend/lib/phone.ts. */
export const toDigits = (s: string) => s.replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6));
export const mobile = (s: string) => toDigits(s).replace(/[\s()-]/g, "").replace(/^(\+?88)(?=01)/, "");
export const isMobile = (s: string) => /^01\d{9}$/.test(mobile(s));
/** Empty, or a name with exactly one mobile number, such as "Rahim (brother) 01712345678". */
export function isContact(s: string): boolean {
  if (!s.trim()) return true;
  const numbers = toDigits(s).match(/\+?\d(?:[\d\s-]*\d)?/g) ?? [];
  return numbers.length === 1 && isMobile(numbers[0]);
}
