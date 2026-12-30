"""
Seed demo data for BuildOS Phase 1 so you can test all 3 roles immediately.

Creates:
  Builder : Aravind Kumar  | phone: 9000000001 | password: password123
  Engineer: Karthik Raj    | phone: 9000000002 | password: password123
  Client  : Priya Sundaram | phone: 9000000003 | password: password123

Usage:
  cd backend
  python seed_demo.py
"""

from datetime import date, timedelta
import os
import sys

import bcrypt
import psycopg
from dotenv import load_dotenv

load_dotenv()


def hash_pw(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def main():
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        print("Error: DATABASE_URL is not set. Copy .env.example to .env first.")
        sys.exit(1)

    pw = hash_pw("password123")

    with psycopg.connect(db_url) as db:
        # 1. Users
        builder_id = db.execute(
            """INSERT INTO users (name, phone, password_hash, role, language)
               VALUES ('Aravind Kumar', '9000000001', %s, 'builder', 'en')
               ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name
               RETURNING id""",
            (pw,),
        ).fetchone()[0]

        engineer_id = db.execute(
            """INSERT INTO users (name, phone, password_hash, role, language)
               VALUES ('Karthik Raj', '9000000002', %s, 'engineer', 'ta')
               ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name
               RETURNING id""",
            (pw,),
        ).fetchone()[0]

        client_id = db.execute(
            """INSERT INTO users (name, phone, password_hash, role, language)
               VALUES ('Priya Sundaram', '9000000003', %s, 'client', 'en')
               ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name
               RETURNING id""",
            (pw,),
        ).fetchone()[0]

        # Set builder context so RLS allows creating project rows
        db.execute("SELECT set_config('app.user_id', %s, true)", (str(builder_id),))

        existing = db.execute(
            "SELECT id FROM projects WHERE name = 'Sundaram Residence (1200 sq ft)'"
        ).fetchone()
        if existing:
            print("Demo project already exists. Nothing added.")
            return

        start = date.today() - timedelta(days=14)
        end = start + timedelta(days=90)

        pid = db.execute(
            """INSERT INTO projects (name, location, builder_id, start_date, end_date, status)
               VALUES ('Sundaram Residence (1200 sq ft)', 'Anna Nagar, Chennai', %s, %s, %s, 'active')
               RETURNING id""",
            (builder_id, start, end),
        ).fetchone()[0]

        db.execute(
            "INSERT INTO project_finance (project_id, budget) VALUES (%s, %s)",
            (pid, 2400000),
        )
        db.execute(
            "INSERT INTO project_members (project_id, user_id) VALUES (%s, %s), (%s, %s)",
            (pid, engineer_id, pid, client_id),
        )

        # Sample activity log
        db.execute(
            "INSERT INTO activity_log (project_id, user_id, action) VALUES (%s, %s, %s)",
            (pid, builder_id, "Created demo project 'Sundaram Residence (1200 sq ft)'"),
        )
        db.execute(
            "INSERT INTO activity_log (project_id, user_id, action) VALUES (%s, %s, %s)",
            (pid, builder_id, "Assigned Engineer Karthik Raj and Client Priya Sundaram"),
        )

        # Sample daily update posted by Engineer
        db.execute("SELECT set_config('app.user_id', %s, true)", (str(engineer_id),))
        db.execute(
            """INSERT INTO daily_updates (project_id, author_id, note)
               VALUES (%s, %s, %s)""",
            (
                pid,
                engineer_id,
                "Foundation excavation completed. Footing steel reinforcement checked and ready for PCC tomorrow morning.",
            ),
        )
        db.execute(
            """INSERT INTO messages (project_id, author_id, body)
               VALUES (%s, %s, %s)""",
            (pid, engineer_id, "Vanakkam! Excavation work finished cleanly today. Curing water tank is arranged."),
        )

        # Reply from Builder and Client
        db.execute("SELECT set_config('app.user_id', %s, true)", (str(builder_id),))
        db.execute(
            """INSERT INTO messages (project_id, author_id, body)
               VALUES (%s, %s, %s)""",
            (pid, builder_id, "Great work Karthik. Cement delivery arrives at 8 AM tomorrow."),
        )
        db.execute("SELECT set_config('app.user_id', %s, true)", (str(client_id),))
        db.execute(
            """INSERT INTO messages (project_id, author_id, body)
               VALUES (%s, %s, %s)""",
            (pid, client_id, "Thank you both for the clear update! Looking forward to seeing tomorrow's photos."),
        )

    print("Demo data created successfully!")
    print("  Builder : 9000000001 / password123")
    print("  Engineer: 9000000002 / password123")
    print("  Client  : 9000000003 / password123")


if __name__ == "__main__":
    main()
