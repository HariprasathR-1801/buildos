"""
BuildOS Full End-to-End QA & Security Audit (Phases 1-4).
Tests Builder, Engineer, and Client roles, cost privacy, cross-project isolation,
PostgreSQL RLS directly as `buildos_app`, offline sync idempotency, exports,
invalid inputs, and cleans up all temporary test records afterward.
"""

import json
import sys
import uuid
import urllib.error
import urllib.request
import psycopg

API = "http://127.0.0.1:8000"
DB_URL = "postgresql://buildos_app:change_me@localhost:5432/buildos"

PASS = 0
FAIL = 0
BUGS: list[str] = []


def check(name: str, condition: bool, detail: str = ""):
    global PASS, FAIL
    if condition:
        PASS += 1
        print(f"  [PASS] {name}")
    else:
        FAIL += 1
        msg = f"{name} -> {detail}"
        BUGS.append(msg)
        print(f"  [FAIL] {msg}")


def req(path: str, method: str = "GET", body=None, token: str | None = None):
    headers = {}
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = f"Bearer {token}"
    r = urllib.request.Request(API + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=15) as resp:
            raw = resp.read()
            ct = resp.headers.get("Content-Type", "")
            if any(x in ct for x in ("pdf", "spreadsheet", "xml", "image")):
                return resp.status, raw
            return resp.status, json.loads(raw.decode("utf-8"))
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, raw


def post_multipart(path: str, fields: dict, files: list[tuple[str, str, str, bytes]], token: str):
    boundary = "----BuildOSAudit" + uuid.uuid4().hex
    parts: list[bytes] = []
    for k, v in fields.items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode("utf-8")
        )
    for field_name, filename, content_type, data in files:
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{field_name}"; filename="{filename}"\r\n'
            f"Content-Type: {content_type}\r\n\r\n".encode("utf-8")
            + data
            + b"\r\n"
        )
    parts.append(f"--{boundary}--\r\n".encode("utf-8"))
    r = urllib.request.Request(
        API + path,
        data=b"".join(parts),
        headers={"Authorization": f"Bearer {token}", "Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(r, timeout=15) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", errors="replace")


def main():
    print("\n=== 1. Health & Auth Hardening ===")
    st, h = req("/health")
    check("GET /health is Phase 4 OK", st == 200 and h.get("phase") == 4, f"{st} {h}")
    check("Unauthenticated /dashboard rejected (401)", req("/dashboard")[0] == 401)
    check("Invalid JWT rejected (401)", req("/dashboard", token="bad.jwt.token")[0] == 401)
    check("Wrong password rejected (401)", req("/auth/login", "POST", {"phone": "9000000001", "password": "wrong"})[0] == 401)

    tokens = {}
    users = {}
    for role, phone in [("builder", "9000000001"), ("engineer", "9000000002"), ("client", "9000000003")]:
        st, d = req("/auth/login", "POST", {"phone": phone, "password": "password123"})
        check(f"{role.capitalize()} login succeeds", st == 200 and "token" in d, f"{st} {d}")
        tokens[role] = d["token"]
        users[role] = d["user"]

    print("\n=== 2. Role Dashboards & Cost Privacy ===")
    st, bd = req("/dashboard", token=tokens["builder"])
    demo_proj = [p for p in bd["projects"] if p["name"] == "Sundaram Residence (1200 sq ft)"][0]
    pid = demo_proj["id"]
    check("Builder sees budget & spend", demo_proj.get("budget") is not None and demo_proj.get("total_spent") is not None)
    unassigned_projects = [p for p in bd["projects"] if p["id"] != pid]

    for role in ("engineer", "client"):
        st, d = req("/dashboard", token=tokens[role])
        p = [x for x in d["projects"] if x["id"] == pid][0]
        leaked_keys = [k for k in ("budget", "total_spent", "is_budget_exceeded") if k in p]
        check(f"{role.capitalize()} dashboard omits cost keys", not leaked_keys, str(leaked_keys))
        check(f"{role.capitalize()} summary omits total_budget/spent", d["summary"]["total_budget"] is None and d["summary"]["total_spent"] is None)

        st_det, det = req(f"/projects/{pid}", token=tokens[role])
        check(f"{role.capitalize()} /projects/{{id}} omits budget", st_det == 200 and "budget" not in det["project"])

    print("\n=== 3. Cross-Project Isolation ===")
    # Check an existing unassigned project (e.g. 'hari' if present) or create a temp one
    temp_proj_id = None
    if unassigned_projects:
        iso_pid = unassigned_projects[0]["id"]
    else:
        st, created = req("/projects", "POST", {"name": "TEMP_ISOLATION_CHECK", "location": "Test", "budget": 500000}, tokens["builder"])
        iso_pid = created["id"]
        temp_proj_id = iso_pid

    for role in ("engineer", "client"):
        check(f"{role.capitalize()} blocked (404) from unassigned project detail", req(f"/projects/{iso_pid}", token=tokens[role])[0] == 404)
        check(f"{role.capitalize()} blocked (404) from unassigned project updates", req(f"/projects/{iso_pid}/updates", token=tokens[role])[0] == 404)
        check(f"{role.capitalize()} blocked (404) from unassigned project phases", req(f"/projects/{iso_pid}/phases", token=tokens[role])[0] == 404)

    print("\n=== 4. Strict RBAC on Cost / Admin / Export Endpoints ===")
    builder_only_paths = [
        ("GET", "/users"),
        ("GET", "/rates"),
        ("GET", f"/projects/{pid}/activity"),
        ("GET", f"/projects/{pid}/materials"),
        ("GET", f"/projects/{pid}/supplier-rates"),
        ("GET", f"/projects/{pid}/labour"),
        ("GET", f"/projects/{pid}/budget-summary"),
        ("GET", f"/projects/{pid}/notifications"),
        ("GET", f"/projects/{pid}/export/excel"),
        ("GET", f"/projects/{pid}/export/tally"),
    ]
    for method, path in builder_only_paths:
        check(f"Builder allowed on {path}", req(path, method, token=tokens["builder"])[0] == 200)
        for role in ("engineer", "client"):
            st_r = req(path, method, token=tokens[role])[0]
            check(f"{role.capitalize()} blocked (403) on {path}", st_r == 403, f"got {st_r}")

    check("Engineer blocked (403) on /invoices", req(f"/projects/{pid}/invoices", token=tokens["engineer"])[0] == 403)
    check("Client allowed (200) on /invoices (read-only)", req(f"/projects/{pid}/invoices", token=tokens["client"])[0] == 200)
    check("Client blocked (403) from creating invoice", req(f"/projects/{pid}/invoices", "POST", {"milestone": "Hack", "amount": 1}, tokens["client"])[0] == 403)

    print("\n=== 5. Phase 2 Delay Reason & Phase 3 Engineer Approval ===")
    st, bad_ph = req(f"/projects/{pid}/phases", "POST", {"name": "Bad", "status": "delayed"}, tokens["builder"])
    check("Delayed phase without reason rejected (400)", st == 400, f"{st} {bad_ph}")

    # Check plans & Engineer-only approval + Client cost privacy
    st, plans = req(f"/projects/{pid}/plans", token=tokens["client"])
    check("Client reads plans safely", st == 200 and len(plans) >= 1)
    if plans:
        cp = plans[0]
        bad_boq = [b for b in (cp.get("boq_items") or []) if "rate" in b or "quantity" in b or "amount" in b]
        check("Client plan BOQ hides rate/quantity/amount", not bad_boq, str(bad_boq))
        check("Builder cannot approve own plan (403)", req(f"/projects/{pid}/plans/{cp['id']}/review", "POST", {"decision": "approved"}, tokens["builder"])[0] == 403)
        check("Client cannot approve plan (403)", req(f"/projects/{pid}/plans/{cp['id']}/review", "POST", {"decision": "approved"}, tokens["client"])[0] == 403)

    print("\n=== 6. Upload Security & Offline Deduplication ===")
    # Reject fake image file (text bytes masquerading as .jpg)
    st_fake, _ = post_multipart(
        f"/projects/{pid}/updates",
        {"note": "bad file"},
        [("photos", "evil.jpg", "image/jpeg", b"not-a-real-jpeg")],
        tokens["engineer"],
    )
    check("Fake JPG upload rejected (400)", st_fake == 400, f"got {st_fake}")

    # Offline idempotent sync
    cuuid = "audit-uuid-" + uuid.uuid4().hex
    s1, r1 = post_multipart(f"/projects/{pid}/updates", {"note": "AUDIT_SYNC", "client_uuid": cuuid}, [], tokens["engineer"])
    s2, r2 = post_multipart(f"/projects/{pid}/updates", {"note": "AUDIT_SYNC", "client_uuid": cuuid}, [], tokens["engineer"])
    check("Idempotent sync creates once & deduplicates retry", s1 == 201 and s2 == 200 and r2.get("deduplicated") is True, f"{s1} {r1} / {s2} {r2}")

    # Builder-only document hidden from Engineer & Client
    fake_pdf = b"%PDF-1.4\n%test\n"
    st_doc, doc_obj = post_multipart(
        f"/projects/{pid}/documents",
        {"title": "AUDIT_PRIVATE_DOC", "category": "contract", "visibility": "builder_only"},
        [("file", "secret.pdf", "application/pdf", fake_pdf)],
        tokens["builder"],
    )
    check("Builder uploads builder_only doc", st_doc == 201, f"{st_doc} {doc_obj}")
    priv_doc_id = doc_obj["id"]
    for role in ("engineer", "client"):
        dlist = req(f"/projects/{pid}/documents", token=tokens[role])[1]
        check(f"{role.capitalize()} cannot see builder_only doc in list", all(d["id"] != priv_doc_id for d in dlist))
        check(f"{role.capitalize()} blocked (404) downloading builder_only doc", req(f"/documents/{priv_doc_id}/download", token=tokens[role])[0] == 404)
    req(f"/projects/{pid}/documents/{priv_doc_id}", "DELETE", token=tokens["builder"])

    print("\n=== 7. Weekly Summary Cost Privacy ===")
    forbidden = ["₹", "rs.", "inr", "2400000", "294500", "budget", "wage", "invoice"]
    sums = req(f"/projects/{pid}/weekly-summaries", token=tokens["client"])[1]
    check("Client has weekly summaries", len(sums) >= 1)
    for s in sums:
        blob = (s["summary_text"] + " " + " ".join(s.get("highlights") or [])).lower()
        leaks = [w for w in forbidden if w in blob]
        check(f"Summary #{s['id']} ({s['language']}) leaks no cost terms", not leaks, str(leaks))

    print("\n=== 8. Direct PostgreSQL RLS Check (as buildos_app) ===")
    with psycopg.connect(DB_URL) as db:
        for role in ("engineer", "client"):
            uid = users[role]["id"]
            db.execute("SELECT set_config('app.user_id', %s, true)", (str(uid),))
            for tbl in ("project_finance", "materials", "supplier_rates", "labour", "local_rates", "notification_log", "activity_log"):
                cnt = db.execute(f"SELECT count(*) FROM {tbl}").fetchone()[0]
                check(f"RLS {role} sees 0 rows in {tbl}", cnt == 0, f"saw {cnt} rows!")

        # Cleanup temp audit rows
        db.execute("SELECT set_config('app.user_id', %s, true)", (str(users["builder"]["id"]),))
        db.execute("DELETE FROM daily_updates WHERE client_uuid = %s", (cuuid,))
        db.execute("DELETE FROM activity_log WHERE action LIKE '%AUDIT_PRIVATE_DOC%'")
        if temp_proj_id:
            db.execute("DELETE FROM projects WHERE id = %s", (temp_proj_id,))

    print("\n=== 9. Next.js Live Check ===")
    try:
        with urllib.request.urlopen("http://127.0.0.1:3000/", timeout=20) as resp:
            check("Next.js GET / returns 200 OK", resp.status == 200)
    except Exception as e:
        check("Next.js GET / returns 200 OK", False, str(e))

    print(f"\n==========================================")
    print(f"AUDIT COMPLETE: {PASS} PASSED, {FAIL} FAILED")
    if BUGS:
        print("BUGS FOUND:")
        for b in BUGS:
            print("  -", b)
        sys.exit(1)
    print("ZERO BUGS OR SECURITY LEAKS FOUND!")


if __name__ == "__main__":
    main()
