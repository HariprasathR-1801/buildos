"""
Seed Phase 3 demo data onto the Sundaram Residence project (idempotent).
Adds default local rates, 1 Draft AI plan/BOQ, 1 pending Client approval,
3 milestone invoices, and 1 sample shared PDF in the Document Locker.
"""

from datetime import date, timedelta
from pathlib import Path
import os
import sys
import uuid

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Json
from dotenv import load_dotenv

from ai_planner import build_draft_boq, ensure_default_rates, parse_prompt_to_requirements
from pdf_export import build_quotation_pdf

load_dotenv()


def main():
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        print("Error: DATABASE_URL is not set.")
        sys.exit(1)

    with psycopg.connect(db_url, row_factory=dict_row) as db:
        builder = db.execute("SELECT id FROM users WHERE phone = '9000000001'").fetchone()
        if not builder:
            print("Run seed_demo.py first.")
            sys.exit(1)
        builder_id = builder["id"]
        db.execute("SELECT set_config('app.user_id', %s, true)", (str(builder_id),))

        project = db.execute(
            "SELECT id, name, location FROM projects WHERE name = 'Sundaram Residence (1200 sq ft)'"
        ).fetchone()
        if not project:
            print("Demo project not found.")
            sys.exit(1)
        pid = project["id"]

        # 1. Default local rates
        ensure_default_rates(db, builder_id)

        # 2. Sample Draft AI plan & BOQ
        existing_plans = db.execute(
            "SELECT count(*) AS c FROM plans_boq WHERE project_id = %s", (pid,)
        ).fetchone()["c"]
        if existing_plans == 0:
            prompt = "1200 sq ft, 2 bedroom, east facing"
            req = parse_prompt_to_requirements(prompt)
            rates = db.execute(
                "SELECT item_key, name, category, unit, rate FROM local_rates WHERE owner_id = %s",
                (builder_id,),
            ).fetchall()
            boq_items, total = build_draft_boq(req, rates)
            plan = db.execute(
                """INSERT INTO plans_boq
                     (project_id, created_by, prompt, requirements, boq_items, estimated_total, review_status)
                   VALUES (%s, %s, %s, %s, %s, %s, 'draft')
                   RETURNING *""",
                (pid, builder_id, prompt, Json(req), Json(boq_items), total),
            ).fetchone()

            # Save a sample shared Quotation PDF into the document locker
            docs_dir = Path(__file__).parent / "uploads" / "docs"
            docs_dir.mkdir(parents=True, exist_ok=True)
            pdf_bytes = build_quotation_pdf(project, plan, include_unit_rates=False)
            key = f"{uuid.uuid4().hex}.pdf"
            (docs_dir / key).write_bytes(pdf_bytes)
            db.execute(
                """INSERT INTO documents
                     (project_id, uploaded_by, title, category, storage_key, original_name, mime_type, size_bytes, visibility)
                   VALUES (%s, %s, %s, 'plan', %s, 'sundaram-draft-summary.pdf', 'application/pdf', %s, 'shared')""",
                (pid, builder_id, "Draft Project Scope Summary", key, len(pdf_bytes)),
            )

        # 3. Sample pending Client approval
        existing_appr = db.execute(
            "SELECT count(*) AS c FROM approvals WHERE project_id = %s", (pid,)
        ).fetchone()["c"]
        if existing_appr == 0:
            db.execute(
                """INSERT INTO approvals (project_id, title, description, cost_impact, requested_by)
                   VALUES (%s, 'Upgrade kitchen tiles to granite finish',
                           'Switch standard vitrified kitchen counter & backsplash to black galaxy granite.',
                           35000, %s)""",
                (pid, builder_id),
            )

        # 4. Sample milestone invoices
        existing_inv = db.execute(
            "SELECT count(*) AS c FROM payments_invoices WHERE project_id = %s", (pid,)
        ).fetchone()["c"]
        if existing_inv == 0:
            today = date.today()
            db.execute(
                """INSERT INTO payments_invoices (project_id, invoice_number, milestone, amount, due_date, status, paid_at)
                   VALUES
                     (%s, 'INV-101', 'Booking & Foundation Advance (20%%)', 480000, %s, 'paid', now()),
                     (%s, 'INV-102', 'Plinth Beam Completion (25%%)', 600000, %s, 'due', NULL),
                     (%s, 'INV-103', 'Roof Slab Casting (25%%)', 600000, %s, 'due', NULL)""",
                (pid, today - timedelta(days=12), pid, today + timedelta(days=5), pid, today + timedelta(days=25)),
            )

    print("Phase 3 demo data seeded successfully!")


if __name__ == "__main__":
    main()
