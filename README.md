# HealthCare AI: clinic website, dashboards, AI assistant and automation

Version 1. Start with **[DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md)**. The design is explained in [docs/BLUEPRINT.md](docs/BLUEPRINT.md).

| Folder or file | What it is |
|---|---|
| `frontend/` | Website and dashboards (Next.js, English and Bangla) |
| `backend/` | API, AI agents, RAG, reminders and tests (FastAPI, LangGraph, LlamaIndex, Celery) |
| `supabase/migrations/` | Database tables and starting data for Supabase Postgres |
| `n8n/workflows/` | Three n8n workflows, imported automatically |
| `infra/` | Web server, n8n start-up, backup and restore |
| `docker-compose.yml` | Production |
| `docker-compose.local.yml` | Added for a trial on one computer |
| `scripts/setup.py` | Creates the `.env` settings file |

**Not included, on purpose:** phone calls, WhatsApp, Messenger, reading scanned images (OCR) and online payment. SMS needs a gateway account.

**Before real patients use it:** a doctor must approve the red-flag rules and escalation times, and a lawyer must check the privacy requirements. See part D of the guide.
