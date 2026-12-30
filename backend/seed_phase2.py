"""
Seed Phase 2 demo data onto the existing Sundaram Residence project.
Idempotent: skips inserting if phases already exist for the demo project.
"""

from datetime import date, timedelta
import os
import sys

import psycopg
from dotenv import load_dotenv

from whatsapp import send_whatsapp_alert

load_dotenv()


def main():
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        print("Error: DATABASE_URL is not set.")
        sys.exit(1)

    with psycopg.connect(db_url) as db:
        builder = db.execute("SELECT id, phone FROM users WHERE phone = '9000000001'").fetchone()
        if not builder:
            print("Run seed_demo.py first.")
            sys.exit(1)

        builder_id, builder_phone = builder
        db.execute("SELECT set_config('app.user_id', %s, true)", (str(builder_id),))

        project = db.execute(
            "SELECT id, name FROM projects WHERE name = 'Sundaram Residence (1200 sq ft)'"
        ).fetchone()
        if not project:
            print("Demo project not found. Run seed_demo.py first.")
            sys.exit(1)

        pid, project_name = project
        existing_phases = db.execute(
            "SELECT count(*) FROM phases WHERE project_id = %s", (pid,)
        ).fetchone()[0]
        if existing_phases > 0:
            print("Phase 2 demo data already exists. Nothing added.")
            return

        today = date.today()

        # 1. Phases: completed, delayed (reason: rain), on track, pending
        db.execute(
            """INSERT INTO phases (project_id, name, planned_start, planned_end, actual_end, progress_pct, status, delay_reason, delay_note)
               VALUES
                 (%s, 'Foundation & Excavation', %s, %s, %s, 100, 'completed', NULL, ''),
                 (%s, 'Plinth Beam & Brickwork', %s, %s, NULL, 60, 'delayed', 'rain', 'Heavy monsoon rain paused curing for 3 days.'),
                 (%s, 'Roof Slab Shuttering', %s, %s, NULL, 25, 'in_progress', NULL, ''),
                 (%s, 'Plumbing & Electrical Rough-In', %s, %s, NULL, 0, 'pending', NULL, '')""",
            (
                pid, today - timedelta(days=20), today - timedelta(days=8), today - timedelta(days=9),
                pid, today - timedelta(days=10), today - timedelta(days=3),
                pid, today + timedelta(days=1), today + timedelta(days=18),
                pid, today + timedelta(days=19), today + timedelta(days=35),
            ),
        )

        # Log a disabled WhatsApp alert for the delayed demo phase
        send_whatsapp_alert(
            db,
            pid,
            "phase_delayed",
            builder_phone,
            f"BuildOS Delay Alert: Phase 'Plinth Beam & Brickwork' on '{project_name}' is 3 day(s) delayed. Reason: rain.",
        )

        # 2. Material stock (Builder only)
        db.execute(
            """INSERT INTO materials (project_id, name, quantity, unit, rate, supplier, low_stock_threshold)
               VALUES
                 (%s, 'OPC 53 Cement', 120, 'bags', 390, 'Sri Murugan Traders', 40),
                 (%s, 'TMT Steel 12mm', 2500, 'kg', 68, 'Chennai Steel Hub', 500),
                 (%s, 'M-Sand', 18, 'units', 4200, 'Kaveri Aggregates', 20)""",
            (pid, pid, pid),
        )

        # 3. Supplier rate comparison (Builder only)
        db.execute(
            """INSERT INTO supplier_rates (project_id, material_name, supplier, unit, rate, contact_phone)
               VALUES
                 (%s, 'OPC 53 Cement', 'Sri Murugan Traders', 'bags', 390, '9840100101'),
                 (%s, 'OPC 53 Cement', 'Apex Build Supply', 'bags', 405, '9840100102'),
                 (%s, 'TMT Steel 12mm', 'Chennai Steel Hub', 'kg', 68, '9840100201'),
                 (%s, 'TMT Steel 12mm', 'Metro Steels', 'kg', 66, '9840100202')""",
            (pid, pid, pid, pid),
        )

        # 4. Labour attendance & wages (Builder only)
        db.execute(
            """INSERT INTO labour (project_id, worker, role_trade, work_date, attendance, daily_wage)
               VALUES
                 (%s, 'Suresh M', 'Mason', %s, 'present', 950),
                 (%s, 'Ravi K', 'Bar Bender', %s, 'present', 850),
                 (%s, 'Velu P', 'Helper', %s, 'half_day', 600),
                 (%s, 'Mani S', 'Mason', %s, 'absent', 950)""",
            (pid, today, pid, today, pid, today, pid, today),
        )

    print("Phase 2 demo data seeded successfully!")


if __name__ == "__main__":
    main()
