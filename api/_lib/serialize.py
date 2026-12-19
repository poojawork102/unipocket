from datetime import date, datetime
from decimal import Decimal


def money(value):
    return float(value) if value is not None else 0.0


def user(row):
    return {
        "student_id": row["student_id"],
        "name": row["name"],
        "email": row["email"],
        "contact_number": row.get("contact_number") or "",
        "setup_completed": bool(row.get("setup_completed")),
    }


def record(row):
    """Convert a DB row to JSON-safe primitives."""
    out = {}
    for key, value in row.items():
        if isinstance(value, Decimal):
            value = float(value)
        elif isinstance(value, (date, datetime)):
            value = value.isoformat()
        out[key] = value
    return out
