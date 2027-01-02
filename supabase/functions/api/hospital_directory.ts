/** The public directory of hospitals and, where permission is recorded, their doctors. Information only. */
import type { Row, Tx } from "./db.ts";

export type Find = { q?: string; city?: string; specialty?: string };
export async function searchDirectory(tx: Tx, f: Find = {}): Promise<Row[]> {
  const hospitals = await tx`select id, name, city, address, phone, website, source_name, source_url, checked_on from directory_hospitals
    where is_active ${f.city ? tx`and city = ${f.city}` : tx``} order by city, name`;
  const doctors = await tx`select id, hospital_id, name, specialty, qualifications, chamber_times, phone, checked_on from directory_doctors
    where is_active ${f.specialty ? tx`and specialty = ${f.specialty}` : tx``} order by specialty, name`;
  const words = (f.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const has = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  return hospitals.map((h) => {
    const mine = doctors.filter((d) => d.hospital_id === h.id);
    const whole = has(`${h.name} ${h.city} ${h.address}`);
    return { ...h, doctors: whole ? mine : mine.filter((d) => has(`${d.name} ${d.specialty} ${h.name} ${h.city}`)), whole };
  }).filter((h) => h.whole && (!f.specialty || h.doctors.length) || h.doctors.length)
    .map(({ whole: _, ...h }) => h);
}
