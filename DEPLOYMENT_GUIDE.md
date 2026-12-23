# Deployment guide

- **Part A** runs everything on one computer with made-up data. No accounts needed.
- **Part B** puts it on the internet with your Supabase project.
- **Part C** covers daily running: backups, updates and problems.
- **Part D** is the checklist before real patients use it.

---

## Part A. Try it on your computer

You need Docker Desktop (running) and Python 3. Run these in the `version 1` folder.

1. Create the settings file. Skip this if a `.env` file is already there.

   ```powershell
   python scripts/setup.py local
   ```

2. Build and start. The first time takes several minutes.

   ```powershell
   docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --build
   ```

3. Load the made-up doctors, patients and documents.

   ```powershell
   docker compose -f docker-compose.yml -f docker-compose.local.yml exec api python -m app.seed_demo
   ```

4. Open:

   | Address | What |
   |---|---|
   | http://localhost:8080 | The website |
   | http://localhost:8025 | Test mailbox. Every email the system sends lands here |
   | http://localhost:5679 | n8n. It asks you to create an owner account the first time |

5. Sign in. The password for all demo accounts is the `DEMO_PASSWORD` line in `.env`.

   | Role | Email |
   |---|---|
   | Patient | `sara@demo.example.com` |
   | Doctor | `dr.hasan@demo.example.com` |
   | Nurse | `nurse@demo.example.com` |
   | Reception | `reception@demo.example.com` |
   | Admin | `admin@demo.example.com` |
   | Auditor | `auditor@demo.example.com` |

Stop it (data is kept):

```powershell
docker compose -f docker-compose.yml -f docker-compose.local.yml down
```

**AI in the trial.** With `AI_PROVIDER=none` the assistant uses its built-in rules and quotes approved documents word for word. To use Ollama on the same computer, set `AI_PROVIDER=ollama` and `EMBEDDING_PROVIDER=ollama`, pull the models `llama3.2` and `nomic-embed-text`, repeat step 2, then press **Rebuild search index** on the Knowledge page. Replies from Ollama can take half a minute on a normal computer.

---

## Part B. Put it on the internet

### B1. What you need

| Item | Needed for | Required? |
|---|---|---|
| Linux server with Docker, 2 CPUs and 4 GB memory or more | Running the system | Yes |
| A domain name | Web address and HTTPS | Yes |
| Supabase project | Database and sign-in | Yes |
| SMTP account from a mail provider | Confirmations, reminders, sign-in emails | Yes |
| Anthropic or OpenAI API key | Natural AI replies. Billed by use | Optional |
| OpenAI key or an Ollama server | Search by meaning, not only by keywords | Optional |
| SMS gateway account | SMS reminders | Optional |
| Google Cloud OAuth client | "Continue with Google" button | Optional |

Vercel or similar website hosting alone is not enough, because n8n and the reminder worker must run all the time. Vercel can still host the website and the API (see B8).

### B2. Prepare Supabase

1. Create a project at https://supabase.com. Choose the region with your legal adviser (see part D). Save the database password.
2. **Authentication, URL configuration:** set the Site URL to `https://clinic.yourdomain.com` and add the redirect URL `https://clinic.yourdomain.com/**`.
3. **Authentication, email settings:** turn on custom SMTP with your mail account. Supabase's built-in mail is only for testing. Keep "Confirm email" on, and set the minimum password length to 10.
4. **Authentication, multi-factor:** make sure the authenticator app (TOTP) option is on.
5. Optional: turn on Google under providers. The button on the website starts working by itself.
6. Collect these values:

   | Value in Supabase | Goes in `.env` as |
   |---|---|
   | Project URL | `SUPABASE_URL` |
   | Publishable key (or the older "anon" key) | `SUPABASE_PUBLISHABLE_KEY` |
   | Secret key (or the older "service_role" key) | `SUPABASE_SECRET_KEY` |
   | Connect, **Session pooler**, port 5432 | `DATABASE_URL`, ending in `?sslmode=require` |
   | JWT secret, only for old projects without signing keys | `SUPABASE_JWT_SECRET` |

   If the database password has characters such as `@`, `:` or `/`, they must be URL-encoded in `DATABASE_URL`. A password of letters and numbers avoids this.

You do not need to run any SQL. The tables are created at the first start.

### B3. Prepare the server

1. Point two DNS records at the server: `clinic.yourdomain.com` and `n8n.yourdomain.com`.
2. Open ports 80 and 443. Keep every other port closed except SSH.
3. Install Docker Engine with the Compose plugin: https://docs.docker.com/engine/install/
4. Copy the `version 1` folder to the server. **Do not copy the `.env` from your computer.** It is for the local trial only.

### B4. Settings

```bash
python3 scripts/setup.py production
nano .env
```

Replace every `CHANGE_ME`. Then choose:

- **AI:** `AI_PROVIDER=anthropic` with `ANTHROPIC_API_KEY`, or `openai` with `OPENAI_API_KEY` and `OPENAI_MODEL`, or leave `none`. The default Claude model keeps request data for 30 days at Anthropic. Check that this fits your privacy policy.
- **Search by meaning:** `EMBEDDING_PROVIDER=openai` or `ollama`, or leave `none`.
- **SMS:** see B7.

**Save a copy of `.env` in a password manager.** Without `DATA_ENCRYPTION_KEY`, medical notes, prescriptions and reports can never be read again, even from a backup.

### B5. Start

```bash
docker compose up -d --build
docker compose ps
```

`migrate` should have finished and the rest should be running. HTTPS certificates are created automatically once the DNS records work. Do not run `seed_demo` here. It refuses to run outside the local trial.

### B6. First set-up

1. **Straight away**, open `https://n8n.yourdomain.com` and create the owner account. Until you do, anyone who finds the address can.
2. On the website choose **Create an account**, confirm the email and sign in once.
3. Make that account the administrator:

   ```bash
   docker compose exec api python -m app.set_role you@yourdomain.com admin
   ```

4. Sign out and in again. In **Clinic setup** enter the clinic details, services, prices, doctors and weekly schedules.
5. In **Users** invite the staff. After a doctor has accepted, link the account to the doctor in **Clinic setup**.
6. In **Knowledge** add your opening hours, policies and FAQs. The author cannot approve their own document, and staff-only clinical documents need a doctor.
7. Ask all staff to turn on two-step sign-in under **Settings**. Then set `STAFF_MFA_REQUIRED=true` in `.env` and run `docker compose up -d`.
8. Make a test booking and check that the email arrives and shows as delivered under **Automation**.

### B7. n8n workflows

They are imported and switched on at the first start:

| Workflow | What it does |
|---|---|
| HMS 1 - Deliver notifications | Sends email or SMS and reports the result back |
| HMS 2 - Undelivered notification alert | Every hour, emails the administrators if messages could not be delivered |
| HMS 3 - Daily clinic summary | 8 AM, emails the administrators the numbers for the day, without patient names |

Passwords are stored in n8n as credentials. If you later change the SMTP or SMS settings, change them in n8n under **Credentials** as well.

**SMS:** gateways in Bangladesh each use a different format. Set `SMS_GATEWAY_URL`, `SMS_GATEWAY_TOKEN` and `SMS_ENABLED=true` before the first start, then open the SMS step of workflow 1 and match its fields to your gateway's documentation. This step has not been tested against a real gateway.

### B8. Website and API on Vercel

`vercel.json` runs the website (`frontend/`) and the API (`backend/`) as one Vercel project: `/api/...` goes to the API, everything else to the website. n8n and the reminder worker do not run on Vercel, so reminders are not sent from there.

1. Vercel does not run `python -m app.migrate`. Apply `supabase/migrations/*.sql` once in the Supabase SQL Editor, in order, and record each file in `app_migrations` with its SHA-256, or run `python -m app.migrate` from a computer with `DATABASE_URL` set.
2. In the Vercel project, **Settings, Environment Variables**, add: `APP_ENV=production`, `PUBLIC_URL` (the Vercel address), `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `DATABASE_URL` and `DATA_ENCRYPTION_KEY`. For `DATABASE_URL` use the **Transaction pooler** (port 6543), which suits serverless functions.
3. Chat, staff messages and phone codes use Redis for rate limits. Add a Redis store (for example Upstash from the Vercel Marketplace) and set `REDIS_URL`, otherwise those requests fail.
4. In Supabase **Authentication, URL configuration**, set the Site URL and redirect URL to the Vercel address.
5. Redeploy after changing any variable.

---

## Part C. Running it

**Back up every day.** This writes a file to `backups/`. Copy it to another place. It contains names and phone numbers, so protect it.

```bash
docker compose run --rm backup
```

Daily at 2 AM with cron: `0 2 * * * cd /path/to/version-1 && docker compose run --rm -T backup`

**Restore.** This replaces all current clinic data with the backup:

```bash
docker compose stop api worker
docker compose run --rm backup restore /backups/FILE.dump
docker compose up -d
```

Sign-in accounts are in Supabase Auth, not in this file. Use Supabase's own backups for those (check that your plan includes them). Practise a restore on a test project before you go live.

**Update.** Take a backup, replace the files, keep `.env`, then run `docker compose up -d --build`. Never edit a migration file that has already run. Add a new one with the next number.

**Tests.** Safety rules, on any installation:

```bash
docker compose exec api python -m pytest -q -p no:cacheprovider tests/test_safety.py
```

`tests/test_api.py` creates data, so run it only in the local trial.

**Stop the AI at once:** Admin overview, **Turn AI off**. Chats then go to staff. Emergency detection stays on.

**If you change `EMBEDDING_PROVIDER`:** press **Rebuild search index** on the Knowledge page.

| Problem | What to check |
|---|---|
| Site does not open, or HTTPS error | DNS points to the server, ports 80 and 443 are open. `docker compose logs proxy` |
| `migrate` fails | `DATABASE_URL`: use the Session pooler on port 5432, check the password. `docker compose logs migrate` |
| Sign-in works but the dashboard shows an error | `SUPABASE_URL` and keys belong to the same project. Old projects also need `SUPABASE_JWT_SECRET` |
| Links in emails open the wrong address | Site URL and redirect URL in B2, and `PUBLIC_URL` |
| Notifications stay undelivered | The error on the **Automation** page, then the SMTP credential in n8n. After fixing it press **Retry** |
| AI answers "I don't know" | Add and approve a document about it, then use **Test a question** on the Knowledge page |
| AI is slow with many chats | One server handles about ten AI replies at the same time. Others wait their turn |

---

## Part D. Before real patients use it

- [ ] A doctor in charge has reviewed and signed the emergency words, response times (5 minutes and 60 minutes) and test sentences. They are drafts: `backend/app/safety.py` and `backend/evals/safety_cases.json`.
- [ ] A lawyer has checked Bangladesh's data protection rules, where Supabase and the AI provider keep data, the consent text and how long records are kept.
- [ ] Someone is on duty to take clinical cases whenever the assistant is on.
- [ ] A security test by an independent person.
- [ ] Two-step sign-in is required for staff.
- [ ] Backups run daily and one restore has been practised.
- [ ] A native speaker has checked the Bangla text.
- [ ] No demo accounts exist on the live site.
