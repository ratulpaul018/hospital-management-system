/** "Adrita Paul", "dr Adrita Paul", "Dr. Dr. Adrita Paul" and a damaged "r. Adrita Paul" all become "Dr. Adrita Paul".
 * A capital initial such as "R. Karim" is part of the name and stays. */
export function drName(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  if (!n || /^(prof\b|ডা|অধ্যাপক)/i.test(n)) return n;
  let rest = n;
  for (let old = ""; old !== rest;) { old = rest; rest = rest.replace(/^(?:[Dd][Rr](?:\.|(?=\s))|[rd]\.|\.)\s*/, ""); }
  return rest ? `Dr. ${rest}` : n;
}
