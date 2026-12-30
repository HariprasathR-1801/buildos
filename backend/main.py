"""
BuildOS Phase 1 - FastAPI Backend

Features implemented in Phase 1:
- JWT authentication (phone + password, bcrypt hashing)
- Role-based access control (builder, engineer, client) + PostgreSQL RLS
- User language preference (English 'en' / Tamil 'ta')
- Project creation, listing, detail view, and Engineer/Client assignment
- Daily site updates with photo uploads (JPG/PNG up to 8 MB, max 5 photos)
- Authenticated photo serving
- Real-time project chat over WebSocket + REST history
- Builder activity log for audit trail
"""

from contextlib import contextmanager
from datetime import date, timedelta
from pathlib import Path
from typing import Literal
import os
import re
import time
import uuid

import anyio
import bcrypt
import jwt
import psycopg
from dotenv import load_dotenv
from fastapi import (
    Depends,
    FastAPI,
    File,
    Form,
    HTTPException,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from psycopg.rows import dict_row
from psycopg.types.json import Json
from pydantic import BaseModel, Field

from ai_planner import build_draft_boq, ensure_default_rates, parse_prompt_to_requirements
from cad_engine import generate_2d_plan, generate_3d_view, is_cad_enabled
from exports import build_excel_export, build_tally_xml
from pdf_export import build_quotation_pdf
from weekly_summary import generate_weekly_summary
from whatsapp import is_whatsapp_enabled, send_whatsapp_alert

load_dotenv()

DB_URL = os.environ.get("DATABASE_URL")
JWT_SECRET = os.environ.get("JWT_SECRET")
JWT_EXPIRE_HOURS = int(os.environ.get("JWT_EXPIRE_HOURS", "24"))
CORS_ORIGINS = [
    origin.strip()
    for origin in os.environ.get(
        "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    ).split(",")
    if origin.strip()
]
CORS_ORIGIN_REGEX = os.environ.get(
    "CORS_ORIGIN_REGEX", r"^https://.*\.(netlify\.app|vercel\.app)$"
).strip() or None

if not DB_URL:
    raise RuntimeError(
        "DATABASE_URL is missing. Copy backend/.env.example to backend/.env and configure it."
    )
if not JWT_SECRET or len(JWT_SECRET) < 16:
    raise RuntimeError(
        "JWT_SECRET is missing or too short. Use at least 32 random characters in backend/.env."
    )

UPLOADS_DIR = Path(os.environ.get("UPLOADS_DIR", Path(__file__).parent / "uploads")).resolve()
UPLOADS_DIR.mkdir(parents=True, exist_ok=True)

MAX_PHOTOS_PER_UPDATE = 5
MAX_PHOTO_BYTES = 8 * 1024 * 1024  # 8 MB

app = FastAPI(title="BuildOS API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

bearer = HTTPBearer(auto_error=False)
# In-memory WebSocket rooms per project_id (for single-process MVP; use Redis pub/sub to scale out)


@app.on_event("startup")
def auto_initialize_cloud_db():
    """On fresh cloud DBs (e.g. Render), create schema and demo users if empty."""
    try:
        with psycopg.connect(DB_URL) as db:
            has_users = db.execute("SELECT to_regclass('public.users')").fetchone()[0]
            if not has_users:
                base = Path(__file__).parent
                for fname in ("schema.sql", "migrate_phase2.sql", "migrate_phase3.sql", "migrate_phase4.sql"):
                    fpath = base / fname
                    if fpath.exists():
                        db.execute(fpath.read_text(encoding="utf-8"))
                db.commit()
            cnt = db.execute("SELECT count(*) FROM users").fetchone()[0]
            if cnt == 0:
                import seed_demo, seed_phase2, seed_phase3
                seed_demo.main()
                seed_phase2.main()
                seed_phase3.main()
    except Exception:
        # Local `buildos_app` role intentionally lacks DDL privileges; ignore safely
        pass
rooms: dict[int, set[WebSocket]] = {}


def normalize_phone(raw: str) -> str:
    """Keep digits and optional leading + so '+91 98765 43210' matches '+919876543210'."""
    cleaned = re.sub(r"[\s\-()]+", "", raw.strip())
    return cleaned


@contextmanager
def session(user_id: int | None = None):
    """Open one DB transaction and set `app.user_id` so PostgreSQL RLS policies apply."""
    with psycopg.connect(DB_URL, row_factory=dict_row) as db:
        if user_id is not None:
            db.execute("SELECT set_config('app.user_id', %s, true)", (str(user_id),))
        yield db


def current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer)):
    if not creds or creds.scheme.lower() != "bearer":
        raise HTTPException(401, "Please log in")
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=["HS256"])
        uid = int(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        raise HTTPException(401, "Session expired. Please log in again")

    with session() as db:
        user = db.execute(
            "SELECT id, name, phone, role, language FROM users WHERE id = %s", (uid,)
        ).fetchone()
    if not user:
        raise HTTPException(401, "User not found")
    return user


def builder_only(user=Depends(current_user)):
    if user["role"] != "builder":
        raise HTTPException(403, "Only the Builder can do this")
    return user


def ensure_project(db, pid: int):
    row = db.execute("SELECT id, name FROM projects WHERE id = %s", (pid,)).fetchone()
    if not row:
        raise HTTPException(404, "Project not found")
    return row


def log_activity(db, pid: int, user_id: int, action: str):
    db.execute(
        "INSERT INTO activity_log (project_id, user_id, action) VALUES (%s, %s, %s)",
        (pid, user_id, action),
    )


async def broadcast(pid: int, event_type: str):
    """Notify every connected member in a project's chat/update room."""
    payload = {"type": event_type, "project_id": pid}
    dead: list[WebSocket] = []
    for ws in list(rooms.get(pid, ())):
        try:
            await ws.send_json(payload)
        except Exception:
            dead.append(ws)
    for ws in dead:
        rooms.get(pid, set()).discard(ws)


# =====================================================================
# Request Schemas
# =====================================================================
class LoginRequest(BaseModel):
    phone: str = Field(min_length=5, max_length=25)
    password: str = Field(min_length=1, max_length=128)


class LanguageRequest(BaseModel):
    language: Literal["en", "ta"]


class NewUserRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=5, max_length=25)
    password: str = Field(min_length=8, max_length=64)
    role: Literal["engineer", "client"]
    language: Literal["en", "ta"] = "en"


class NewProjectRequest(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    location: str = Field(default="", max_length=200)
    budget: float = Field(default=0, ge=0)
    start_date: date | None = None
    end_date: date | None = None


class AssignMemberRequest(BaseModel):
    phone: str = Field(min_length=5, max_length=25)


class MessageRequest(BaseModel):
    body: str = Field(min_length=1, max_length=2000)


# =====================================================================
# Health & Auth Endpoints
# =====================================================================
@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "buildos-api",
        "phase": 4,
        "whatsapp_enabled": is_whatsapp_enabled(),
        "cad_enabled": is_cad_enabled(),
        "ai_provider": os.environ.get("AI_PROVIDER", "local").strip().lower(),
    }


@app.post("/auth/login")
def login(body: LoginRequest):
    phone = normalize_phone(body.phone)
    with session() as db:
        user = db.execute(
            "SELECT id, name, phone, password_hash, role, language FROM users WHERE phone = %s",
            (phone,),
        ).fetchone()
    if not user or not bcrypt.checkpw(
        body.password.encode("utf-8")[:72], user["password_hash"].encode("utf-8")
    ):
        raise HTTPException(401, "Wrong phone number or password")

    token = jwt.encode(
        {
            "sub": str(user["id"]),
            "role": user["role"],
            "exp": int(time.time()) + JWT_EXPIRE_HOURS * 3600,
        },
        JWT_SECRET,
        algorithm="HS256",
    )
    return {
        "token": token,
        "user": {
            "id": user["id"],
            "name": user["name"],
            "phone": user["phone"],
            "role": user["role"],
            "language": user["language"],
        },
    }


@app.get("/auth/me")
def me(user=Depends(current_user)):
    return user


@app.patch("/auth/me/language")
def update_language(body: LanguageRequest, user=Depends(current_user)):
    with session(user["id"]) as db:
        db.execute(
            "UPDATE users SET language = %s WHERE id = %s", (body.language, user["id"])
        )
    return {"ok": True, "language": body.language}


# =====================================================================
# Team Management (Builder only)
# =====================================================================
@app.get("/users")
def list_users(user=Depends(builder_only)):
    with session(user["id"]) as db:
        return db.execute(
            """SELECT id, name, phone, role, language, created_at
               FROM users
               WHERE role <> 'builder'
               ORDER BY role, name"""
        ).fetchall()


@app.post("/users", status_code=201)
def create_user(body: NewUserRequest, user=Depends(builder_only)):
    phone = normalize_phone(body.phone)
    hashed = bcrypt.hashpw(body.password.encode("utf-8")[:72], bcrypt.gensalt()).decode("utf-8")
    try:
        with session(user["id"]) as db:
            created = db.execute(
                """INSERT INTO users (name, phone, password_hash, role, language)
                   VALUES (%s, %s, %s, %s, %s)
                   RETURNING id, name, phone, role, language, created_at""",
                (body.name.strip(), phone, hashed, body.role, body.language),
            ).fetchone()
    except psycopg.errors.UniqueViolation:
        raise HTTPException(409, "This phone number is already registered")
    return created


# =====================================================================
# Phase 2 Helpers: Promise Tracker & Budget Calculations
# =====================================================================
DELAY_REASONS = ("rain", "material", "labour", "other")


def compute_phase_schedule(phase: dict) -> dict:
    """Attach server-computed `delay_days`, `schedule_status`, and `is_overdue`."""
    today = date.today()
    planned_end = phase.get("planned_end")
    actual_end = phase.get("actual_end")
    status = phase.get("status") or "pending"

    delay_days = 0
    if status == "completed":
        if planned_end and actual_end and actual_end > planned_end:
            delay_days = (actual_end - planned_end).days
        schedule_status = "completed"
    elif status == "delayed":
        if planned_end and today > planned_end:
            delay_days = (today - planned_end).days
        else:
            delay_days = 1
        schedule_status = "delayed"
    elif planned_end and today > planned_end:
        delay_days = (today - planned_end).days
        schedule_status = "delayed"
    else:
        schedule_status = "on_track"

    enriched = dict(phase)
    enriched["delay_days"] = delay_days
    enriched["schedule_status"] = schedule_status
    enriched["is_overdue"] = bool(planned_end and status != "completed" and today > planned_end)
    return enriched


def compute_budget_summary(db, pid: int) -> dict:
    """Compute Builder-only budget cap vs material + labour spend."""
    fin = db.execute(
        "SELECT budget FROM project_finance WHERE project_id = %s", (pid,)
    ).fetchone()
    budget_cap = float(fin["budget"]) if fin and fin["budget"] is not None else 0.0

    mat_row = db.execute(
        "SELECT COALESCE(SUM(quantity * rate), 0) AS total FROM materials WHERE project_id = %s",
        (pid,),
    ).fetchone()
    material_spent = float(mat_row["total"] or 0)

    lab_row = db.execute(
        """SELECT COALESCE(SUM(
             CASE attendance
               WHEN 'present' THEN daily_wage
               WHEN 'half_day' THEN daily_wage * 0.5
               ELSE 0
             END
           ), 0) AS total
           FROM labour
           WHERE project_id = %s""",
        (pid,),
    ).fetchone()
    labour_spent = float(lab_row["total"] or 0)

    total_spent = material_spent + labour_spent
    remaining = budget_cap - total_spent
    percent_used = round((total_spent / budget_cap) * 100, 1) if budget_cap > 0 else 0.0
    is_exceeded = budget_cap > 0 and total_spent > budget_cap

    return {
        "budget_cap": round(budget_cap, 2),
        "material_spent": round(material_spent, 2),
        "labour_spent": round(labour_spent, 2),
        "total_spent": round(total_spent, 2),
        "remaining": round(remaining, 2),
        "percent_used": percent_used,
        "is_exceeded": is_exceeded,
        "over_by": round(total_spent - budget_cap, 2) if is_exceeded else 0.0,
        "whatsapp_enabled": is_whatsapp_enabled(),
    }


def maybe_alert_budget_exceeded(db, pid: int, project_name: str, builder_phone: str):
    summary = compute_budget_summary(db, pid)
    if summary["is_exceeded"]:
        msg = (
            f"BuildOS Alert: '{project_name}' exceeded its budget cap of "
            f"Rs.{summary['budget_cap']:,.0f}. Spent: Rs.{summary['total_spent']:,.0f} "
            f"(over by Rs.{summary['over_by']:,.0f})."
        )
        send_whatsapp_alert(db, pid, "budget_exceeded", builder_phone, msg)
    return summary


# =====================================================================
# Dashboard & Projects
# =====================================================================
@app.get("/dashboard")
def dashboard(user=Depends(current_user)):
    # One query for all roles: PostgreSQL RLS hides projects you are not on,
    # and hides `project_finance.budget`, `materials`, and `labour` from Engineers and Clients.
    with session(user["id"]) as db:
        projects = db.execute(
            """SELECT
                 p.id,
                 p.name,
                 p.location,
                 p.start_date,
                 p.end_date,
                 p.status,
                 p.created_at,
                 f.budget,
                 (SELECT count(*)::int FROM project_members pm WHERE pm.project_id = p.id) AS member_count,
                 (SELECT count(*)::int FROM daily_updates d WHERE d.project_id = p.id) AS update_count,
                 (SELECT count(*)::int FROM photos_files pf WHERE pf.project_id = p.id) AS photo_count,
                 (SELECT max(d.created_at) FROM daily_updates d WHERE d.project_id = p.id) AS last_update_at,
                 (SELECT count(*)::int FROM phases ph WHERE ph.project_id = p.id) AS phase_count
               FROM projects p
               LEFT JOIN project_finance f ON f.project_id = p.id
               ORDER BY p.id DESC"""
        ).fetchall()

        total_delayed = 0
        total_spent_all = 0.0
        for p in projects:
            phases = db.execute(
                "SELECT status, planned_end, actual_end FROM phases WHERE project_id = %s",
                (p["id"],),
            ).fetchall()
            delayed_count = sum(
                1 for ph in phases if compute_phase_schedule(ph)["schedule_status"] == "delayed"
            )
            p["delayed_phase_count"] = delayed_count
            p["schedule_status"] = "delayed" if delayed_count > 0 else "on_track"
            total_delayed += delayed_count

            if user["role"] == "builder":
                bs = compute_budget_summary(db, p["id"])
                p["total_spent"] = bs["total_spent"]
                p["is_budget_exceeded"] = bs["is_exceeded"]
                total_spent_all += bs["total_spent"]
            else:
                p.pop("budget", None)

        team_count = 0
        if user["role"] == "builder":
            team_count = db.execute(
                "SELECT count(*)::int AS c FROM users WHERE role <> 'builder'"
            ).fetchone()["c"]

    return {
        "user": user,
        "projects": projects,
        "summary": {
            "project_count": len(projects),
            "delayed_phase_count": total_delayed,
            "team_count": team_count if user["role"] == "builder" else None,
            "total_budget": (
                sum(float(p["budget"] or 0) for p in projects)
                if user["role"] == "builder"
                else None
            ),
            "total_spent": round(total_spent_all, 2) if user["role"] == "builder" else None,
        },
    }


@app.post("/projects", status_code=201)
def create_project(body: NewProjectRequest, user=Depends(builder_only)):
    if body.start_date and body.end_date and body.end_date < body.start_date:
        raise HTTPException(400, "End date cannot be before start date")

    with session(user["id"]) as db:
        pid = db.execute(
            """INSERT INTO projects (name, location, builder_id, start_date, end_date)
               VALUES (%s, %s, %s, %s, %s)
               RETURNING id""",
            (body.name.strip(), body.location.strip(), user["id"], body.start_date, body.end_date),
        ).fetchone()["id"]
        db.execute(
            "INSERT INTO project_finance (project_id, budget) VALUES (%s, %s)",
            (pid, body.budget),
        )
        log_activity(db, pid, user["id"], f"Created project '{body.name.strip()}'")
    return {"id": pid}


@app.get("/projects/{pid}")
def get_project(pid: int, user=Depends(current_user)):
    with session(user["id"]) as db:
        project = db.execute(
            """SELECT p.id, p.name, p.location, p.start_date, p.end_date, p.status, p.created_at, f.budget
               FROM projects p
               LEFT JOIN project_finance f ON f.project_id = p.id
               WHERE p.id = %s""",
            (pid,),
        ).fetchone()
        if not project:
            raise HTTPException(404, "Project not found")

        members = db.execute(
            """SELECT u.id, u.name, u.phone, u.role, pm.assigned_at
               FROM project_members pm
               JOIN users u ON u.id = pm.user_id
               WHERE pm.project_id = %s
               ORDER BY u.role, u.name""",
            (pid,),
        ).fetchall()

        builder = db.execute(
            """SELECT u.id, u.name, u.phone, u.role
               FROM projects p
               JOIN users u ON u.id = p.builder_id
               WHERE p.id = %s""",
            (pid,),
        ).fetchone()

    # Defense-in-depth: never expose budget key outside builder role
    if user["role"] != "builder":
        project.pop("budget", None)

    return {"project": project, "builder": builder, "members": members}


@app.post("/projects/{pid}/members", status_code=201)
def assign_member(pid: int, body: AssignMemberRequest, user=Depends(builder_only)):
    phone = normalize_phone(body.phone)
    with session(user["id"]) as db:
        ensure_project(db, pid)
        member = db.execute(
            "SELECT id, name, role FROM users WHERE phone = %s AND role <> 'builder'",
            (phone,),
        ).fetchone()
        if not member:
            raise HTTPException(404, "No engineer or client found with this phone number")

        inserted = db.execute(
            """INSERT INTO project_members (project_id, user_id)
               VALUES (%s, %s)
               ON CONFLICT DO NOTHING
               RETURNING user_id""",
            (pid, member["id"]),
        ).fetchone()
        if inserted:
            log_activity(
                db,
                pid,
                user["id"],
                f"Assigned {member['role']} '{member['name']}' to project",
            )
    return {"ok": True, "member": member, "already_assigned": inserted is None}


@app.delete("/projects/{pid}/members/{member_id}")
def remove_member(pid: int, member_id: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        member = db.execute(
            "SELECT name, role FROM users WHERE id = %s", (member_id,)
        ).fetchone()
        deleted = db.execute(
            """DELETE FROM project_members
               WHERE project_id = %s AND user_id = %s
               RETURNING user_id""",
            (pid, member_id),
        ).fetchone()
        if not deleted:
            raise HTTPException(404, "Member is not assigned to this project")
        if member:
            log_activity(
                db,
                pid,
                user["id"],
                f"Removed {member['role']} '{member['name']}' from project",
            )
    return {"ok": True}


# =====================================================================
# Activity Log (Builder only)
# =====================================================================
@app.get("/projects/{pid}/activity")
def list_activity(pid: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        return db.execute(
            """SELECT a.id, a.action, a.created_at, u.name, u.role
               FROM activity_log a
               LEFT JOIN users u ON u.id = a.user_id
               WHERE a.project_id = %s
               ORDER BY a.id DESC
               LIMIT 50""",
            (pid,),
        ).fetchall()


# =====================================================================
# Daily Updates & Site Photos
# =====================================================================
@app.get("/projects/{pid}/updates")
def list_updates(pid: int, user=Depends(current_user)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        return db.execute(
            """SELECT
                 d.id,
                 d.note,
                 d.created_at,
                 u.name,
                 u.role,
                 ARRAY(
                   SELECT id FROM photos_files pf
                   WHERE pf.update_id = d.id
                   ORDER BY pf.id
                 ) AS photos
               FROM daily_updates d
               JOIN users u ON u.id = d.author_id
               WHERE d.project_id = %s
               ORDER BY d.id DESC
               LIMIT 50""",
            (pid,),
        ).fetchall()


@app.post("/projects/{pid}/updates", status_code=201)
def create_update(
    pid: int,
    note: str = Form(""),
    client_uuid: str = Form(""),
    photos: list[UploadFile] = File(default=[]),
    user=Depends(current_user),
):
    if user["role"] not in ("engineer", "builder"):
        raise HTTPException(403, "Only the Builder or assigned Engineer can post site updates")

    clean_uuid = client_uuid.strip()[:100] or None
    if clean_uuid:
        with session(user["id"]) as db:
            ensure_project(db, pid)
            dup = db.execute(
                "SELECT id FROM daily_updates WHERE project_id = %s AND client_uuid = %s",
                (pid, clean_uuid),
            ).fetchone()
            if dup:
                return Response(
                    content=f'{{"id": {dup["id"]}, "photo_count": 0, "deduplicated": true}}',
                    media_type="application/json",
                    status_code=200,
                )

    clean_note = note.strip()
    valid_uploads = [p for p in photos if p and p.filename]
    if not clean_note and not valid_uploads:
        raise HTTPException(400, "Add a note or at least one site photo")
    if len(valid_uploads) > MAX_PHOTOS_PER_UPDATE:
        raise HTTPException(400, f"You can attach up to {MAX_PHOTOS_PER_UPDATE} photos per update")

    prepared_files = []
    for p in valid_uploads:
        data = p.file.read(MAX_PHOTO_BYTES + 1)
        if len(data) > MAX_PHOTO_BYTES:
            raise HTTPException(400, "Each photo must be under 8 MB")
        if data[:3] == b"\xff\xd8\xff":
            ext, mime = ".jpg", "image/jpeg"
        elif data[:4] == b"\x89PNG":
            ext, mime = ".png", "image/png"
        elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            ext, mime = ".webp", "image/webp"
        else:
            raise HTTPException(400, "Only JPG, PNG, and WebP photos are supported")

        key = f"{uuid.uuid4().hex}{ext}"
        safe_name = Path(p.filename).name[:120]
        prepared_files.append((key, safe_name, mime, len(data), data))

    written_paths: list[Path] = []
    try:
        with session(user["id"]) as db:
            ensure_project(db, pid)
            if clean_uuid:
                dup = db.execute(
                    "SELECT id FROM daily_updates WHERE project_id = %s AND client_uuid = %s",
                    (pid, clean_uuid),
                ).fetchone()
                if dup:
                    return Response(
                        content=f'{{"id": {dup["id"]}, "photo_count": 0, "deduplicated": true}}',
                        media_type="application/json",
                        status_code=200,
                    )
            did = db.execute(
                """INSERT INTO daily_updates (project_id, author_id, note, client_uuid)
                   VALUES (%s, %s, %s, %s)
                   RETURNING id""",
                (pid, user["id"], clean_note, clean_uuid),
            ).fetchone()["id"]

            for key, safe_name, mime, size_bytes, data in prepared_files:
                dest = (UPLOADS_DIR / key).resolve()
                if dest.parent != UPLOADS_DIR:
                    raise HTTPException(400, "Invalid upload path")
                dest.write_bytes(data)
                written_paths.append(dest)
                db.execute(
                    """INSERT INTO photos_files
                         (project_id, update_id, storage_key, original_name, mime_type, size_bytes, taken_at)
                       VALUES (%s, %s, %s, %s, %s, %s, now())""",
                    (pid, did, key, safe_name, mime, size_bytes),
                )

            photo_label = f" with {len(prepared_files)} photo(s)" if prepared_files else ""
            log_activity(db, pid, user["id"], f"Posted a daily site update{photo_label}")
    except Exception:
        for path in written_paths:
            path.unlink(missing_ok=True)
        raise

    anyio.from_thread.run(broadcast, pid, "update_created")
    return {"id": did, "photo_count": len(prepared_files)}


@app.get("/photos/{photo_id}")
def get_photo(photo_id: int, user=Depends(current_user)):
    with session(user["id"]) as db:
        row = db.execute(
            "SELECT storage_key, mime_type FROM photos_files WHERE id = %s", (photo_id,)
        ).fetchone()
    if not row:
        raise HTTPException(404, "Photo not found")

    target = (UPLOADS_DIR / row["storage_key"]).resolve()
    if target.parent != UPLOADS_DIR or not target.exists():
        raise HTTPException(404, "Photo file missing")
    return FileResponse(target, media_type=row["mime_type"])


# =====================================================================
# Real-time Project Chat (REST + WebSocket)
# =====================================================================
@app.get("/projects/{pid}/messages")
def list_messages(pid: int, user=Depends(current_user)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        rows = db.execute(
            """SELECT m.id, m.body, m.created_at, m.author_id, u.name, u.role
               FROM messages m
               JOIN users u ON u.id = m.author_id
               WHERE m.project_id = %s
               ORDER BY m.id DESC
               LIMIT 100""",
            (pid,),
        ).fetchall()
    return rows[::-1]


@app.post("/projects/{pid}/messages", status_code=201)
def send_message(pid: int, body: MessageRequest, user=Depends(current_user)):
    text = body.body.strip()
    if not text:
        raise HTTPException(400, "Message cannot be empty")
    with session(user["id"]) as db:
        ensure_project(db, pid)
        msg = db.execute(
            """INSERT INTO messages (project_id, author_id, body)
               VALUES (%s, %s, %s)
               RETURNING id, created_at""",
            (pid, user["id"], text),
        ).fetchone()
    anyio.from_thread.run(broadcast, pid, "message_created")
    return {"id": msg["id"], "created_at": msg["created_at"]}


@app.websocket("/projects/{pid}/chat")
async def project_chat_socket(ws: WebSocket, pid: int):
    await ws.accept()
    try:
        token = await ws.receive_text()
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        uid = int(payload["sub"])
        with session(uid) as db:
            ensure_project(db, pid)
    except WebSocketDisconnect:
        return
    except Exception:
        await ws.close(code=1008)
        return

    rooms.setdefault(pid, set()).add(ws)
    try:
        await ws.send_json({"type": "connected", "project_id": pid})
        while True:
            # Keep-alive pings from client
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        rooms.get(pid, set()).discard(ws)


# =====================================================================
# Phase 2: Promise Tracker (Phases)
# =====================================================================
class PhaseCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    planned_start: date | None = None
    planned_end: date | None = None
    actual_end: date | None = None
    progress_pct: int = Field(default=0, ge=0, le=100)
    status: Literal["pending", "in_progress", "completed", "delayed"] = "pending"
    delay_reason: Literal["rain", "material", "labour", "other"] | None = None
    delay_note: str = Field(default="", max_length=500)


class PhaseUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=150)
    planned_start: date | None = None
    planned_end: date | None = None
    actual_end: date | None = None
    progress_pct: int | None = Field(default=None, ge=0, le=100)
    status: Literal["pending", "in_progress", "completed", "delayed"] | None = None
    delay_reason: Literal["rain", "material", "labour", "other"] | None = None
    delay_note: str | None = Field(default=None, max_length=500)


@app.get("/projects/{pid}/phases")
def list_phases(pid: int, user=Depends(current_user)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        rows = db.execute(
            """SELECT id, project_id, name, planned_start, planned_end, actual_end,
                      progress_pct, status, delay_reason, delay_note, updated_at
               FROM phases
               WHERE project_id = %s
               ORDER BY planned_start NULLS LAST, id""",
            (pid,),
        ).fetchall()
    return [compute_phase_schedule(r) for r in rows]


@app.post("/projects/{pid}/phases", status_code=201)
def create_phase(pid: int, body: PhaseCreateRequest, user=Depends(builder_only)):
    if body.planned_start and body.planned_end and body.planned_end < body.planned_start:
        raise HTTPException(400, "Planned end date cannot be before planned start date")
    if body.status == "delayed" and not body.delay_reason:
        raise HTTPException(400, "A delay reason (rain, material, labour, or other) is required when a phase is delayed")
    if body.planned_end and body.planned_end < date.today() and body.status != "completed" and not body.delay_reason:
        raise HTTPException(400, "This phase is past its planned end date — please select a delay reason")

    progress = 100 if body.status == "completed" else body.progress_pct
    with session(user["id"]) as db:
        proj = ensure_project(db, pid)
        row = db.execute(
            """INSERT INTO phases
                 (project_id, name, planned_start, planned_end, actual_end, progress_pct, status, delay_reason, delay_note)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
               RETURNING id, project_id, name, planned_start, planned_end, actual_end,
                         progress_pct, status, delay_reason, delay_note, updated_at""",
            (
                pid,
                body.name.strip(),
                body.planned_start,
                body.planned_end,
                body.actual_end,
                progress,
                body.status,
                body.delay_reason,
                body.delay_note.strip(),
            ),
        ).fetchone()
        log_activity(db, pid, user["id"], f"Added phase '{body.name.strip()}'")
        enriched = compute_phase_schedule(row)
        if enriched["schedule_status"] == "delayed":
            msg = (
                f"BuildOS Delay Alert: Phase '{row['name']}' on '{proj['name']}' is "
                f"{enriched['delay_days']} day(s) delayed. Reason: {row['delay_reason'] or 'unspecified'}."
            )
            send_whatsapp_alert(db, pid, "phase_delayed", user["phone"], msg)
    anyio.from_thread.run(broadcast, pid, "phase_updated")
    return enriched


@app.patch("/projects/{pid}/phases/{phase_id}")
def update_phase(pid: int, phase_id: int, body: PhaseUpdateRequest, user=Depends(current_user)):
    if user["role"] not in ("builder", "engineer"):
        raise HTTPException(403, "Clients have view-only access to the timeline")

    with session(user["id"]) as db:
        proj = ensure_project(db, pid)
        existing = db.execute(
            """SELECT id, project_id, name, planned_start, planned_end, actual_end,
                      progress_pct, status, delay_reason, delay_note
               FROM phases
               WHERE id = %s AND project_id = %s""",
            (phase_id, pid),
        ).fetchone()
        if not existing:
            raise HTTPException(404, "Phase not found")

        new_name = body.name.strip() if (body.name is not None and user["role"] == "builder") else existing["name"]
        new_start = body.planned_start if (body.planned_start is not None and user["role"] == "builder") else existing["planned_start"]
        new_end = body.planned_end if (body.planned_end is not None and user["role"] == "builder") else existing["planned_end"]
        new_actual_end = body.actual_end if body.actual_end is not None else existing["actual_end"]
        new_status = body.status if body.status is not None else existing["status"]
        new_progress = body.progress_pct if body.progress_pct is not None else existing["progress_pct"]
        if new_status == "completed":
            new_progress = 100
            if new_actual_end is None:
                new_actual_end = date.today()
        new_reason = body.delay_reason if body.delay_reason is not None else existing["delay_reason"]
        new_note = body.delay_note.strip() if body.delay_note is not None else existing["delay_note"]

        if new_start and new_end and new_end < new_start:
            raise HTTPException(400, "Planned end date cannot be before planned start date")
        if new_status == "delayed" and not new_reason:
            raise HTTPException(400, "A delay reason (rain, material, labour, or other) is required when a phase is delayed")
        if new_end and new_end < date.today() and new_status != "completed" and not new_reason:
            raise HTTPException(400, "This phase is past its planned end date — please select a delay reason")

        if new_status != "delayed" and not (new_end and new_end < date.today() and new_status != "completed"):
            new_reason = None

        row = db.execute(
            """UPDATE phases
               SET name = %s, planned_start = %s, planned_end = %s, actual_end = %s,
                   progress_pct = %s, status = %s, delay_reason = %s, delay_note = %s,
                   updated_at = now()
               WHERE id = %s AND project_id = %s
               RETURNING id, project_id, name, planned_start, planned_end, actual_end,
                         progress_pct, status, delay_reason, delay_note, updated_at""",
            (
                new_name,
                new_start,
                new_end,
                new_actual_end,
                new_progress,
                new_status,
                new_reason,
                new_note,
                phase_id,
                pid,
            ),
        ).fetchone()

        enriched = compute_phase_schedule(row)
        log_activity(db, pid, user["id"], f"Updated phase '{new_name}' ({new_status}, {new_progress}%)")

        if enriched["schedule_status"] == "delayed" and (
            existing["status"] != "delayed" or existing["delay_reason"] != new_reason
        ):
            builder_row = db.execute(
                """SELECT u.phone FROM projects p JOIN users u ON u.id = p.builder_id WHERE p.id = %s""",
                (pid,),
            ).fetchone()
            msg = (
                f"BuildOS Delay Alert: Phase '{new_name}' on '{proj['name']}' is "
                f"{enriched['delay_days']} day(s) delayed. Reason: {new_reason or 'unspecified'}."
            )
            send_whatsapp_alert(db, pid, "phase_delayed", builder_row["phone"] if builder_row else "", msg)

    anyio.from_thread.run(broadcast, pid, "phase_updated")
    return enriched


@app.delete("/projects/{pid}/phases/{phase_id}")
def delete_phase(pid: int, phase_id: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            "DELETE FROM phases WHERE id = %s AND project_id = %s RETURNING name",
            (phase_id, pid),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Phase not found")
        log_activity(db, pid, user["id"], f"Deleted phase '{row['name']}'")
    anyio.from_thread.run(broadcast, pid, "phase_updated")
    return {"ok": True}


# =====================================================================
# Phase 2: Materials Stock (Builder only)
# =====================================================================
class MaterialCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    quantity: float = Field(ge=0)
    unit: str = Field(default="units", min_length=1, max_length=40)
    rate: float = Field(ge=0)
    supplier: str = Field(default="", max_length=120)
    low_stock_threshold: float = Field(default=0, ge=0)


class MaterialUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    quantity: float | None = Field(default=None, ge=0)
    unit: str | None = Field(default=None, min_length=1, max_length=40)
    rate: float | None = Field(default=None, ge=0)
    supplier: str | None = Field(default=None, max_length=120)
    low_stock_threshold: float | None = Field(default=None, ge=0)


@app.get("/projects/{pid}/materials")
def list_materials(pid: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        rows = db.execute(
            """SELECT id, project_id, name, quantity, unit, rate, supplier,
                      low_stock_threshold, created_at,
                      (quantity * rate) AS total_cost,
                      (low_stock_threshold > 0 AND quantity <= low_stock_threshold) AS is_low_stock
               FROM materials
               WHERE project_id = %s
               ORDER BY id DESC""",
            (pid,),
        ).fetchall()
    return rows


@app.post("/projects/{pid}/materials", status_code=201)
def add_material(pid: int, body: MaterialCreateRequest, user=Depends(builder_only)):
    with session(user["id"]) as db:
        proj = ensure_project(db, pid)
        row = db.execute(
            """INSERT INTO materials
                 (project_id, name, quantity, unit, rate, supplier, low_stock_threshold)
               VALUES (%s, %s, %s, %s, %s, %s, %s)
               RETURNING id, project_id, name, quantity, unit, rate, supplier,
                         low_stock_threshold, created_at,
                         (quantity * rate) AS total_cost,
                         (low_stock_threshold > 0 AND quantity <= low_stock_threshold) AS is_low_stock""",
            (
                pid,
                body.name.strip(),
                body.quantity,
                body.unit.strip(),
                body.rate,
                body.supplier.strip(),
                body.low_stock_threshold,
            ),
        ).fetchone()
        log_activity(db, pid, user["id"], f"Added material stock '{body.name.strip()}' ({body.quantity} {body.unit.strip()})")
        budget = maybe_alert_budget_exceeded(db, pid, proj["name"], user["phone"])
    return {"material": row, "budget": budget}


@app.patch("/projects/{pid}/materials/{mat_id}")
def update_material(pid: int, mat_id: int, body: MaterialUpdateRequest, user=Depends(builder_only)):
    with session(user["id"]) as db:
        proj = ensure_project(db, pid)
        existing = db.execute(
            "SELECT * FROM materials WHERE id = %s AND project_id = %s", (mat_id, pid)
        ).fetchone()
        if not existing:
            raise HTTPException(404, "Material not found")
        row = db.execute(
            """UPDATE materials
               SET name = %s, quantity = %s, unit = %s, rate = %s, supplier = %s, low_stock_threshold = %s
               WHERE id = %s AND project_id = %s
               RETURNING id, project_id, name, quantity, unit, rate, supplier,
                         low_stock_threshold, created_at,
                         (quantity * rate) AS total_cost,
                         (low_stock_threshold > 0 AND quantity <= low_stock_threshold) AS is_low_stock""",
            (
                body.name.strip() if body.name is not None else existing["name"],
                body.quantity if body.quantity is not None else existing["quantity"],
                body.unit.strip() if body.unit is not None else existing["unit"],
                body.rate if body.rate is not None else existing["rate"],
                body.supplier.strip() if body.supplier is not None else existing["supplier"],
                body.low_stock_threshold if body.low_stock_threshold is not None else existing["low_stock_threshold"],
                mat_id,
                pid,
            ),
        ).fetchone()
        budget = maybe_alert_budget_exceeded(db, pid, proj["name"], user["phone"])
    return {"material": row, "budget": budget}


@app.delete("/projects/{pid}/materials/{mat_id}")
def delete_material(pid: int, mat_id: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            "DELETE FROM materials WHERE id = %s AND project_id = %s RETURNING name",
            (mat_id, pid),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Material not found")
        log_activity(db, pid, user["id"], f"Removed material '{row['name']}'")
    return {"ok": True}


# =====================================================================
# Phase 2: Supplier Rate Comparison (Builder only)
# =====================================================================
class SupplierRateRequest(BaseModel):
    material_name: str = Field(min_length=1, max_length=120)
    supplier: str = Field(min_length=1, max_length=120)
    unit: str = Field(default="units", min_length=1, max_length=40)
    rate: float = Field(ge=0)
    contact_phone: str = Field(default="", max_length=30)


@app.get("/projects/{pid}/supplier-rates")
def list_supplier_rates(pid: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        return db.execute(
            """SELECT id, project_id, material_name, supplier, unit, rate, contact_phone, updated_at
               FROM supplier_rates
               WHERE project_id = %s
               ORDER BY lower(material_name), rate ASC""",
            (pid,),
        ).fetchall()


@app.post("/projects/{pid}/supplier-rates", status_code=201)
def add_supplier_rate(pid: int, body: SupplierRateRequest, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        return db.execute(
            """INSERT INTO supplier_rates (project_id, material_name, supplier, unit, rate, contact_phone)
               VALUES (%s, %s, %s, %s, %s, %s)
               RETURNING id, project_id, material_name, supplier, unit, rate, contact_phone, updated_at""",
            (
                pid,
                body.material_name.strip(),
                body.supplier.strip(),
                body.unit.strip(),
                body.rate,
                body.contact_phone.strip(),
            ),
        ).fetchone()


@app.delete("/projects/{pid}/supplier-rates/{rate_id}")
def delete_supplier_rate(pid: int, rate_id: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            "DELETE FROM supplier_rates WHERE id = %s AND project_id = %s RETURNING id",
            (rate_id, pid),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Supplier rate not found")
    return {"ok": True}


# =====================================================================
# Phase 2: Labour Attendance & Wages (Builder only)
# =====================================================================
class LabourCreateRequest(BaseModel):
    worker: str = Field(min_length=1, max_length=120)
    role_trade: str = Field(default="", max_length=80)
    work_date: date | None = None
    attendance: Literal["present", "half_day", "absent"] = "present"
    daily_wage: float = Field(ge=0)


class LabourUpdateRequest(BaseModel):
    attendance: Literal["present", "half_day", "absent"] | None = None
    daily_wage: float | None = Field(default=None, ge=0)
    role_trade: str | None = Field(default=None, max_length=80)


@app.get("/projects/{pid}/labour")
def list_labour(pid: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        return db.execute(
            """SELECT id, project_id, worker, role_trade, work_date, attendance, daily_wage,
                      CASE attendance
                        WHEN 'present' THEN daily_wage
                        WHEN 'half_day' THEN daily_wage * 0.5
                        ELSE 0
                      END AS earned_wage
               FROM labour
               WHERE project_id = %s
               ORDER BY work_date DESC, id DESC""",
            (pid,),
        ).fetchall()


@app.post("/projects/{pid}/labour", status_code=201)
def add_labour(pid: int, body: LabourCreateRequest, user=Depends(builder_only)):
    work_date = body.work_date or date.today()
    with session(user["id"]) as db:
        proj = ensure_project(db, pid)
        row = db.execute(
            """INSERT INTO labour (project_id, worker, role_trade, work_date, attendance, daily_wage)
               VALUES (%s, %s, %s, %s, %s, %s)
               RETURNING id, project_id, worker, role_trade, work_date, attendance, daily_wage,
                         CASE attendance
                           WHEN 'present' THEN daily_wage
                           WHEN 'half_day' THEN daily_wage * 0.5
                           ELSE 0
                         END AS earned_wage""",
            (pid, body.worker.strip(), body.role_trade.strip(), work_date, body.attendance, body.daily_wage),
        ).fetchone()
        log_activity(db, pid, user["id"], f"Logged attendance for '{body.worker.strip()}' ({body.attendance})")
        budget = maybe_alert_budget_exceeded(db, pid, proj["name"], user["phone"])
    return {"labour": row, "budget": budget}


@app.patch("/projects/{pid}/labour/{labour_id}")
def update_labour(pid: int, labour_id: int, body: LabourUpdateRequest, user=Depends(builder_only)):
    with session(user["id"]) as db:
        proj = ensure_project(db, pid)
        existing = db.execute(
            "SELECT * FROM labour WHERE id = %s AND project_id = %s", (labour_id, pid)
        ).fetchone()
        if not existing:
            raise HTTPException(404, "Labour entry not found")
        row = db.execute(
            """UPDATE labour
               SET attendance = %s, daily_wage = %s, role_trade = %s
               WHERE id = %s AND project_id = %s
               RETURNING id, project_id, worker, role_trade, work_date, attendance, daily_wage,
                         CASE attendance
                           WHEN 'present' THEN daily_wage
                           WHEN 'half_day' THEN daily_wage * 0.5
                           ELSE 0
                         END AS earned_wage""",
            (
                body.attendance if body.attendance is not None else existing["attendance"],
                body.daily_wage if body.daily_wage is not None else existing["daily_wage"],
                body.role_trade.strip() if body.role_trade is not None else existing["role_trade"],
                labour_id,
                pid,
            ),
        ).fetchone()
        budget = maybe_alert_budget_exceeded(db, pid, proj["name"], user["phone"])
    return {"labour": row, "budget": budget}


@app.delete("/projects/{pid}/labour/{labour_id}")
def delete_labour(pid: int, labour_id: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            "DELETE FROM labour WHERE id = %s AND project_id = %s RETURNING worker",
            (labour_id, pid),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Labour entry not found")
    return {"ok": True}


# =====================================================================
# Phase 2: Budget Summary & WhatsApp Notification Log (Builder only)
# =====================================================================
@app.get("/projects/{pid}/budget-summary")
def budget_summary(pid: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        return compute_budget_summary(db, pid)


@app.get("/projects/{pid}/notifications")
def list_notifications(pid: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        rows = db.execute(
            """SELECT id, event_type, recipient_phone, message_body, channel, status, created_at
               FROM notification_log
               WHERE project_id = %s
               ORDER BY id DESC
               LIMIT 30""",
            (pid,),
        ).fetchall()
    return {"whatsapp_enabled": is_whatsapp_enabled(), "notifications": rows}


# =====================================================================
# Phase 3: Local Material Rates (Editable, Builder only)
# =====================================================================
class RateCreateRequest(BaseModel):
    item_key: str = Field(min_length=1, max_length=60)
    name: str = Field(min_length=1, max_length=120)
    category: str = Field(default="material", max_length=40)
    unit: str = Field(default="units", max_length=30)
    rate: float = Field(ge=0)


class RateUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    unit: str | None = Field(default=None, min_length=1, max_length=30)
    rate: float | None = Field(default=None, ge=0)


@app.get("/rates")
def list_rates(user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_default_rates(db, user["id"])
        return db.execute(
            """SELECT id, item_key, name, category, unit, rate, updated_at
               FROM local_rates
               WHERE owner_id = %s
               ORDER BY category, name""",
            (user["id"],),
        ).fetchall()


@app.post("/rates", status_code=201)
def create_rate(body: RateCreateRequest, user=Depends(builder_only)):
    clean_key = re.sub(r"[^a-z0-9_]+", "_", body.item_key.strip().lower()).strip("_")
    if not clean_key:
        raise HTTPException(400, "Invalid item key")
    try:
        with session(user["id"]) as db:
            return db.execute(
                """INSERT INTO local_rates (owner_id, item_key, name, category, unit, rate)
                   VALUES (%s, %s, %s, %s, %s, %s)
                   RETURNING id, item_key, name, category, unit, rate, updated_at""",
                (user["id"], clean_key, body.name.strip(), body.category.strip(), body.unit.strip(), body.rate),
            ).fetchone()
    except psycopg.errors.UniqueViolation:
        raise HTTPException(409, "A rate with this item key already exists")


@app.patch("/rates/{rate_id}")
def update_rate(rate_id: int, body: RateUpdateRequest, user=Depends(builder_only)):
    with session(user["id"]) as db:
        existing = db.execute(
            "SELECT * FROM local_rates WHERE id = %s AND owner_id = %s",
            (rate_id, user["id"]),
        ).fetchone()
        if not existing:
            raise HTTPException(404, "Rate not found")
        return db.execute(
            """UPDATE local_rates
               SET name = %s, unit = %s, rate = %s, updated_at = now()
               WHERE id = %s AND owner_id = %s
               RETURNING id, item_key, name, category, unit, rate, updated_at""",
            (
                body.name.strip() if body.name is not None else existing["name"],
                body.unit.strip() if body.unit is not None else existing["unit"],
                body.rate if body.rate is not None else existing["rate"],
                rate_id,
                user["id"],
            ),
        ).fetchone()


@app.delete("/rates/{rate_id}")
def delete_rate(rate_id: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        row = db.execute(
            "DELETE FROM local_rates WHERE id = %s AND owner_id = %s RETURNING id",
            (rate_id, user["id"]),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Rate not found")
    return {"ok": True}


# =====================================================================
# Phase 3: AI Plan, Draft BOQ & 2D/3D Interface
# =====================================================================
class GeneratePlanRequest(BaseModel):
    prompt: str = Field(min_length=5, max_length=1000)


class UpdatePlanBoqRequest(BaseModel):
    boq_items: list[dict]


class ReviewPlanRequest(BaseModel):
    decision: Literal["approved", "changes_requested"]
    review_note: str = Field(default="", max_length=500)


def _sanitize_plan_for_role(row: dict, role: str) -> dict:
    item = dict(row)
    if role == "client":
        # Hide internal material unit rates & exact thumb-rule quantities from Client
        safe_items = []
        for b in item.get("boq_items") or []:
            safe_items.append(
                {
                    "name": b.get("name", ""),
                    "category": b.get("category", ""),
                }
            )
        item["boq_items"] = safe_items
    return item


@app.get("/projects/{pid}/plans")
def list_plans(pid: int, user=Depends(current_user)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        rows = db.execute(
            """SELECT pl.id, pl.project_id, pl.prompt, pl.requirements, pl.boq_items,
                      pl.estimated_total, pl.review_status, pl.approved_by, pl.approved_at,
                      pl.review_note, pl.cad_2d_status, pl.cad_3d_status, pl.created_at,
                      pl.updated_at, u.name AS approved_by_name
               FROM plans_boq pl
               LEFT JOIN users u ON u.id = pl.approved_by
               WHERE pl.project_id = %s
               ORDER BY pl.id DESC""",
            (pid,),
        ).fetchall()
    return [_sanitize_plan_for_role(r, user["role"]) for r in rows]


@app.post("/projects/{pid}/plans/generate", status_code=201)
def generate_plan(pid: int, body: GeneratePlanRequest, user=Depends(builder_only)):
    requirements = parse_prompt_to_requirements(body.prompt.strip())
    with session(user["id"]) as db:
        ensure_project(db, pid)
        ensure_default_rates(db, user["id"])
        rates = db.execute(
            "SELECT item_key, name, category, unit, rate FROM local_rates WHERE owner_id = %s",
            (user["id"],),
        ).fetchall()
        boq_items, total = build_draft_boq(requirements, rates)
        row = db.execute(
            """INSERT INTO plans_boq
                 (project_id, created_by, prompt, requirements, boq_items, estimated_total, review_status)
               VALUES (%s, %s, %s, %s, %s, %s, 'draft')
               RETURNING id, project_id, prompt, requirements, boq_items, estimated_total,
                         review_status, approved_by, approved_at, review_note,
                         cad_2d_status, cad_3d_status, created_at, updated_at""",
            (pid, user["id"], body.prompt.strip(), Json(requirements), Json(boq_items), total),
        ).fetchone()
        log_activity(db, pid, user["id"], f"Generated Draft plan & BOQ ({requirements['area_sqft']} sq ft)")
    anyio.from_thread.run(broadcast, pid, "plan_updated")
    return row


@app.patch("/projects/{pid}/plans/{plan_id}")
def update_plan_boq(pid: int, plan_id: int, body: UpdatePlanBoqRequest, user=Depends(builder_only)):
    cleaned_items = []
    total = 0.0
    for b in body.boq_items:
        qty = max(0.0, float(b.get("quantity", 0)))
        rate = max(0.0, float(b.get("rate", 0)))
        amount = round(qty * rate, 2)
        total += amount
        cleaned_items.append(
            {
                "item_key": str(b.get("item_key", "")),
                "name": str(b.get("name", "Item"))[:120],
                "category": str(b.get("category", "material"))[:40],
                "quantity": round(qty, 2),
                "unit": str(b.get("unit", "units"))[:30],
                "rate": round(rate, 2),
                "amount": amount,
            }
        )
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            """UPDATE plans_boq
               SET boq_items = %s, estimated_total = %s,
                   review_status = 'draft', approved_by = NULL, approved_at = NULL,
                   updated_at = now()
               WHERE id = %s AND project_id = %s
               RETURNING id, project_id, prompt, requirements, boq_items, estimated_total,
                         review_status, approved_by, approved_at, review_note,
                         cad_2d_status, cad_3d_status, created_at, updated_at""",
            (Json(cleaned_items), round(total, 2), plan_id, pid),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Plan not found")
        log_activity(db, pid, user["id"], f"Edited BOQ on plan #{plan_id} (reset to Draft)")
    anyio.from_thread.run(broadcast, pid, "plan_updated")
    return row


@app.delete("/projects/{pid}/plans/{plan_id}")
def delete_plan(pid: int, plan_id: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            "DELETE FROM plans_boq WHERE id = %s AND project_id = %s RETURNING id",
            (plan_id, pid),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Plan not found")
        log_activity(db, pid, user["id"], f"Deleted plan #{plan_id}")
    anyio.from_thread.run(broadcast, pid, "plan_updated")
    return {"ok": True}


@app.post("/projects/{pid}/plans/{plan_id}/review")
def review_plan(pid: int, plan_id: int, body: ReviewPlanRequest, user=Depends(current_user)):
    if user["role"] != "engineer":
        raise HTTPException(403, "Only the assigned Engineer can approve or request changes on a draft plan")
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            """UPDATE plans_boq
               SET review_status = %s,
                   approved_by = %s,
                   approved_at = now(),
                   review_note = %s,
                   updated_at = now()
               WHERE id = %s AND project_id = %s
               RETURNING id, project_id, prompt, requirements, boq_items, estimated_total,
                         review_status, approved_by, approved_at, review_note,
                         cad_2d_status, cad_3d_status, created_at, updated_at""",
            (body.decision, user["id"], body.review_note.strip(), plan_id, pid),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Plan not found")
        log_activity(db, pid, user["id"], f"Marked plan #{plan_id} as '{body.decision}'")
    anyio.from_thread.run(broadcast, pid, "plan_updated")
    row["approved_by_name"] = user["name"]
    return row


@app.post("/projects/{pid}/plans/{plan_id}/render-2d")
def render_plan_2d(pid: int, plan_id: int, user=Depends(current_user)):
    if user["role"] not in ("builder", "engineer"):
        raise HTTPException(403, "Only Builder or Engineer can request 2D renders")
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            "SELECT requirements FROM plans_boq WHERE id = %s AND project_id = %s",
            (plan_id, pid),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Plan not found")
        result = generate_2d_plan(row["requirements"])
        db.execute(
            "UPDATE plans_boq SET cad_2d_status = %s, updated_at = now() WHERE id = %s",
            (result["status"], plan_id),
        )
    return result


@app.post("/projects/{pid}/plans/{plan_id}/render-3d")
def render_plan_3d(pid: int, plan_id: int, user=Depends(current_user)):
    if user["role"] not in ("builder", "engineer"):
        raise HTTPException(403, "Only Builder or Engineer can request 3D renders")
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            "SELECT requirements FROM plans_boq WHERE id = %s AND project_id = %s",
            (plan_id, pid),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Plan not found")
        result = generate_3d_view(row["requirements"])
        db.execute(
            "UPDATE plans_boq SET cad_3d_status = %s, updated_at = now() WHERE id = %s",
            (result["status"], plan_id),
        )
    return result


@app.get("/projects/{pid}/plans/{plan_id}/quotation.pdf")
def download_quotation_pdf(pid: int, plan_id: int, user=Depends(current_user)):
    with session(user["id"]) as db:
        project = db.execute(
            "SELECT id, name, location FROM projects WHERE id = %s", (pid,)
        ).fetchone()
        if not project:
            raise HTTPException(404, "Project not found")
        plan = db.execute(
            "SELECT * FROM plans_boq WHERE id = %s AND project_id = %s", (plan_id, pid)
        ).fetchone()
        if not plan:
            raise HTTPException(404, "Plan not found")

    if user["role"] == "client" and plan["review_status"] != "approved":
        raise HTTPException(403, "Client quotation PDF is available after Engineer approval")

    pdf_bytes = build_quotation_pdf(
        project,
        plan,
        include_unit_rates=(user["role"] != "client"),
    )
    filename = f"buildos-quotation-plan-{plan_id}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# =====================================================================
# Phase 3: Client Approvals of Changes (with audit record)
# =====================================================================
class ApprovalCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=150)
    description: str = Field(default="", max_length=1000)
    cost_impact: float = Field(default=0)


class ApprovalDecideRequest(BaseModel):
    decision: Literal["approved", "rejected"]
    decision_note: str = Field(default="", max_length=500)


@app.get("/projects/{pid}/approvals")
def list_approvals(pid: int, user=Depends(current_user)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        return db.execute(
            """SELECT a.id, a.project_id, a.title, a.description, a.cost_impact, a.status,
                      a.decision_note, a.decided_by, a.decided_at, a.created_at,
                      req_u.name AS requested_by_name,
                      dec_u.name AS decided_by_name
               FROM approvals a
               LEFT JOIN users req_u ON req_u.id = a.requested_by
               LEFT JOIN users dec_u ON dec_u.id = a.decided_by
               WHERE a.project_id = %s
               ORDER BY a.id DESC""",
            (pid,),
        ).fetchall()


@app.post("/projects/{pid}/approvals", status_code=201)
def create_approval(pid: int, body: ApprovalCreateRequest, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            """INSERT INTO approvals (project_id, title, description, cost_impact, requested_by)
               VALUES (%s, %s, %s, %s, %s)
               RETURNING id, project_id, title, description, cost_impact, status,
                         decision_note, decided_by, decided_at, created_at""",
            (pid, body.title.strip(), body.description.strip(), body.cost_impact, user["id"]),
        ).fetchone()
        log_activity(db, pid, user["id"], f"Requested client approval for '{body.title.strip()}'")
    anyio.from_thread.run(broadcast, pid, "approval_updated")
    return row


@app.post("/projects/{pid}/approvals/{approval_id}/decide")
def decide_approval(pid: int, approval_id: int, body: ApprovalDecideRequest, user=Depends(current_user)):
    if user["role"] != "client":
        raise HTTPException(403, "Only the Client can approve or reject change requests")
    with session(user["id"]) as db:
        ensure_project(db, pid)
        existing = db.execute(
            "SELECT id, status, title FROM approvals WHERE id = %s AND project_id = %s",
            (approval_id, pid),
        ).fetchone()
        if not existing:
            raise HTTPException(404, "Approval request not found")
        if existing["status"] != "pending":
            raise HTTPException(400, "This approval request has already been decided")
        row = db.execute(
            """UPDATE approvals
               SET status = %s, decided_by = %s, decided_at = now(), decision_note = %s
               WHERE id = %s AND project_id = %s
               RETURNING id, project_id, title, description, cost_impact, status,
                         decision_note, decided_by, decided_at, created_at""",
            (body.decision, user["id"], body.decision_note.strip(), approval_id, pid),
        ).fetchone()
        log_activity(db, pid, user["id"], f"Client {body.decision} change '{existing['title']}'")
    anyio.from_thread.run(broadcast, pid, "approval_updated")
    return row


# =====================================================================
# Phase 3: Milestone Invoices & Payment Status (Builder + Client read)
# =====================================================================
class InvoiceCreateRequest(BaseModel):
    milestone: str = Field(min_length=1, max_length=150)
    amount: float = Field(ge=0)
    due_date: date | None = None
    invoice_number: str = Field(default="", max_length=40)


class InvoiceUpdateRequest(BaseModel):
    status: Literal["due", "paid", "overdue"] | None = None
    payment_note: str | None = Field(default=None, max_length=300)
    amount: float | None = Field(default=None, ge=0)
    due_date: date | None = None


@app.get("/projects/{pid}/invoices")
def list_invoices(pid: int, user=Depends(current_user)):
    if user["role"] == "engineer":
        raise HTTPException(403, "Engineers do not have access to invoices")
    with session(user["id"]) as db:
        ensure_project(db, pid)
        return db.execute(
            """SELECT id, project_id, invoice_number, milestone, amount, due_date,
                      status, paid_at, payment_note, created_at
               FROM payments_invoices
               WHERE project_id = %s
               ORDER BY id DESC""",
            (pid,),
        ).fetchall()


@app.post("/projects/{pid}/invoices", status_code=201)
def create_invoice(pid: int, body: InvoiceCreateRequest, user=Depends(builder_only)):
    inv_no = body.invoice_number.strip() or f"INV-{pid}-{int(time.time()) % 100000}"
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            """INSERT INTO payments_invoices (project_id, invoice_number, milestone, amount, due_date, status)
               VALUES (%s, %s, %s, %s, %s, 'due')
               RETURNING id, project_id, invoice_number, milestone, amount, due_date,
                         status, paid_at, payment_note, created_at""",
            (pid, inv_no, body.milestone.strip(), body.amount, body.due_date),
        ).fetchone()
        log_activity(db, pid, user["id"], f"Created invoice {inv_no} for '{body.milestone.strip()}'")
    return row


@app.patch("/projects/{pid}/invoices/{inv_id}")
def update_invoice(pid: int, inv_id: int, body: InvoiceUpdateRequest, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        existing = db.execute(
            "SELECT * FROM payments_invoices WHERE id = %s AND project_id = %s",
            (inv_id, pid),
        ).fetchone()
        if not existing:
            raise HTTPException(404, "Invoice not found")
        new_status = body.status if body.status is not None else existing["status"]
        paid_at_sql = "now()" if new_status == "paid" and existing["status"] != "paid" else (
            "NULL" if new_status != "paid" else "paid_at"
        )
        row = db.execute(
            f"""UPDATE payments_invoices
                SET status = %s,
                    payment_note = %s,
                    amount = %s,
                    due_date = %s,
                    paid_at = {paid_at_sql}
                WHERE id = %s AND project_id = %s
                RETURNING id, project_id, invoice_number, milestone, amount, due_date,
                          status, paid_at, payment_note, created_at""",
            (
                new_status,
                body.payment_note.strip() if body.payment_note is not None else existing["payment_note"],
                body.amount if body.amount is not None else existing["amount"],
                body.due_date if body.due_date is not None else existing["due_date"],
                inv_id,
                pid,
            ),
        ).fetchone()
    return row


@app.delete("/projects/{pid}/invoices/{inv_id}")
def delete_invoice(pid: int, inv_id: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            "DELETE FROM payments_invoices WHERE id = %s AND project_id = %s RETURNING id",
            (inv_id, pid),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Invoice not found")
    return {"ok": True}


# =====================================================================
# Phase 3: Document Locker
# =====================================================================
MAX_DOC_BYTES = 10 * 1024 * 1024  # 10 MB
DOCS_DIR = (UPLOADS_DIR / "docs").resolve()
DOCS_DIR.mkdir(parents=True, exist_ok=True)


@app.get("/projects/{pid}/documents")
def list_documents(pid: int, user=Depends(current_user)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        return db.execute(
            """SELECT d.id, d.project_id, d.title, d.category, d.original_name,
                      d.mime_type, d.size_bytes, d.visibility, d.created_at,
                      u.name AS uploaded_by_name, u.role AS uploaded_by_role
               FROM documents d
               JOIN users u ON u.id = d.uploaded_by
               WHERE d.project_id = %s
               ORDER BY d.id DESC""",
            (pid,),
        ).fetchall()


@app.post("/projects/{pid}/documents", status_code=201)
def upload_document(
    pid: int,
    title: str = Form(...),
    category: Literal["plan", "contract", "permit", "invoice", "report", "other"] = Form("other"),
    visibility: Literal["shared", "builder_only"] = Form("shared"),
    file: UploadFile = File(...),
    user=Depends(current_user),
):
    if user["role"] not in ("builder", "engineer"):
        raise HTTPException(403, "Clients have view-only access to the document locker")
    if user["role"] == "engineer":
        visibility = "shared"

    data = file.file.read(MAX_DOC_BYTES + 1)
    if len(data) > MAX_DOC_BYTES:
        raise HTTPException(400, "Document must be under 10 MB")
    if data[:4] == b"%PDF":
        ext, mime = ".pdf", "application/pdf"
    elif data[:3] == b"\xff\xd8\xff":
        ext, mime = ".jpg", "image/jpeg"
    elif data[:4] == b"\x89PNG":
        ext, mime = ".png", "image/png"
    else:
        raise HTTPException(400, "Only PDF, JPG, and PNG documents are supported")

    key = f"{uuid.uuid4().hex}{ext}"
    dest = (DOCS_DIR / key).resolve()
    if dest.parent != DOCS_DIR:
        raise HTTPException(400, "Invalid upload path")
    dest.write_bytes(data)

    try:
        with session(user["id"]) as db:
            ensure_project(db, pid)
            row = db.execute(
                """INSERT INTO documents
                     (project_id, uploaded_by, title, category, storage_key, original_name, mime_type, size_bytes, visibility)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                   RETURNING id, project_id, title, category, original_name, mime_type, size_bytes, visibility, created_at""",
                (
                    pid,
                    user["id"],
                    title.strip()[:150],
                    category,
                    key,
                    Path(file.filename or f"document{ext}").name[:120],
                    mime,
                    len(data),
                    visibility,
                ),
            ).fetchone()
            log_activity(db, pid, user["id"], f"Uploaded document '{title.strip()}'")
    except Exception:
        dest.unlink(missing_ok=True)
        raise
    return row


@app.get("/documents/{doc_id}/download")
def download_document(doc_id: int, user=Depends(current_user)):
    with session(user["id"]) as db:
        row = db.execute(
            "SELECT storage_key, original_name, mime_type FROM documents WHERE id = %s",
            (doc_id,),
        ).fetchone()
    if not row:
        raise HTTPException(404, "Document not found")
    target = (DOCS_DIR / row["storage_key"]).resolve()
    if target.parent != DOCS_DIR or not target.exists():
        raise HTTPException(404, "Document file missing")
    return FileResponse(target, media_type=row["mime_type"], filename=row["original_name"])


@app.delete("/projects/{pid}/documents/{doc_id}")
def delete_document(pid: int, doc_id: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        row = db.execute(
            "DELETE FROM documents WHERE id = %s AND project_id = %s RETURNING storage_key",
            (doc_id, pid),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Document not found")
    target = (DOCS_DIR / row["storage_key"]).resolve()
    if target.parent == DOCS_DIR:
        target.unlink(missing_ok=True)
    return {"ok": True}


# =====================================================================
# Phase 4: Builder Exports (Excel .xlsx & Tally .xml)
# =====================================================================
@app.get("/projects/{pid}/export/excel")
def export_excel(pid: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        project = db.execute(
            "SELECT id, name, location FROM projects WHERE id = %s", (pid,)
        ).fetchone()
        if not project:
            raise HTTPException(404, "Project not found")
        phases_raw = db.execute(
            """SELECT name, planned_start, planned_end, actual_end, progress_pct, status, delay_reason, delay_note
               FROM phases WHERE project_id = %s ORDER BY planned_start NULLS LAST, id""",
            (pid,),
        ).fetchall()
        phases = [compute_phase_schedule(r) for r in phases_raw]
        materials = db.execute(
            """SELECT id, name, quantity, unit, rate, supplier, created_at,
                      (quantity * rate) AS total_cost,
                      (low_stock_threshold > 0 AND quantity <= low_stock_threshold) AS is_low_stock
               FROM materials WHERE project_id = %s ORDER BY id DESC""",
            (pid,),
        ).fetchall()
        labour = db.execute(
            """SELECT id, worker, role_trade, work_date, attendance, daily_wage,
                      CASE attendance WHEN 'present' THEN daily_wage WHEN 'half_day' THEN daily_wage * 0.5 ELSE 0 END AS earned_wage
               FROM labour WHERE project_id = %s ORDER BY work_date DESC, id DESC""",
            (pid,),
        ).fetchall()
        invoices = db.execute(
            """SELECT id, invoice_number, milestone, amount, due_date, status, paid_at, created_at
               FROM payments_invoices WHERE project_id = %s ORDER BY id DESC""",
            (pid,),
        ).fetchall()
        bs = compute_budget_summary(db, pid)

    xlsx_bytes = build_excel_export(project, phases, materials, labour, invoices, bs)
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="buildos-project-{pid}.xlsx"'},
    )


@app.get("/projects/{pid}/export/tally")
def export_tally(pid: int, user=Depends(builder_only)):
    with session(user["id"]) as db:
        project = db.execute(
            "SELECT id, name, location FROM projects WHERE id = %s", (pid,)
        ).fetchone()
        if not project:
            raise HTTPException(404, "Project not found")
        materials = db.execute(
            """SELECT id, name, quantity, unit, rate, supplier, created_at, (quantity * rate) AS total_cost
               FROM materials WHERE project_id = %s ORDER BY id""",
            (pid,),
        ).fetchall()
        labour = db.execute(
            """SELECT id, worker, work_date, attendance,
                      CASE attendance WHEN 'present' THEN daily_wage WHEN 'half_day' THEN daily_wage * 0.5 ELSE 0 END AS earned_wage
               FROM labour WHERE project_id = %s ORDER BY work_date, id""",
            (pid,),
        ).fetchall()
        invoices = db.execute(
            """SELECT id, invoice_number, milestone, amount, due_date, status, created_at
               FROM payments_invoices WHERE project_id = %s ORDER BY id""",
            (pid,),
        ).fetchall()

    xml_bytes = build_tally_xml(project, materials, labour, invoices)
    return Response(
        content=xml_bytes,
        media_type="application/xml",
        headers={"Content-Disposition": f'attachment; filename="buildos-tally-project-{pid}.xml"'},
    )


# =====================================================================
# Phase 4: Weekly Client Summary (NO cost details ever included)
# =====================================================================
class GenerateSummaryRequest(BaseModel):
    language: Literal["en", "ta"] = "en"


@app.get("/projects/{pid}/weekly-summaries")
def list_weekly_summaries(pid: int, user=Depends(current_user)):
    with session(user["id"]) as db:
        ensure_project(db, pid)
        return db.execute(
            """SELECT id, project_id, week_start, week_end, language, summary_text, highlights, created_at
               FROM weekly_summaries
               WHERE project_id = %s
               ORDER BY id DESC
               LIMIT 20""",
            (pid,),
        ).fetchall()


@app.post("/projects/{pid}/weekly-summaries/generate", status_code=201)
def create_weekly_summary(pid: int, body: GenerateSummaryRequest, user=Depends(builder_only)):
    today = date.today()
    week_start = today - timedelta(days=6)
    with session(user["id"]) as db:
        proj = ensure_project(db, pid)
        phases_raw = db.execute(
            """SELECT name, planned_end, actual_end, progress_pct, status, delay_reason
               FROM phases WHERE project_id = %s ORDER BY planned_start NULLS LAST, id""",
            (pid,),
        ).fetchall()
        phases = [compute_phase_schedule(r) for r in phases_raw]
        updates = db.execute(
            """SELECT note, created_at FROM daily_updates
               WHERE project_id = %s AND created_at >= %s
               ORDER BY id DESC LIMIT 30""",
            (pid, week_start),
        ).fetchall()
        photo_count = db.execute(
            """SELECT count(*)::int AS c FROM photos_files
               WHERE project_id = %s AND taken_at >= %s""",
            (pid, week_start),
        ).fetchone()["c"]

        summary_text, highlights = generate_weekly_summary(
            proj["name"], phases, updates, photo_count, body.language
        )
        row = db.execute(
            """INSERT INTO weekly_summaries
                 (project_id, week_start, week_end, language, summary_text, highlights, generated_by)
               VALUES (%s, %s, %s, %s, %s, %s, %s)
               RETURNING id, project_id, week_start, week_end, language, summary_text, highlights, created_at""",
            (pid, week_start, today, body.language, summary_text, Json(highlights), user["id"]),
        ).fetchone()
        log_activity(db, pid, user["id"], f"Generated weekly client summary ({body.language.upper()})")
    anyio.from_thread.run(broadcast, pid, "summary_updated")
    return row
