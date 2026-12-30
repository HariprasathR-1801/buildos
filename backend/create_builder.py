"""
Create the first Builder account for BuildOS.

Usage:
  cd backend
  python create_builder.py
"""

from getpass import getpass
import os
import re
import sys

import bcrypt
import psycopg
from dotenv import load_dotenv

load_dotenv()


def main():
    db_url = os.environ.get("DATABASE_URL")
    if not db_url:
        print("Error: DATABASE_URL is not set. Copy .env.example to .env first.")
        sys.exit(1)

    name = input("Builder Name: ").strip()
    phone = re.sub(r"[\s\-()]+", "", input("Phone Number (e.g. 9876543210): ").strip())
    password = getpass("Password (min 8 chars): ")

    if not name or not phone or len(password) < 8:
        print("Error: Name, phone, and a password of at least 8 characters are required.")
        sys.exit(1)

    pw_hash = bcrypt.hashpw(password.encode("utf-8")[:72], bcrypt.gensalt()).decode("utf-8")

    try:
        with psycopg.connect(db_url) as db:
            db.execute(
                """INSERT INTO users (name, phone, password_hash, role)
                   VALUES (%s, %s, %s, 'builder')""",
                (name, phone, pw_hash),
            )
        print(f"Builder account created for {name} ({phone}).")
    except psycopg.errors.UniqueViolation:
        print("Error: A user with that phone number already exists.")
        sys.exit(1)


if __name__ == "__main__":
    main()
