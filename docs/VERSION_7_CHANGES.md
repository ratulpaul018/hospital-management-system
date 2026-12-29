# Version 7: many hospitals

29 December 2026. The website now covers many hospitals and doctors instead of one clinic.

| Who | What is new |
|---|---|
| Patient | Searches doctors by country, area, hospital and type. Sees each hospital where the doctor sits, with its fee, hours, reception number and free times, and chooses one when booking |
| Doctor | One account and one dashboard for all their hospitals. Sends their licence at sign-up and can show or hide their own phone number |
| Hospital manager | A new **Hospitals** page for their own hospital: add doctors, set fees, reception numbers, weekly shifts and time off |
| Front desk and nurse | Belong to one hospital and see only that hospital's patients |
| Administrator | Adds and verifies hospitals, adds areas, opens countries, checks licences, and chooses the hospital when approving staff |

**Rules to know**
- A doctor is public only when an administrator has checked the licence **and** a verified hospital in an open country has added them.
- Only Bangladesh is open. Open another country after its legal and privacy check.
- If a manager renames a hospital or moves its area, it is hidden until an administrator verifies it again.
- Cases, chats and tasks that belong to no hospital (for example a visitor's emergency) can be seen by clinicians and staff of every hospital, so none is missed.
- A treating doctor sees the patient's full record. The front desk and nurses see only their own hospital's records.
- Medicine reminders still use the platform's time zone, and services and prices are still shared and in BDT.

**Demo data:** `supabase/demo/load-demo-hospitals.sql` adds two demo hospitals in Dhaka and Chattogram and three demo doctors. `delete-demo.sql` removes all demo data.

## Publishing

**Do not merge the pull request first.** Vercel publishes the website as soon as `main` changes, and the new website does not work with the old database and server. Do these together, in this order, at a quiet time, because booking does not work from step 2 until step 4 is done:

1. Back up the database.
2. Run `supabase/migrations/0009_hospitals.sql`.
3. Deploy the server: `npm run deploy -- YOUR-PROJECT-REF`.
4. Merge the pull request. Vercel then publishes the website.
5. For demo hospitals on the live site, run `supabase/demo/load-demo-hospitals.sql`.

Existing data moves into **Demo hospital**. Existing doctors without "(Demo)" in their name stay hidden until an administrator adds their licence number and marks it checked in **Clinic setup**.
