"""
2D / 3D Floor Plan & Preview Engine (Phase 3+).

- Built-in mode (default, zero API keys needed): computes a clean parametric
  residential room layout (Living, Kitchen, Dining, Bedrooms, Bathrooms, Parking)
  from the plan's structured requirements so both 2D Floor Plan and interactive
  3D Cutaway Preview work immediately inside BuildOS.
- External CAD API mode (optional): set in backend/.env:
    CAD_ENGINE_ENABLED=true
    CAD_ENGINE_API_URL=https://your-cad-engine.example.com/api
    CAD_ENGINE_API_KEY=your_api_key
"""

import json
import math
import os
import urllib.error
import urllib.request


def is_cad_enabled() -> bool:
    flag = os.environ.get("CAD_ENGINE_ENABLED", "false").strip().lower()
    return flag in ("1", "true", "yes", "on") and bool(os.environ.get("CAD_ENGINE_API_URL", "").strip())


def build_parametric_layout(requirements: dict) -> dict:
    """Compute a clean architectural room layout (in feet) from structured requirements."""
    area = max(300, float(requirements.get("area_sqft", 1200)))
    bedrooms = max(1, min(5, int(requirements.get("bedrooms", 2))))
    bathrooms = max(1, min(5, int(requirements.get("bathrooms", max(1, bedrooms)))))
    floors = max(1, min(4, int(requirements.get("floors", 1))))
    facing = str(requirements.get("facing", "east")).lower()
    parking = bool(requirements.get("parking", False))

    footprint = area / floors
    # Aspect ratio ~ 3:4 (common Indian plot proportion like 30x40)
    width_ft = max(18, int(round(math.sqrt(footprint * 0.75))))
    length_ft = max(24, int(round(footprint / width_ft)))

    rooms: list[dict] = []

    # Divide plan into 3 horizontal zones (front -> middle -> rear)
    front_len = round(length_ft * 0.36, 1)
    mid_len = round(length_ft * 0.28, 1)
    rear_len = round(length_ft - front_len - mid_len, 1)

    # FRONT ZONE: Living Hall + Parking (or Sit-out / Foyer)
    if parking:
        park_w = round(width_ft * 0.36, 1)
        hall_w = round(width_ft - park_w, 1)
        rooms.append({
            "id": "parking",
            "name": "Car Parking",
            "type": "parking",
            "x": 0,
            "y": 0,
            "w": park_w,
            "h": front_len,
            "color": "#e2e8f0",
        })
        rooms.append({
            "id": "living",
            "name": "Living Hall",
            "type": "living",
            "x": park_w,
            "y": 0,
            "w": hall_w,
            "h": front_len,
            "color": "#fef3c7",
        })
    else:
        foyer_w = round(width_ft * 0.28, 1)
        hall_w = round(width_ft - foyer_w, 1)
        rooms.append({
            "id": "foyer",
            "name": "Sit-Out / Foyer",
            "type": "porch",
            "x": 0,
            "y": 0,
            "w": foyer_w,
            "h": front_len,
            "color": "#e2e8f0",
        })
        rooms.append({
            "id": "living",
            "name": "Living Hall",
            "type": "living",
            "x": foyer_w,
            "y": 0,
            "w": hall_w,
            "h": front_len,
            "color": "#fef3c7",
        })

    # MIDDLE ZONE: Dining + Kitchen + Common Bath / Staircase
    kit_w = round(width_ft * 0.34, 1)
    bath_w = round(width_ft * 0.22, 1)
    dining_w = round(width_ft - kit_w - bath_w, 1)
    rooms.append({
        "id": "kitchen",
        "name": "Kitchen",
        "type": "kitchen",
        "x": 0,
        "y": front_len,
        "w": kit_w,
        "h": mid_len,
        "color": "#ffedd5",
    })
    rooms.append({
        "id": "dining",
        "name": "Dining",
        "type": "dining",
        "x": kit_w,
        "y": front_len,
        "w": dining_w,
        "h": mid_len,
        "color": "#fde68a",
    })
    rooms.append({
        "id": "bath_common",
        "name": "Bath 1" if bathrooms > 1 else "Bathroom",
        "type": "bath",
        "x": round(kit_w + dining_w, 1),
        "y": front_len,
        "w": bath_w,
        "h": mid_len,
        "color": "#cffafe",
    })

    # REAR ZONE: Bedrooms + Attached Bath
    rear_y = round(front_len + mid_len, 1)
    if bedrooms == 1:
        b_w = round(width_ft * 0.72, 1)
        rooms.append({
            "id": "bed_1",
            "name": "Master Bedroom",
            "type": "bedroom",
            "x": 0,
            "y": rear_y,
            "w": b_w,
            "h": rear_len,
            "color": "#dbeafe",
        })
        rooms.append({
            "id": "bath_2",
            "name": "Attached Bath",
            "type": "bath",
            "x": b_w,
            "y": rear_y,
            "w": round(width_ft - b_w, 1),
            "h": rear_len,
            "color": "#cffafe",
        })
    elif bedrooms == 2:
        b1_w = round(width_ft * 0.52, 1)
        b2_w = round(width_ft - b1_w, 1)
        if bathrooms >= 2:
            att_h = round(rear_len * 0.34, 1)
            rooms.append({
                "id": "bed_1",
                "name": "Master Bedroom",
                "type": "bedroom",
                "x": 0,
                "y": rear_y,
                "w": b1_w,
                "h": round(rear_len - att_h, 1),
                "color": "#dbeafe",
            })
            rooms.append({
                "id": "bath_2",
                "name": "Bath 2 (Attached)",
                "type": "bath",
                "x": 0,
                "y": round(rear_y + rear_len - att_h, 1),
                "w": b1_w,
                "h": att_h,
                "color": "#cffafe",
            })
        else:
            rooms.append({
                "id": "bed_1",
                "name": "Master Bedroom",
                "type": "bedroom",
                "x": 0,
                "y": rear_y,
                "w": b1_w,
                "h": rear_len,
                "color": "#dbeafe",
            })
        rooms.append({
            "id": "bed_2",
            "name": "Bedroom 2",
            "type": "bedroom",
            "x": b1_w,
            "y": rear_y,
            "w": b2_w,
            "h": rear_len,
            "color": "#e0e7ff",
        })
    else:
        # 3+ bedrooms split across the rear zone evenly
        slice_w = round(width_ft / min(bedrooms, 3), 1)
        for i in range(min(bedrooms, 3)):
            rx = round(i * slice_w, 1)
            rw = round(width_ft - rx, 1) if i == min(bedrooms, 3) - 1 else slice_w
            rooms.append({
                "id": f"bed_{i + 1}",
                "name": "Master Bedroom" if i == 0 else f"Bedroom {i + 1}",
                "type": "bedroom",
                "x": rx,
                "y": rear_y,
                "w": rw,
                "h": rear_len,
                "color": "#dbeafe" if i % 2 == 0 else "#e0e7ff",
            })

    return {
        "width_ft": width_ft,
        "length_ft": length_ft,
        "area_sqft": int(round(width_ft * length_ft * floors)),
        "footprint_sqft": int(round(width_ft * length_ft)),
        "floors": floors,
        "bedrooms": bedrooms,
        "bathrooms": bathrooms,
        "facing": facing,
        "parking": parking,
        "rooms": rooms,
    }


def _call_engine(mode: str, requirements: dict) -> dict:
    if not is_cad_enabled():
        layout = build_parametric_layout(requirements)
        return {
            "status": "ready",
            "provider": "builtin_parametric",
            "mode": mode,
            "message": f"Built-in {mode.upper()} draft generated ({layout['width_ft']} ft x {layout['length_ft']} ft). Verify structural dimensions with an Engineer.",
            "preview_payload": requirements,
            "layout": layout,
            "asset_url": None,
        }

    base = os.environ.get("CAD_ENGINE_API_URL", "").rstrip("/")
    api_key = os.environ.get("CAD_ENGINE_API_KEY", "").strip()
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    req = urllib.request.Request(
        f"{base}/render-{mode}",
        data=json.dumps({"requirements": requirements}).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return {
            "status": "ready",
            "provider": "external_cad",
            "mode": mode,
            "message": f"{mode.upper()} render generated.",
            "preview_payload": requirements,
            "layout": data.get("layout") or build_parametric_layout(requirements),
            "asset_url": data.get("asset_url"),
        }
    except (urllib.error.URLError, TimeoutError, Exception) as exc:
        # Gracefully fall back to built-in layout so the user is never blocked
        return {
            "status": "ready",
            "provider": "builtin_fallback",
            "mode": mode,
            "message": f"External CAD unavailable ({exc}); showing built-in {mode.upper()} draft.",
            "preview_payload": requirements,
            "layout": build_parametric_layout(requirements),
            "asset_url": None,
        }


def generate_2d_plan(requirements: dict) -> dict:
    return _call_engine("2d", requirements)


def generate_3d_view(requirements: dict) -> dict:
    return _call_engine("3d", requirements)
