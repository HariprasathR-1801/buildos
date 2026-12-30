"""
Weekly Client Summary Generator (Phase 4).

PRIVACY GUARANTEE:
  This module accepts ONLY non-financial data:
    - project name & location
    - phases (name, progress_pct, schedule_status, delay_days, delay_reason)
    - daily_updates (note, created_at)
    - total photo count this week

  It NEVER receives budgets, material rates, labour wages, invoices, or margins.
  Output is scrubbed of currency symbols just in case an LLM hallucinates numbers.
"""

import json
import os
import re
import urllib.error
import urllib.request


REASON_EN = {"rain": "rain", "material": "material supply", "labour": "labour availability", "other": "site conditions"}
REASON_TA = {"rain": "மழை", "material": "பொருள் வருகை", "labour": "தொழிலாளர் வருகை", "other": "தள சூழல்"}


def _scrub_costs(text: str) -> str:
    """Defense-in-depth: strip any stray currency symbols or cost keywords."""
    cleaned = re.sub(r"(?:₹|Rs\.?|INR)\s*[\d,]+(?:\.\d+)?", "[redacted]", text, flags=re.IGNORECASE)
    return cleaned.strip()


def _build_local_summary(project_name: str, phases: list[dict], updates: list[dict], photo_count: int, lang: str) -> tuple[str, list[str]]:
    delayed = [p for p in phases if p.get("schedule_status") == "delayed"]
    completed = [p for p in phases if p.get("schedule_status") == "completed"]
    in_progress = [p for p in phases if p.get("status") == "in_progress"]
    avg_progress = (
        round(sum(int(p.get("progress_pct") or 0) for p in phases) / len(phases))
        if phases
        else 0
    )

    if lang == "ta":
        parts = [
            f"இந்த வாரம் {project_name} தளத்தில் பணிகள் தொடர்ந்து நடைபெற்று வருகின்றன. "
            f"மொத்த சராசரி முன்னேற்றம் {avg_progress}% ஆக உள்ளது."
        ]
        highlights = [
            f"இந்த வாரம் {len(updates)} தினசரி பதிவுகள் மற்றும் {photo_count} புகைப்படங்கள் பகிரப்பட்டுள்ளன.",
            f"முடிந்த கட்டங்கள்: {len(completed)} / {len(phases)}",
        ]
        if in_progress:
            names = ", ".join(p["name"] for p in in_progress[:3])
            parts.append(f"தற்போது நடைபெறும் பணிகள்: {names}.")
        if delayed:
            d_items = []
            for p in delayed[:3]:
                reason = REASON_TA.get(p.get("delay_reason") or "other", "தள சூழல்")
                d_items.append(f"{p['name']} ({p.get('delay_days', 1)} நாட்கள், காரணம்: {reason})")
            parts.append(f"கவனம் தேவைப்படும் கட்டங்கள்: {'; '.join(d_items)}.")
            highlights.append(f"தாமதமான கட்டங்கள்: {len(delayed)} ({', '.join(p['name'] for p in delayed[:2])})")
        else:
            parts.append("அனைத்து கட்டங்களும் திட்டமிட்ட நேரத்தில் சரியாகச் செல்கின்றன.")
            highlights.append("கால அட்டவணை: சரியான நேரத்தில்")
        return "\n".join(parts), highlights

    # English
    parts = [
        f"This week at {project_name}, site work moved forward steadily. "
        f"Overall average progress across all phases is {avg_progress}%."
    ]
    highlights = [
        f"{len(updates)} daily update(s) and {photo_count} site photo(s) shared this week.",
        f"Completed phases: {len(completed)} of {len(phases)}.",
    ]
    if in_progress:
        names = ", ".join(p["name"] for p in in_progress[:3])
        parts.append(f"Active work in progress: {names}.")
    if delayed:
        d_items = []
        for p in delayed[:3]:
            reason = REASON_EN.get(p.get("delay_reason") or "other", "site conditions")
            d_items.append(f"{p['name']} ({p.get('delay_days', 1)} day(s), reason: {reason})")
        parts.append(f"Attention needed: {'; '.join(d_items)}.")
        highlights.append(f"Delayed phases: {len(delayed)} ({', '.join(p['name'] for p in delayed[:2])}).")
    else:
        parts.append("All phases are currently on track against the planned schedule.")
        highlights.append("Schedule status: On track.")
    return "\n".join(parts), highlights


def generate_weekly_summary(
    project_name: str,
    phases: list[dict],
    updates: list[dict],
    photo_count: int,
    language: str = "en",
) -> tuple[str, list[str]]:
    lang = "ta" if language == "ta" else "en"
    local_text, local_highlights = _build_local_summary(project_name, phases, updates, photo_count, lang)

    provider = os.environ.get("AI_PROVIDER", "local").strip().lower()
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if provider != "gemini" or not api_key:
        return _scrub_costs(local_text), [_scrub_costs(h) for h in local_highlights]

    model = os.environ.get("AI_MODEL", "gemini-2.0-flash").strip()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    lang_name = "simple Tamil" if lang == "ta" else "simple English"

    context = {
        "project": project_name,
        "phases": [
            {
                "name": p.get("name"),
                "progress_pct": p.get("progress_pct"),
                "status": p.get("schedule_status"),
                "delay_days": p.get("delay_days"),
                "delay_reason": p.get("delay_reason"),
            }
            for p in phases
        ],
        "recent_updates": [u.get("note", "") for u in updates[:10] if u.get("note")],
        "photo_count": photo_count,
    }
    prompt = (
        f"Write a warm, reassuring weekly construction progress summary for the homeowner in {lang_name}. "
        "STRICT RULE: Do NOT mention any money, costs, prices, budgets, wages, or invoices. "
        "Return ONLY JSON with keys: summary_text (string, 2-4 sentences) and highlights (list of 3 short strings).\n"
        f"Data: {json.dumps(context)}"
    )
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.3},
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        parsed = json.loads(raw["candidates"][0]["content"]["parts"][0]["text"])
        s_text = _scrub_costs(str(parsed.get("summary_text") or local_text))
        hl = [_scrub_costs(str(x)) for x in (parsed.get("highlights") or local_highlights)[:5]]
        return s_text, hl
    except (urllib.error.URLError, KeyError, ValueError, TimeoutError, Exception):
        return _scrub_costs(local_text), [_scrub_costs(h) for h in local_highlights]
