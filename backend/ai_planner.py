"""
AI Prompt -> Structured Requirements & Draft BOQ Generator (Phase 3).

Default: built-in deterministic local parser (works immediately with zero API keys).
Optional cloud upgrade: set in backend/.env:
  AI_PROVIDER=gemini
  GEMINI_API_KEY=your_google_ai_studio_key
  AI_MODEL=gemini-2.0-flash

If Gemini is not configured or unreachable, cleanly falls back to the local parser.
"""

import json
import os
import re
import urllib.error
import urllib.request


DEFAULT_LOCAL_RATES = [
    ("cement", "OPC 53 Cement", "material", "bags", 390.0),
    ("steel", "TMT Steel (Fe 500D)", "material", "kg", 68.0),
    ("sand", "M-Sand", "material", "cu_ft", 52.0),
    ("aggregate", "Blue Metal Aggregate (20mm)", "material", "cu_ft", 48.0),
    ("bricks", "Red Clay Bricks", "material", "nos", 9.0),
    ("flooring", "Vitrified Tile Flooring", "finish", "sq_ft", 95.0),
    ("plumbing", "Plumbing & Sanitary Package", "services", "sq_ft", 85.0),
    ("electrical", "Electrical & Wiring Package", "services", "sq_ft", 90.0),
    ("painting", "Interior & Exterior Painting", "finish", "sq_ft", 45.0),
    ("labour", "Civil Construction Labour", "labour", "sq_ft", 380.0),
]


def ensure_default_rates(db, owner_id: int):
    """Seed realistic default Tamil Nadu rates for a Builder if they have none yet."""
    cnt = db.execute(
        "SELECT count(*) AS c FROM local_rates WHERE owner_id = %s", (owner_id,)
    ).fetchone()["c"]
    if cnt > 0:
        return
    for item_key, name, category, unit, rate in DEFAULT_LOCAL_RATES:
        db.execute(
            """INSERT INTO local_rates (owner_id, item_key, name, category, unit, rate)
               VALUES (%s, %s, %s, %s, %s, %s)
               ON CONFLICT (owner_id, item_key) DO NOTHING""",
            (owner_id, item_key, name, category, unit, rate),
        )


def parse_prompt_local(prompt: str) -> dict:
    """Extract structured building requirements using regex heuristics."""
    text = prompt.lower()

    # Area in sq ft (supports "1,200 sq ft", "1200 sqft", "30x40", "30*40")
    normalized = text.replace(",", "")
    area_match = re.search(r"(\d{3,6})\s*(?:sq\.?\s*ft|sqft|sft|sf|square\s*feet|சதுர\s*அடி)", normalized)
    dim_match = re.search(r"\b(\d{2,3})\s*[x×*]\s*(\d{2,3})\b", normalized)
    if area_match:
        area_sqft = int(area_match.group(1))
    elif dim_match:
        area_sqft = int(dim_match.group(1)) * int(dim_match.group(2))
    else:
        area_sqft = 1200

    # Bedrooms (e.g. "2 bedroom", "3bhk", "2 bhk")
    bed_match = re.search(r"(\d)\s*(?:bed\s*rooms?|bedrooms?|bhk|br)", normalized)
    bedrooms = int(bed_match.group(1)) if bed_match else 2

    # Bathrooms
    bath_match = re.search(r"(\d)\s*(?:bath\s*rooms?|bathrooms?|toilets?)", normalized)
    bathrooms = int(bath_match.group(1)) if bath_match else max(1, bedrooms)

    # Floors
    if "duplex" in normalized or "g+1" in normalized or "2 floor" in normalized or "two floor" in normalized:
        floors = 2
    elif "g+2" in normalized or "3 floor" in normalized:
        floors = 3
    else:
        floor_match = re.search(r"(\d)\s*(?:floors?|storeys?|levels?)", normalized)
        floors = int(floor_match.group(1)) if floor_match else 1

    # Facing direction (English + Tamil)
    facing = "east"
    ta_facing = {"கிழக்கு": "east", "மேற்கு": "west", "வடக்கு": "north", "தெற்கு": "south"}
    for ta_word, en_dir in ta_facing.items():
        if ta_word in prompt:
            facing = en_dir
            break
    for direction in ("north-east", "north-west", "south-east", "south-west", "north", "south", "east", "west"):
        if direction in normalized:
            facing = direction
            break

    # Parking
    parking = bool(re.search(r"\b(park|parking|car|garage|portico)\b", normalized))

    # Finish tier
    if any(w in normalized for w in ("luxury", "premium", "villa")):
        finish_tier = "premium"
    elif any(w in normalized for w in ("budget", "economy", "basic", "simple")):
        finish_tier = "economy"
    else:
        finish_tier = "standard"

    return {
        "area_sqft": area_sqft,
        "bedrooms": bedrooms,
        "bathrooms": bathrooms,
        "floors": floors,
        "facing": facing,
        "parking": parking,
        "finish_tier": finish_tier,
        "parser": "local_rule_based",
    }


def parse_prompt_gemini(prompt: str) -> dict | None:
    """Optional Google Gemini REST parser. Returns None if not configured or fails."""
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    model = os.environ.get("AI_MODEL", "gemini-2.0-flash").strip()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"

    instruction = (
        "Extract residential construction requirements from the user prompt and return ONLY valid JSON "
        "with keys: area_sqft (int), bedrooms (int), bathrooms (int), floors (int), "
        "facing (string: east/west/north/south/north-east/north-west/south-east/south-west), "
        "parking (bool), finish_tier (economy/standard/premium). "
        f"Prompt: {prompt}"
    )
    payload = {
        "contents": [{"parts": [{"text": instruction}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.1},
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
        text_out = raw["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text_out)
        parsed["area_sqft"] = max(200, int(parsed.get("area_sqft", 1200)))
        parsed["bedrooms"] = max(1, int(parsed.get("bedrooms", 2)))
        parsed["bathrooms"] = max(1, int(parsed.get("bathrooms", 2)))
        parsed["floors"] = max(1, int(parsed.get("floors", 1)))
        parsed["facing"] = str(parsed.get("facing", "east")).lower()
        parsed["parking"] = bool(parsed.get("parking", False))
        parsed["finish_tier"] = str(parsed.get("finish_tier", "standard")).lower()
        parsed["parser"] = f"gemini:{model}"
        return parsed
    except (urllib.error.URLError, KeyError, ValueError, TimeoutError, Exception):
        return None


def parse_prompt_to_requirements(prompt: str) -> dict:
    provider = os.environ.get("AI_PROVIDER", "local").strip().lower()
    if provider == "gemini":
        result = parse_prompt_gemini(prompt)
        if result:
            return result
    return parse_prompt_local(prompt)


def build_draft_boq(requirements: dict, local_rates: list[dict]) -> tuple[list[dict], float]:
    """Build an itemized Draft BOQ using thumb-rule construction quantities & Builder's local rates."""
    area = max(100, float(requirements.get("area_sqft", 1200)))
    tier = requirements.get("finish_tier", "standard")
    tier_mult = 1.25 if tier == "premium" else 0.88 if tier == "economy" else 1.0

    # Standard Indian residential thumb-rule quantities per sq ft
    qty_factors = {
        "cement": 0.42,     # bags / sq ft
        "steel": 3.5,       # kg / sq ft
        "sand": 1.8,        # cu ft / sq ft
        "aggregate": 1.35,  # cu ft / sq ft
        "bricks": 9.0,      # nos / sq ft
        "flooring": 1.0,    # sq ft
        "plumbing": 1.0,    # sq ft
        "electrical": 1.0,  # sq ft
        "painting": 1.0,    # sq ft
        "labour": 1.0,      # sq ft
    }

    rate_map = {r["item_key"]: r for r in local_rates}
    items: list[dict] = []
    total = 0.0

    for item_key, factor in qty_factors.items():
        r = rate_map.get(item_key)
        if not r:
            continue
        qty = round(area * factor, 1)
        unit_rate = round(float(r["rate"]) * (tier_mult if r["category"] == "finish" else 1.0), 2)
        amount = round(qty * unit_rate, 2)
        total += amount
        items.append(
            {
                "item_key": item_key,
                "name": r["name"],
                "category": r["category"],
                "quantity": qty,
                "unit": r["unit"],
                "rate": unit_rate,
                "amount": amount,
            }
        )

    # Also include any custom rate items the Builder added beyond defaults
    for r in local_rates:
        if r["item_key"] not in qty_factors:
            qty = 1.0
            unit_rate = round(float(r["rate"]), 2)
            amount = round(qty * unit_rate, 2)
            total += amount
            items.append(
                {
                    "item_key": r["item_key"],
                    "name": r["name"],
                    "category": r["category"],
                    "quantity": qty,
                    "unit": r["unit"],
                    "rate": unit_rate,
                    "amount": amount,
                }
            )

    return items, round(total, 2)
