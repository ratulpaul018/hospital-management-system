"""Loads SYNTHETIC demo data. Refuses to run unless APP_ENV=demo. Every person here is invented."""
import os
import random
from datetime import date, datetime, timedelta, timezone

import httpx

from . import rag, scheduling
from .config import settings
from .crypto import enc, enc_bytes, enc_json
from .db import one, tx

STAFF = [("admin", "Admin", "admin"), ("reception", "Nadia Islam", "receptionist"), ("nurse", "Rina Das", "nurse"), ("auditor", "Kamal Uddin", "auditor"),
         ("dr.hasan", "Dr. Tanvir Hasan", "doctor"), ("dr.rahman", "Dr. Ayesha Rahman", "doctor"), ("dr.mahmud", "Dr. S. Mahmud", "doctor")]
PATIENTS = [("sara", "Sara Khan", "1994-03-12", "female"), ("ahmed", "Mohammad Ahmed", "1981-07-02", "male"),
            ("fatima", "Fatima Akter", "1990-11-23", "female"), ("rafi", "Rafi Hasan", "2001-01-15", "male")]
DOCTORS = [("dr.rahman", "Dr. Ayesha Rahman", "Dermatologist", "Dermatology", "MBBS, DDV", 1200), ("dr.hasan", "Dr. Tanvir Hasan", "General Physician", "General medicine", "MBBS, FCPS (Medicine)", 800),
           ("dr.mahmud", "Dr. S. Mahmud", "Cardiologist", "Cardiology", "MBBS, MD (Cardiology)", 1500), (None, "Dr. Nusrat Jahan", "Gynecologist", "Gynecology", "MBBS, FCPS (Gynae)", 1200),
           (None, "Dr. Imran Kabir", "Pediatrician", "Pediatrics", "MBBS, DCH", 900)]
SERVICES = [("Skin consultation", "চর্মরোগ পরামর্শ", 1200), ("Acne care session", "ব্রণ কেয়ার সেশন", 2500), ("Mole check", "তিল পরীক্ষা", 1500),
            ("ECG", "ইসিজি", 600), ("Laser hair reduction (per session)", "লেজার হেয়ার রিডাকশন (প্রতি সেশন)", None)]
KB = [
 ("clinic_info", "Opening hours and location", """The clinic is open Saturday to Thursday from 9:00 AM to 8:00 PM. The clinic is closed on Friday and on government holidays.
The clinic is located at House 12, Road 5, Dhanmondi, Dhaka (demo address). Parking is available in the basement of the building.
ক্লিনিক শনিবার থেকে বৃহস্পতিবার সকাল ৯টা থেকে রাত ৮টা পর্যন্ত খোলা থাকে। শুক্রবার ও সরকারি ছুটির দিনে ক্লিনিক বন্ধ থাকে।
ক্লিনিকের ঠিকানা: বাড়ি ১২, রোড ৫, ধানমন্ডি, ঢাকা (ডেমো ঠিকানা)। ভবনের বেসমেন্টে গাড়ি পার্কিং আছে।"""),
 ("clinic_info", "Preparing for your visit", """Please arrive 15 minutes before your appointment time. Bring your national ID or birth certificate, previous prescriptions and recent test reports.
For a skin consultation, please come without makeup or cream on the area to be examined.
Children under 18 must come with a parent or guardian.
অ্যাপয়েন্টমেন্টের ১৫ মিনিট আগে আসুন। জাতীয় পরিচয়পত্র বা জন্মসনদ, আগের প্রেসক্রিপশন ও সাম্প্রতিক টেস্ট রিপোর্ট সাথে আনুন।
১৮ বছরের কম বয়সীদের সাথে অভিভাবক থাকতে হবে।"""),
 ("clinic_info", "Cancellation and payment policy", """You can cancel or move an appointment free of charge up to 2 hours before the visit. Use the website or call the front desk.
The clinic accepts cash, cards, bKash and Nagad. Payment is made at the front desk on the day of the visit.
Refunds for unused prepaid sessions are processed within 7 working days.
ভিজিটের ২ ঘণ্টা আগে পর্যন্ত বিনা খরচে অ্যাপয়েন্টমেন্ট বাতিল বা পরিবর্তন করা যায়।
ক্লিনিকে নগদ, কার্ড, বিকাশ ও নগদ অ্যাপে পেমেন্ট করা যায়। পেমেন্ট ভিজিটের দিন ফ্রন্ট ডেস্কে করতে হয়।"""),
 ("clinical_approved", "Escalation instructions for staff", """Every clinical case must be acknowledged by a doctor or nurse. Emergency cases: call the patient at once and confirm that they have contacted emergency services.
Urgent cases: review the summary, call the patient within the response time and record the outcome before resolving the case. (Demo text: replace with wording signed off by the medical lead.)"""),
 ("internal", "Front desk handbook", """Verify identity with a photo ID before marking a patient as verified. Never read out clinical information over the phone.
When a doctor takes leave, add time off in Clinic setup first, then call every patient whose appointment must be moved."""),
]


def auth_user(email: str, name: str, password: str) -> str:
    s = settings()
    h = {"apikey": s.supabase_secret_key, "Authorization": f"Bearer {s.supabase_secret_key}"}
    r = httpx.post(f"{s.auth_base}/admin/users", headers=h, timeout=20, json={"email": email, "password": password, "email_confirm": True, "user_metadata": {"full_name": name}})
    r.raise_for_status()
    return r.json()["id"]


def pdf(text: str) -> bytes:
    body = f"BT /F1 14 Tf 60 760 Td ({text}) Tj ET".encode()
    objs = [b"<< /Type /Catalog /Pages 2 0 R >>", b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
            b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
            b"<< /Length %d >>\nstream\n%s\nendstream" % (len(body), body), b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
    out, pos = b"%PDF-1.4\n", []
    for i, o in enumerate(objs, 1):
        pos.append(len(out))
        out += b"%d 0 obj\n%s\nendobj\n" % (i, o)
    x = len(out)
    return out + b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % p for p in pos) + b"trailer << /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF" % x


def main():
    password = os.environ.get("DEMO_PASSWORD", "")
    if settings().app_env != "demo" or len(password) < 10:
        raise SystemExit("Demo data loads only when APP_ENV=demo and DEMO_PASSWORD is set.")
    rnd = random.Random(7)
    with tx() as conn:
        if one(conn, "select 1 from doctors limit 1"):
            print("data already present, nothing to do")
            return
        ids = {}
        for key, name, role in [*STAFF, *((k, n, "patient") for k, n, *_ in PATIENTS)]:
            email = f"{key}@demo.example.com"
            ids[key] = auth_user(email, name, password)
            conn.execute("insert into users (id, email, full_name, role) values (%s,%s,%s,%s)", (ids[key], email, name, role))
        docs = {}
        for key, name, title, spec, qual, fee in DOCTORS:
            d = one(conn, """insert into doctors (user_id, full_name, title, specialty_id, qualifications, bio, fee_bdt) values (%s,%s,%s,(select id from specialties where name = %s),%s,%s,%s) returning id""",
                    ids.get(key), name, title, spec, qual, f"{name} is a synthetic demo profile.", fee)["id"]
            docs[name] = d
            for wd in (0, 1, 2, 3, 5, 6):  # closed on Friday
                for a, b in (("09:00", "13:00"), ("14:00", "17:00")):
                    conn.execute("insert into doctor_schedules (doctor_id, weekday, start_time, end_time) values (%s,%s,%s,%s)", (d, wd, a, b))
        for n, bn, price in SERVICES:
            conn.execute("insert into services (name, name_bn, price_bdt) values (%s,%s,%s)", (n, bn, price))
        pts = []
        for i, (key, name, dob, sex) in enumerate(PATIENTS):
            p = one(conn, "insert into patients (user_id, full_name, date_of_birth, sex, phone, email, identity_verified_at, identity_method) values (%s,%s,%s,%s,%s,%s,%s,%s) returning id",
                    ids[key], name, dob, sex, f"+88017000000{i:02d}", f"{key}@demo.example.com", None if key == "rafi" else datetime.now(timezone.utc), None if key == "rafi" else "demo")["id"]
            pts.append(p)
            for k in ("privacy", "ai_processing", "messaging"):
                conn.execute("insert into consents (patient_id, kind, granted, policy_version) values (%s,%s,true,'demo')", (p, k))
        # Six months of past visits, then today and the coming days.
        serial = {}
        def visit(p, d, when, status, kind="Consultation"):
            k = (d, when.date())
            serial[k] = serial.get(k, 0) + 1
            return one(conn, """insert into appointments (patient_id, doctor_id, starts_at, ends_at, status, visit_type, serial_no) values (%s,%s,%s,%s,%s,%s,%s)
                on conflict do nothing returning id""", p, d, when, when + timedelta(minutes=20), status, kind, serial[k])
        zone = scheduling.tz()
        at = lambda day, h, m=0: datetime(day.year, day.month, day.day, h, m, tzinfo=zone)
        today = scheduling.today()
        for back in range(1, 175):
            day = today - timedelta(days=back)
            if day.weekday() == 4:
                continue
            for _ in range(rnd.choice([0, 1, 1, 2]) + (back < 80)):
                a = visit(rnd.choice(pts), rnd.choice(list(docs.values())), at(day, rnd.choice([9, 10, 11, 12, 14, 15, 16]), rnd.choice([0, 20, 40])), "no_show" if rnd.random() < .08 else "completed")
                if a and rnd.random() < .5:
                    conn.execute("insert into reviews (appointment_id, doctor_id, rating) select id, doctor_id, %s from appointments where id = %s and status = 'completed'", (rnd.choice([5, 5, 5, 4]), a["id"]))
        hasan, rahman = docs["Dr. Tanvir Hasan"], docs["Dr. Ayesha Rahman"]
        for p, h, st, kind in zip(pts, (10, 11, 12, 14), ("checked_in", "confirmed", "confirmed", "confirmed"), ("Consultation", "Follow-up", "Consultation", "Review")):
            visit(p, hasan, at(today, h), st, kind)
        ahead = today + timedelta(days=2 if (today + timedelta(days=2)).weekday() != 4 else 3)
        visit(pts[0], rahman, at(ahead, 10, 20), "confirmed")
        # One finished consultation with a signed prescription, for the records screens.
        past = one(conn, "select id, patient_id, doctor_id from appointments where patient_id = %s and doctor_id = %s and status = 'completed' order by starts_at desc limit 1", pts[0], hasan) \
            or visit(pts[0], hasan, at(today - timedelta(days=7 if today.weekday() != 4 else 8), 9), "completed")
        c = one(conn, "insert into consultations (appointment_id, patient_id, doctor_id, notes_enc) values (%s,%s,%s,%s) returning id", past["id"], pts[0], hasan, enc("Synthetic demo note."))["id"]
        conn.execute("insert into prescriptions (consultation_id, patient_id, doctor_id, status, content_enc, signed_at, signed_by, content_sha256) values (%s,%s,%s,'signed',%s,now(),%s,'demo')",
                     (c, pts[0], hasan, enc_json({"items": [{"medicine": "Demo medicine A", "dose": "(demo)", "frequency": "(demo)", "duration": "(demo)", "instructions": "Synthetic example, not medical advice"}], "advice": ""}), ids["dr.hasan"]))
        for p, days in ((pts[0], 6), (pts[1], 2)):
            conn.execute("insert into follow_ups (patient_id, doctor_id, due_date, note_enc) values (%s,%s,%s,%s)", (p, hasan, today + timedelta(days=days), enc("Synthetic follow-up note.")))
        for title in ("Lab summary", "Allergy panel"):
            data = pdf(f"{title} - synthetic demo report, not a real result")
            conn.execute("insert into documents (patient_id, kind, title, filename, mime, size_bytes, content_enc, shared_with_patient, uploaded_by) values (%s,'lab_report',%s,%s,'application/pdf',%s,%s,true,%s)",
                         (pts[0], title, title.lower().replace(" ", "-") + ".pdf", len(data), enc_bytes(data), ids["nurse"]))
        conn.execute("insert into messages (patient_id, sender_id, from_patient, body_enc) values (%s,%s,true,%s)", (pts[1], ids["ahmed"], enc("Can I bring my mother to the visit?")))
        conn.execute("update app_settings set value = value || %s::jsonb where key = 'clinic'", ('{"address": "House 12, Road 5, Dhanmondi, Dhaka (demo)", "phone": "+880 0000-000000 (demo)"}',))
        for coll, title, text in KB:
            d = one(conn, """insert into kb_documents (collection, title, source_name, content, status, expires_at, created_by, approved_by, approved_at)
                values (%s,%s,'demo seed',%s,'approved',%s,%s,%s,now()) returning id""", coll, title, text, date(today.year + 1, 12, 31), ids["nurse"], ids["dr.hasan"])["id"]
            rag.index_document(conn, d, title, text)
    print("Demo data loaded. Accounts are <name>@demo.example.com; the password is DEMO_PASSWORD in your .env file.")


if __name__ == "__main__":
    main()
