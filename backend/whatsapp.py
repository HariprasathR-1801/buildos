"""
WhatsApp Alert Adapter (Phase 2).

Switched OFF by default until API keys are configured in backend/.env:
  WHATSAPP_ENABLED=true
  WHATSAPP_API_URL=https://graph.facebook.com/v20.0
  WHATSAPP_API_TOKEN=your_meta_cloud_api_token
  WHATSAPP_PHONE_NUMBER_ID=your_phone_number_id

When disabled (or keys are missing), NO external network request is made.
Every alert is recorded in `notification_log` with status='skipped_disabled'
so the Builder can verify triggers safely before going live.
"""

import json
import os
import urllib.error
import urllib.request


def is_whatsapp_enabled() -> bool:
    flag = os.environ.get("WHATSAPP_ENABLED", "false").strip().lower()
    if flag not in ("1", "true", "yes", "on"):
        return False
    return bool(
        os.environ.get("WHATSAPP_API_TOKEN", "").strip()
        and os.environ.get("WHATSAPP_PHONE_NUMBER_ID", "").strip()
    )


def send_whatsapp_alert(
    db,
    project_id: int,
    event_type: str,
    recipient_phone: str,
    message_body: str,
) -> dict:
    """Log (and optionally send) a WhatsApp alert. Never crashes the caller."""
    status = "skipped_disabled"

    if is_whatsapp_enabled() and recipient_phone:
        api_base = os.environ.get("WHATSAPP_API_URL", "https://graph.facebook.com/v20.0").rstrip("/")
        phone_id = os.environ.get("WHATSAPP_PHONE_NUMBER_ID", "").strip()
        token = os.environ.get("WHATSAPP_API_TOKEN", "").strip()
        url = f"{api_base}/{phone_id}/messages"
        payload = {
            "messaging_product": "whatsapp",
            "to": recipient_phone.lstrip("+"),
            "type": "text",
            "text": {"body": message_body[:1000]},
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=8) as resp:
                status = "sent" if 200 <= resp.status < 300 else "failed"
        except (urllib.error.URLError, TimeoutError, Exception):
            status = "failed"

    row = db.execute(
        """INSERT INTO notification_log
             (project_id, event_type, recipient_phone, message_body, channel, status)
           VALUES (%s, %s, %s, %s, 'whatsapp', %s)
           RETURNING id, status, created_at""",
        (project_id, event_type, recipient_phone or "", message_body, status),
    ).fetchone()
    return row
