# Deployment guide

- **Part A** puts version 2 online with Supabase and Vercel, or moves a live version 1 site to it.
- **Part B** runs everything on one computer with made-up data.
- **Part C** covers daily running: backups, updates and problems.
- **Part D** is the checklist before real patients use it.

---

## Part A. Put it online

> **Do steps 1 to 5 before you merge version 2 or change Vercel.** The website of version 2 needs the new backend. Steps 1 to 5 only add things, so a live version 1 site keeps working while you do them.

You need [Node.js 24](https://nodejs.org), your Supabase project and your Vercel project. In the commands, `YOUR-REF` is the 20 letters in your Supabase address: `https://YOUR-REF.supabase.co`. Run them in the folder of the newest version:

```powershell
npm install
npx supabase login
```

### Step 1. Take a backup and find the old encryption key

*Skip this step for a new, empty Supabase project.*

- Make a backup in Supabase under **Database, Backups**, or with the command in part C.
- Find the value of `DATA_ENCRYPTION_KEY` that version 1 uses now. It is in Vercel under **Settings, Environment Variables**, or in Render under **Environment**, or in the `.env` file of the computer or server that runs version 1. **Without this key, notes, chats, prescriptions and files that are already stored cannot be read.** If Vercel does not show it because it is marked sensitive, look in the other places first.

### Step 2. Update the database

In Supabase open **SQL Editor**, paste the file and press **Run**:

| Your project | Run |
|---|---|
| Version 1 already uses it | `supabase/migrations/0003_supabase_backend.sql`, then `0004_automatic_messages.sql`, then `0005_patient_care.sql`, `0006_qa_fixes.sql`, `0007_version5.sql` and `0008_access_requests.sql` |
| New and empty | `0001_schema.sql`, then `0002_reference_data.sql`, then `0003_supabase_backend.sql`, then `0004_automatic_messages.sql`, then `0005_patient_care.sql`, `0006_qa_fixes.sql`, `0007_version5.sql` and `0008_access_requests.sql` |

Existing data is not changed.

### Step 3. Backend settings

```powershell
node scripts/setup.mjs production
```

Open the new file `supabase/.env.production` in Notepad and fill in:

| Setting | Value |
|---|---|
| `PUBLIC_URL` | Your website address, such as `https://healthcare-ai-clinic.vercel.app`. Only this address may use the backend from a browser. Separate several with commas |
| `DATA_ENCRYPTION_KEY` | The old key from step 1. For a new project keep the one already filled in |
| `SMTP_...` | Your mail account, for identity codes. **Use port 465**: Supabase blocks 25 and 587. For Gmail use an app password |
| `AI_PROVIDER` | `none`, or `anthropic` or `openai` with its key. The default Claude model keeps request data for 30 days at Anthropic. Check that this fits your privacy policy |
| `EMBEDDING_PROVIDER` | `none`, or `openai` for search by meaning |
| `N8N_WEBHOOK_URL` | Leave empty until step 9 |

**Save this file's contents in a password manager.** Then send the settings to Supabase:

```powershell
npx supabase secrets set --env-file supabase/.env.production --remote=YOUR-REF --yes
```

If it refuses a setting without a value, delete the empty lines and run it again.

### Step 4. Deploy the backend

```powershell
npm run deploy -- YOUR-REF
```

Open `https://YOUR-REF.supabase.co/functions/v1/api/public/health`. It must show `{"ok":true}`.

### Step 5. Start the schedule and check sign-in settings

1. In the **SQL Editor** run this with your own address. It starts reminders and repeated alerts:

   ```sql
   select private.connect_scheduler('https://YOUR-REF.supabase.co');
   ```

2. **Authentication, URL configuration:** the Site URL is your website address, and the redirect URLs contain the same address followed by `/**`.
3. **Authentication, email settings:** custom SMTP is on (Supabase's own mail is only for testing), "Confirm email" is on, and the minimum password length is 10.
4. **Authentication, multi-factor:** the authenticator app (TOTP) option is on.
5. Optional: turn on Google under providers. The button on the website starts working by itself.

### Step 6. Vercel

1. In your Vercel project open **Settings, Git** and look at which repository is connected. If it is not `ratulpaul018/hospital-management-system`, merging there does not change your site. Disconnect it and connect this one.
2. **Settings, General, Root Directory:** leave it empty or set it to `frontend`. Both work.
3. **Settings, Environment Variables**, for Production and Preview, add:

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | `https://YOUR-REF.supabase.co` |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | The **publishable** key from Supabase, **Settings, API Keys** (or the older "anon" key). Never the secret key |

4. **Now merge version 2 into `main`.** Vercel builds the new site. If one of the two values is missing, or is a secret key, the build stops and the old site stays online.
5. Open the site, sign in and make a test booking.
6. If something is wrong: in Vercel open **Deployments**, choose the previous one and press **Instant Rollback**. Version 1 still works with the updated database.

### Step 7. Clean up after everything works

- Vercel: delete the environment variables that only version 1 used: `SUPABASE_SECRET_KEY`, `DATABASE_URL`, `DATA_ENCRYPTION_KEY`, `REDIS_URL`, `SMTP_...` and `N8N_...`. Keep a safe copy of `DATA_ENCRYPTION_KEY`. Do this only when you no longer want to roll back.
- Render: delete the service `hms-api-2026` and the key-value store `hms-redis`. Until then Render reports failed builds, because the Python code is gone.
- Netlify: delete the old site if you do not use it.

### Step 8. First set-up of a new clinic

1. On the website choose **Create an account**, confirm the email and sign in once.
2. Put that email on the list of administrators and give it the role, in the SQL Editor. Only emails on this list can ever be administrators:

   ```sql
   insert into private.admin_emails values ('you@yourdomain.com');
   select private.set_role('you@yourdomain.com', 'admin');
   ```

3. Sign out and in again. In **Clinic setup** enter the clinic details, services, prices, doctors and weekly schedules. Until then the website shows no doctors or services.
4. In **Users** invite the staff, or let them sign up as **Doctor** or **Staff** and approve them there. After a doctor has accepted, link the account to the doctor in **Clinic setup**.
5. In **Knowledge** add your opening hours, policies and FAQs. The author cannot approve their own document, and staff-only clinical documents need a doctor.
6. Ask all staff to turn on two-step sign-in under **Settings**. Then set `STAFF_MFA_REQUIRED=true` in `supabase/.env.production` and run the `secrets set` command again. It is off until you do this.

**Demo data for testing.** Without doctors, services and approved clinic information the AI assistant has nothing to offer or quote. To test before the real details are ready, open the Supabase SQL editor and run the text of `supabase/demo/load-demo.sql`. It adds 5 doctors, 8 services, 10 information texts, 4 patients and their visits, all marked "(Demo)". Demo patients have no email or phone, but a booking made by a real account with a demo doctor does send its messages.

Before real patients use the site, run `supabase/demo/delete-demo.sql` the same way. It also deletes every booking, prescription, follow-up and question made with a demo doctor or demo patient. Real accounts, real doctors and the audit log stay.

**How the assistant answers.** With `AI_PROVIDER=none` it follows fixed rules and quotes approved texts word for word. For questions in free wording, set `AI_PROVIDER` and its key (step 3).

### Step 9. Connect n8n

Follow **[n8n/README.md](n8n/README.md)**. It lists every click, from importing the workflow file to the first test email.

**Until n8n is connected, no message is sent:** booking confirmations, reminders, email alerts about clinical cases, the health check and the daily summary. Clinical cases still appear at once on the staff dashboards, so someone must watch them.

Notifications wait in the queue. Anything that has waited more than a day is marked as undelivered when n8n is connected, so patients do not receive a flood of old messages.

**Moving a live version 2 site to version 3:** run `supabase/migrations/0004_automatic_messages.sql` and then `0005_patient_care.sql` in the SQL Editor, then `npm run deploy -- YOUR-REF`. Do this before the new website goes live, and connect n8n last.

**Moving a live version 4 site to version 5:** run `supabase/migrations/0006_qa_fixes.sql` (skip it if it was already run) and then `0007_version5.sql`, then `npm run deploy -- YOUR-REF`, and only then publish the website.

**Moving a live version 5 site to version 6:** first run `select email from public.users where role = 'admin';` and check that it lists exactly the people who should be administrators, because the update fixes that list. Then run `supabase/migrations/0008_access_requests.sql`, then `npm run deploy -- YOUR-REF`, and only then publish the website.

---

## Part B. Try it on your computer

You need Docker Desktop (running) and Node.js 24. Everyone in this data is invented.

```powershell
npm install
node scripts/setup.mjs local
npm start
npm run seed
cd frontend
npm install
npm run dev
```

The first start takes several minutes.

| Address | What |
|---|---|
| http://localhost:3000 | The website |
| http://localhost:54324 | Test mailbox. Every email the system sends lands here |
| http://localhost:54323 | Supabase Studio, to look at the database |

The password for all demo accounts is the `DEMO_PASSWORD` line in `supabase/functions/.env`.

| Role | Email |
|---|---|
| Patient | `sara@demo.example.com` |
| Doctor | `dr.hasan@demo.example.com` |
| Nurse | `nurse@demo.example.com` |
| Reception | `reception@demo.example.com` |
| Admin | `admin@demo.example.com` |
| Auditor | `auditor@demo.example.com` |

To start the every-minute schedule in the trial, run this in Studio's SQL editor: `select private.connect_scheduler('http://supabase_kong_hospital-management:8000');`

Stop it with `npm stop` in the main folder. The data is kept.

---

## Part C. Running it

**Back up every day.** Supabase's paid plans make daily backups. The Free plan does not. To make one yourself, with Docker Desktop running:

```powershell
npx supabase db dump --remote=YOUR-REF --data-only --schema public,auth --file backups/2026-12-31.sql
```

It asks for the database password. The file contains names and phone numbers, so protect it and copy it to another place. Practise a restore on a test project before you go live. A backup is useless without `DATA_ENCRYPTION_KEY`.

**Free plan limits:** the database holds 500 MB, and uploaded reports are stored in it. Supabase also pauses free projects that nobody uses for a week. For a real clinic use a paid plan.

**Update.** Take a backup, run any new file from `supabase/migrations` in the SQL Editor, run `npm run deploy -- YOUR-REF`, then merge into `main`. Never edit a migration file that has already run. Add a new one with the next number.

**Tests.**

```powershell
npm run test:safety
npm run test:api
```

The second one creates data and works only with the local trial running.

**Stop the AI at once:** Admin overview, **Turn AI off**. Chats then go to staff. Emergency detection stays on.

**If you change `EMBEDDING_PROVIDER`:** press **Rebuild search index** on the Knowledge page.

| Problem | What to check |
|---|---|
| Vercel build stops with "Set NEXT_PUBLIC_SUPABASE_URL" | Step 6.3 |
| "Cannot reach the clinic server" on the website | `PUBLIC_URL` in the backend settings must be exactly the address in the browser. Vercel preview addresses are refused unless you add them |
| The health address shows an error | Supabase, **Edge Functions, api, Logs**. Deploy again with `npm run deploy -- YOUR-REF` |
| Old notes or files give an error | `DATA_ENCRYPTION_KEY` is not the key version 1 used |
| Automation page says the schedule is not running | Step 5.1 |
| Links in emails open the wrong address | Step 5.2 and `PUBLIC_URL` |
| Identity codes do not arrive | SMTP settings and port 465. The front desk can verify a patient in person |
| AI answers "I don't know" | Add and approve a document about it, then use **Test a question** on the Knowledge page |

---

## Part D. Before real patients use it

- [ ] A doctor in charge has reviewed and signed the emergency words, response times (5 minutes and 60 minutes) and test sentences. They are drafts: `supabase/functions/api/safety_rules.ts` and `supabase/tests/safety_cases.json`.
- [ ] A lawyer has checked Bangladesh's data protection rules, where Supabase and the AI provider keep data, the consent text and how long records are kept.
- [ ] n8n is connected and its test mode is off, or someone watches the dashboard for clinical cases whenever the assistant is on.
- [ ] A security test by an independent person.
- [ ] Two-step sign-in is required for staff.
- [ ] Backups run daily and one restore has been practised.
- [ ] A native speaker has checked the Bangla text, on the website and in the messages (`supabase/migrations/0002`, `0004` and `0005`).
- [ ] A doctor has approved the medicine reminders and the question sent the day after a visit.
- [ ] The demo data is deleted: run `supabase/demo/delete-demo.sql` in the Supabase SQL editor. No demo doctors, services or accounts exist on the live site.
