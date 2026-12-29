/** Loads SYNTHETIC demo data into the local trial. Every person here is invented.
 *
 *   npx deno run -A --env-file=supabase/functions/.env --config supabase/functions/api/deno.json supabase/demo/seed.ts
 *
 * Refuses to run unless APP_ENV=demo and the database is on this computer. */
const LOCAL = "http://127.0.0.1:54321";
if (Deno.env.get("APP_ENV") !== "demo" || (Deno.env.get("DEMO_PASSWORD") ?? "").length < 10) {
  console.error("Demo data loads only when APP_ENV=demo and DEMO_PASSWORD is set.");
  Deno.exit(1);
}
const status = await new Deno.Command("node", { args: ["node_modules/supabase/dist/supabase.js", "status", "-o", "json"], stderr: "null" }).output();
const { SECRET_KEY, PUBLISHABLE_KEY } = JSON.parse(new TextDecoder().decode(status.stdout)) as Record<string, string>;
await Deno.writeTextFile("frontend/.env.local", `NEXT_PUBLIC_SUPABASE_URL=${LOCAL}\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${PUBLISHABLE_KEY}\n`); // read by the website
Deno.env.set("SUPABASE_URL", LOCAL);
Deno.env.set("SUPABASE_DB_URL", "postgresql://postgres:postgres@127.0.0.1:54322/postgres");

const { one, sql, transaction } = await import("../functions/api/db.ts");
const { enc, encBytes, encJson } = await import("../functions/api/crypto.ts");
const { indexDocument } = await import("../functions/api/rag.ts");
const { addDays, clinicDay } = await import("../functions/api/scheduling.ts");

const HOSPITAL = "de400000-0000-4000-8000-000000000001", SECOND = "de400000-0000-4000-8000-000000000002";
const STAFF = [["admin", "Admin", "admin"], ["reception", "Nadia Islam", "receptionist"], ["nurse", "Rina Das", "nurse"], ["auditor", "Kamal Uddin", "auditor"],
  ["manager", "Farhana Karim", "receptionist"], ["manager2", "Sabbir Hossain", "receptionist"], ["reception2", "Mitu Saha", "receptionist"], ["nurse2", "Shila Roy", "nurse"],
  ["dr.hasan", "Dr. Tanvir Hasan", "doctor"], ["dr.rahman", "Dr. Ayesha Rahman", "doctor"], ["dr.mahmud", "Dr. S. Mahmud", "doctor"]];
const PATIENTS = [["sara", "Sara Khan", "1994-03-12", "female"], ["ahmed", "Mohammad Ahmed", "1981-07-02", "male"],
  ["fatima", "Fatima Akter", "1990-11-23", "female"], ["rafi", "Rafi Hasan", "2001-01-15", "male"]];
const DOCTORS: [string | null, string, string, string, string, number][] = [
  ["dr.rahman", "Dr. Ayesha Rahman", "Dermatologist", "Dermatology", "MBBS, DDV", 1200],
  ["dr.hasan", "Dr. Tanvir Hasan", "General Physician", "General medicine", "MBBS, FCPS (Medicine)", 800],
  ["dr.mahmud", "Dr. S. Mahmud", "Cardiologist", "Cardiology", "MBBS, MD (Cardiology)", 1500],
  [null, "Dr. Nusrat Jahan", "Gynecologist", "Gynecology", "MBBS, FCPS (Gynae)", 1200],
  [null, "Dr. Imran Kabir", "Pediatrician", "Pediatrics", "MBBS, DCH", 900]];
const SERVICES: [string, string, number | null][] = [["Skin consultation", "চর্মরোগ পরামর্শ", 1200], ["Acne care session", "ব্রণ কেয়ার সেশন", 2500], ["Mole check", "তিল পরীক্ষা", 1500],
  ["ECG", "ইসিজি", 600], ["Laser hair reduction (per session)", "লেজার হেয়ার রিডাকশন (প্রতি সেশন)", null]];
const KB = [
  ["clinic_info", "Opening hours and location", `The clinic is open Saturday to Thursday from 9:00 AM to 8:00 PM. The clinic is closed on Friday and on government holidays.
The clinic is located at House 12, Road 5, Dhanmondi, Dhaka (demo address). Parking is available in the basement of the building.
ক্লিনিক শনিবার থেকে বৃহস্পতিবার সকাল ৯টা থেকে রাত ৮টা পর্যন্ত খোলা থাকে। শুক্রবার ও সরকারি ছুটির দিনে ক্লিনিক বন্ধ থাকে।
ক্লিনিকের ঠিকানা: বাড়ি ১২, রোড ৫, ধানমন্ডি, ঢাকা (ডেমো ঠিকানা)। ভবনের বেসমেন্টে গাড়ি পার্কিং আছে।`],
  ["clinic_info", "Preparing for your visit", `Please arrive 15 minutes before your appointment time. Bring your national ID or birth certificate, previous prescriptions and recent test reports.
For a skin consultation, please come without makeup or cream on the area to be examined.
Children under 18 must come with a parent or guardian.
অ্যাপয়েন্টমেন্টের ১৫ মিনিট আগে আসুন। জাতীয় পরিচয়পত্র বা জন্মসনদ, আগের প্রেসক্রিপশন ও সাম্প্রতিক টেস্ট রিপোর্ট সাথে আনুন।
১৮ বছরের কম বয়সীদের সাথে অভিভাবক থাকতে হবে।`],
  ["clinic_info", "Cancellation and payment policy", `You can cancel or move an appointment free of charge up to 2 hours before the visit. Use the website or call the front desk.
The clinic accepts cash, cards, bKash and Nagad. Payment is made at the front desk on the day of the visit.
Refunds for unused prepaid sessions are processed within 7 working days.
ভিজিটের ২ ঘণ্টা আগে পর্যন্ত বিনা খরচে অ্যাপয়েন্টমেন্ট বাতিল বা পরিবর্তন করা যায়।
ক্লিনিকে নগদ, কার্ড, বিকাশ ও নগদ অ্যাপে পেমেন্ট করা যায়। পেমেন্ট ভিজিটের দিন ফ্রন্ট ডেস্কে করতে হয়।`],
  ["clinical_approved", "Escalation instructions for staff", `Every clinical case must be acknowledged by a doctor or nurse. Emergency cases: call the patient at once and confirm that they have contacted emergency services.
Urgent cases: review the summary, call the patient within the response time and record the outcome before resolving the case. (Demo text: replace with wording signed off by the medical lead.)`],
  ["internal", "Front desk handbook", `Verify identity with a photo ID before marking a patient as verified. Never read out clinical information over the phone.
When a doctor takes leave, add time off in Clinic setup first, then call every patient whose appointment must be moved.`],
];

async function authUser(email: string, name: string): Promise<string> {
  const r = await fetch(`${LOCAL}/auth/v1/admin/users`, {
    method: "POST", headers: { apikey: SECRET_KEY, Authorization: `Bearer ${SECRET_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: Deno.env.get("DEMO_PASSWORD"), email_confirm: true, user_metadata: { full_name: name } }),
  });
  if (!r.ok) throw new Error(`could not create ${email}: ${await r.text()}`);
  return (await r.json()).id;
}

function pdf(text: string): Uint8Array<ArrayBuffer> {
  const body = `BT /F1 14 Tf 60 760 Td (${text}) Tj ET`;
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let out = "%PDF-1.4\n";
  const at = objects.map((o, i) => { const start = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return start; });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${at.map((p) => `${String(p).padStart(10, "0")} 00000 n \n`).join("")}trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(out);
}

let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)];
const at = (day: string, hour: number, minute = 0) => new Date(`${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+06:00`);
const isFriday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() === 5;

if (await one(sql`select 1 from doctors limit 1`)) {
  console.log("Data is already present, nothing to do.");
  Deno.exit(0);
}
const ids: Record<string, string> = {};
for (const [key, name] of [...STAFF, ...PATIENTS]) ids[key] = await authUser(`${key}@demo.example.com`, name);

await transaction(async (tx) => {
  await tx`insert into private.admin_emails values ('admin@demo.example.com') on conflict do nothing`;
  for (const [key, name, role] of [...STAFF, ...PATIENTS.map(([k, n]) => [k, n, "patient"])]) {
    await tx`insert into users (id, email, full_name, role) values (${ids[key]}, ${`${key}@demo.example.com`}, ${name}, ${role})`;
  }
  const doctors: Record<string, string> = {};
  for (const [key, name, title, specialty, qualifications, fee] of DOCTORS) {
    const id = doctors[name] = (await one(tx`insert into doctors (user_id, full_name, title, specialty_id, qualifications, bio, licence_number, licence_country, licence_checked_at)
      values (${key && ids[key]}, ${name}, ${title}, (select id from specialties where name = ${specialty}), ${qualifications}, ${`${name} is a synthetic demo profile.`}, ${`DEMO-${name}`}, 'BD', now()) returning id`)).id;
    await tx`insert into doctor_hospitals (doctor_id, hospital_id, fee) values (${id}, ${HOSPITAL}, ${fee})`;
    for (const weekday of [0, 1, 2, 3, 5, 6]) { // closed on Friday
      for (const [from, to] of [["09:00", "13:00"], ["14:00", "17:00"]]) await tx`insert into doctor_schedules (doctor_id, hospital_id, weekday, start_time, end_time) values (${id}, ${HOSPITAL}, ${weekday}, ${from}, ${to})`;
    }
  }
  // Two more demo hospitals with their own doctors, and the staff and managers of the first two.
  await tx.unsafe(await Deno.readTextFile("supabase/demo/load-demo-hospitals.sql"));
  await tx`update hospitals set closed_days = '{4}', verified_at = now() where id = ${HOSPITAL}`;
  for (const [key, hospital, manager] of [["reception", HOSPITAL, false], ["nurse", HOSPITAL, false], ["manager", HOSPITAL, true],
    ["manager2", SECOND, true], ["reception2", SECOND, false], ["nurse2", SECOND, false]] as const) {
    await tx`insert into hospital_members (user_id, hospital_id, is_manager) values (${ids[key]}, ${hospital}, ${manager})`;
  }
  for (const [name, bn, price] of SERVICES) await tx`insert into services (name, name_bn, price_bdt) values (${name}, ${bn}, ${price})`;

  const patients: string[] = [];
  for (const [i, [key, name, dob, sex]] of PATIENTS.entries()) {
    const verified = key !== "rafi";
    const id = (await one(tx`insert into patients (user_id, full_name, date_of_birth, sex, phone, email, identity_verified_at, identity_method, registered_hospital_id)
      values (${ids[key]}, ${name}, ${dob}, ${sex}, ${`+88017000000${String(i).padStart(2, "0")}`}, ${`${key}@demo.example.com`}, ${verified ? new Date() : null}, ${verified ? "demo" : null}, ${HOSPITAL}) returning id`)).id;
    patients.push(id);
    for (const kind of ["privacy", "ai_processing", "messaging"]) await tx`insert into consents (patient_id, kind, granted, policy_version) values (${id}, ${kind}, true, 'demo')`;
  }

  // Six months of past visits, then today and the coming days.
  const serial: Record<string, number> = {};
  const visit = (patient: string, doctor: string, when: Date, status: string, kind = "Consultation") => {
    const key = `${doctor}${clinicDay(when)}`;
    serial[key] = (serial[key] ?? 0) + 1;
    return one(tx`insert into appointments (hospital_id, patient_id, doctor_id, starts_at, ends_at, status, visit_type, serial_no)
      values (${HOSPITAL}, ${patient}, ${doctor}, ${when}, ${new Date(when.getTime() + 1_200_000)}, ${status}, ${kind}, ${serial[key]}) on conflict do nothing returning id, patient_id, doctor_id`);
  };
  const today = clinicDay();
  for (let back = 1; back < 175; back++) {
    const day = addDays(today, -back);
    if (isFriday(day)) continue;
    for (let i = pick([0, 1, 1, 2]) + Number(back < 80); i > 0; i--) {
      const status = random() < 0.08 ? "no_show" : "completed";
      const a = await visit(pick(patients), pick(Object.values(doctors)), at(day, pick([9, 10, 11, 12, 14, 15, 16]), pick([0, 20, 40])), status);
      if (a && status === "completed" && random() < 0.5) await tx`insert into reviews (appointment_id, doctor_id, rating) values (${a.id}, ${a.doctor_id}, ${pick([5, 5, 5, 4])})`;
    }
  }
  const hasan = doctors["Dr. Tanvir Hasan"], rahman = doctors["Dr. Ayesha Rahman"];
  for (const [i, hour, status, kind] of [[0, 10, "checked_in", "Consultation"], [1, 11, "confirmed", "Follow-up"], [2, 12, "confirmed", "Consultation"], [3, 14, "confirmed", "Review"]] as const) {
    await visit(patients[i], hasan, at(today, hour), status, kind);
  }
  await visit(patients[0], rahman, at(addDays(today, isFriday(addDays(today, 2)) ? 3 : 2), 10, 20), "confirmed");

  // One finished consultation with a signed prescription, for the records screens.
  const past = await visit(patients[0], hasan, at(addDays(today, isFriday(addDays(today, -200)) ? -201 : -200), 9), "completed");
  const consultation = await one(tx`insert into consultations (appointment_id, patient_id, doctor_id, notes_enc) values (${past.id}, ${patients[0]}, ${hasan}, ${await enc("Synthetic demo note.")}) returning id`);
  const prescription = { items: [{ medicine: "Demo medicine A", dose: "(demo)", frequency: "(demo)", duration: "(demo)", instructions: "Synthetic example, not medical advice" }], advice: "" };
  await tx`insert into prescriptions (consultation_id, patient_id, doctor_id, status, content_enc, signed_at, signed_by, content_sha256)
    values (${consultation.id}, ${patients[0]}, ${hasan}, 'signed', ${await encJson(prescription)}, now(), ${ids["dr.hasan"]}, 'demo')`;
  for (const [i, days] of [[0, 6], [1, 2]]) {
    await tx`insert into follow_ups (patient_id, doctor_id, due_date, note_enc) values (${patients[i]}, ${hasan}, ${addDays(today, days)}, ${await enc("Synthetic follow-up note.")})`;
  }
  for (const title of ["Lab summary", "Allergy panel"]) {
    const data = pdf(`${title} - synthetic demo report, not a real result`);
    await tx`insert into documents (hospital_id, patient_id, kind, title, filename, mime, size_bytes, content_enc, shared_with_patient, uploaded_by)
      values (${HOSPITAL}, ${patients[0]}, 'lab_report', ${title}, ${title.toLowerCase().replace(" ", "-") + ".pdf"}, 'application/pdf', ${data.length}, ${await encBytes(data)}, true, ${ids.nurse})`;
  }
  await tx`insert into messages (hospital_id, patient_id, sender_id, from_patient, body_enc) values (${HOSPITAL}, ${patients[1]}, ${ids.ahmed}, true, ${await enc("Can I bring my mother to the visit?")})`;
  await tx`update app_settings set value = value || ${tx.json({ address: "House 12, Road 5, Dhanmondi, Dhaka (demo)", phone: "+880 0000-000000 (demo)" })} where key = 'clinic'`;
  for (const [collection, title, text] of KB) {
    const id = (await one(tx`insert into kb_documents (collection, title, source_name, content, status, expires_at, created_by, approved_by, approved_at)
      values (${collection}, ${title}, 'demo seed', ${text}, 'approved', ${`${Number(today.slice(0, 4)) + 1}-12-31`}, ${ids.nurse}, ${ids["dr.hasan"]}, now()) returning id`)).id;
    await indexDocument(tx, id, title, text);
  }
});
await sql.end();
console.log("Demo data loaded. Accounts are <name>@demo.example.com; the password is DEMO_PASSWORD in supabase/functions/.env.");
