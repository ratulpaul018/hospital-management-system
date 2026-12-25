# HealthCare AI: clinic website, dashboards, AI assistant and automation

Version 3. **Supabase** runs the whole backend, **Vercel** runs the website, and **n8n** sends the notifications.
Start with **[DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)**. The design is explained in [docs/BLUEPRINT.md](docs/BLUEPRINT.md).

| Folder or file | What it is |
|---|---|
| `frontend/` | Website and dashboards (Next.js, English and Bangla) |
| `supabase/functions/api/` | The backend: one Supabase Edge Function with the API, AI agents, search and reminders (TypeScript) |
| `supabase/migrations/` | Database tables, starting data and the every-minute schedule |
| `supabase/tests/` | Safety and end-to-end tests |
| `n8n/` | The workflow to import into n8n, with steps in [n8n/README.md](n8n/README.md). `n8n/old/` and `infra/n8n/` are not used |
| `scripts/` | Creates the settings file and deploys the backend |
| `vercel.json` | Tells Vercel where the website is |
| `website/` | An older one-page demo that runs only in the browser. Not part of the system |

**Not included, on purpose:** automatic phone calls (in a phone appointment the doctor calls the patient), WhatsApp, Messenger, reading scanned images (OCR) and online payment. SMS needs a gateway account.

**Before real patients use it:** a doctor must approve the red-flag rules and escalation times, and a lawyer must check the privacy requirements. See part D of the guide.
