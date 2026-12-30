# BuildOS — Construction Project Management Platform (Phases 1–4 Complete)

**BuildOS** keeps the promises made to construction clients on **timeline, cost, and quality** by connecting the **Builder**, **Site Engineer**, and **Client** on one simple platform in **English and Tamil (`தமிழ்`)**.

---

## What Is Built (All 4 Phases)

| Phase | Features |
|---|---|
| **Phase 1 (MVP)** | Phone + password login (JWT + bcrypt), 3 roles with PostgreSQL Row-Level Security (RLS), project creation & member assignment, daily photo updates, real-time WebSocket chat, Builder activity log, EN/தமிழ் toggle |
| **Phase 2 (Promise Tracker & Ops)** | Project phases with planned dates, `"On track"` / `"X days delayed"` status, **required delay reason** (`rain`, `material`, `labour`, `other`), Builder-only material stock, supplier rate comparison, labour attendance & wages, budget exceeded alert, WhatsApp alert adapter (OFF by default until API keys added) |
| **Phase 3 (AI Plan, Approvals & Docs)** | Text prompt → structured requirements & Draft BOQ from editable local material rates, **`DRAFT`** label until Engineer approves, pluggable 2D/3D CAD engine stub, Client change approvals with audit record, milestone invoices & payment status, Quotation PDF (`fpdf2`), Document Locker (`shared` / `builder_only`) |
| **Phase 4 (Offline, Voice & Exports)** | Offline daily updates queued in IndexedDB with `client_uuid` deduplication (zero duplicates on retry), English (`en-IN`) & Tamil (`ta-IN`) voice-to-text, Builder-only Excel (`.xlsx`) & Tally (`.xml`) exports, Client-safe weekly AI summaries (zero cost details) |

---

## Quick Start (Windows)

### Option A: One-Command Scripts (after initial setup)
Open three PowerShell windows:
1. Start PostgreSQL (if using portable binaries in `%LOCALAPPDATA%\buildos-tools`):
   ```powershell
   & "$env:LOCALAPPDATA\buildos-tools\pgsql\bin\postgres.exe" -D "$env:LOCALAPPDATA\buildos-tools\pgdata"
   ```
2. Start the Backend API (`http://127.0.0.1:8000`):
   ```powershell
   .\scripts\start-backend.ps1
   ```
3. Start the Web App (`http://127.0.0.1:3000`):
   ```powershell
   .\scripts\start-web.ps1
   ```

### Option B: Fresh Database Setup (from scratch)
```powershell
createdb -U postgres buildos
psql -U postgres -d buildos -v ON_ERROR_STOP=1 -f backend\schema.sql
psql -U postgres -d buildos -v ON_ERROR_STOP=1 -f backend\migrate_phase2.sql
psql -U postgres -d buildos -v ON_ERROR_STOP=1 -f backend\migrate_phase3.sql
psql -U postgres -d buildos -v ON_ERROR_STOP=1 -f backend\migrate_phase4.sql

cd backend
Copy-Item .env.example .env
# Edit .env: set DATABASE_URL and a strong 32+ char JWT_SECRET
pip install -r requirements.txt
python seed_demo.py
python seed_phase2.py
python seed_phase3.py
```

---

## Demo Login Accounts

| Role | Phone | Password | What They Can See |
|---|---|---|---|
| **Builder** | `9000000001` | `password123` | Full access: all projects, budget cap, spent, materials, supplier rates, labour wages, local rates, Draft BOQ, Quotation PDF, Excel/Tally exports, invoices, WhatsApp log, activity log |
| **Engineer** | `9000000002` | `password123` | Assigned sites only: post updates/photos (online & offline + voice), update phase progress/delays, approve/reject Draft plans, upload shared docs, chat (**no costs/budgets/wages/invoices**) |
| **Client** | `9000000003` | `password123` | Assigned home only: live updates & photos, timeline & delay status, weekly summary (EN/தமிழ்), approve/reject change requests, milestone invoices (read-only), shared docs, chat (**no internal costs, margins, or unit rates**) |

---

## 5-Minute Live Demo Walkthrough

1. **Log in as Builder (`9000000001`):**
   - Open **Sundaram Residence (1200 sq ft)**.
   - Check **Timeline**: see 4 phases, including 1 delayed (`rain`) and 1 on track.
   - Check **Plans & BOQ**: type `"1500 sq ft, 3 bedroom, north facing"` and click **Generate Draft**. Notice the **`DRAFT`** badge and itemized BOQ. Click **Quotation PDF** to download.
   - Check **Budget & Ops**: view material stock, lowest supplier quote badge, labour wages, WhatsApp alert status (**OFF**), and download **Excel (.xlsx)** or **Tally (.xml)**.
   - Check **Weekly Summary**: click **Generate EN Summary** or **Generate தமிழ் Summary**.
2. **Log in as Engineer (`9000000002` in an Incognito window):**
   - Notice the app opens in **Tamil (`தமிழ்`)** with zero budget/cost tabs.
   - Open **Plans & BOQ** → click **Approve Plan** on the Draft plan.
   - Open **Site Updates** → try **Voice input** (Chrome/Edge) to dictate in Tamil or English.
   - Press **F12 → Network → Offline**, post an update, see **"1 update(s) queued offline"**. Turn Network back online — it auto-syncs without duplicates.
3. **Log in as Client (`9000000003`):**
   - See the clean view-only progress screen with **zero internal costs, margins, or material rates**.
   - Open **Timeline** to see `"On track"` / `"X days delayed"` status.
   - Open **Approvals** and approve or reject `"Upgrade kitchen tiles to granite finish"` — recorded with name & timestamp.
   - Open **Weekly Summary** to read the simple progress story in English or Tamil.

---

## Run the Automated Security & QA Suite
```powershell
cd c:\Users\welcome\buildos\backend
.\.venv\Scripts\python.exe test_e2e_all_phases.py
```
This tests all 3 roles, cost privacy, cross-project isolation, RBAC (`403`), fake-file upload rejection (`400`), offline `client_uuid` deduplication, Excel/Tally exports, weekly summary cost scrubbing, and PostgreSQL RLS directly as `buildos_app`.

---

## Optional External API Keys (`backend/.env`)

All integrations work safely in **local / disabled mode** out of the box. Add keys whenever you're ready:

| Feature | Env Variables | Default |
|---|---|---|
| **Google Gemini AI** | `AI_PROVIDER=gemini`, `GEMINI_API_KEY=...`, `AI_MODEL=gemini-2.0-flash` | `local` (built-in parser & summary templates) |
| **WhatsApp Cloud API** | `WHATSAPP_ENABLED=true`, `WHATSAPP_API_TOKEN=...`, `WHATSAPP_PHONE_NUMBER_ID=...` | `false` (alerts logged as `skipped_disabled`) |
| **2D / 3D CAD Engine** | `CAD_ENGINE_ENABLED=true`, `CAD_ENGINE_API_URL=...`, `CAD_ENGINE_API_KEY=...` | `false` (returns `not_configured` stub) |

---

## Project Links
- **Web App:** http://127.0.0.1:3000
- **API Health:** http://127.0.0.1:8000/health
- **Interactive API Docs (Swagger):** http://127.0.0.1:8000/docs
