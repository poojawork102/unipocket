import re
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation

from . import config
from .errors import ValidationError

MAX_AMOUNT = Decimal("1000000")

_EMAIL_LOCAL = r"[a-z0-9]+(?:[._-][a-z0-9]+)*"
EMAIL_RE = re.compile(rf"^{_EMAIL_LOCAL}@{re.escape(config.ALLOWED_EMAIL_DOMAIN)}$")
STUDENT_ID_RE = re.compile(r"^[A-Z0-9][A-Z0-9-]{2,19}$")
PHONE_RE = re.compile(r"^\+?\d{10,15}$")
MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
EMAIL_FORMAT_HINT = f"Use your college email in the format yourname@{config.ALLOWED_EMAIL_DOMAIN}"


def body(request):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ValidationError("Request body must be a JSON object")
    return data


def text(data, field, label, *, min_len=1, max_len=100, required=True):
    value = data.get(field)
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            raise ValidationError(f"{label} is required", field=field)
        return None
    if not isinstance(value, str):
        raise ValidationError(f"{label} must be text", field=field)
    value = " ".join(value.split())
    if len(value) < min_len:
        raise ValidationError(f"{label} must be at least {min_len} characters", field=field)
    if len(value) > max_len:
        raise ValidationError(f"{label} must be at most {max_len} characters", field=field)
    return value


def email(data, field="email"):
    value = data.get(field)
    if not isinstance(value, str) or not value.strip():
        raise ValidationError("Email is required", field=field)
    value = value.strip().lower()
    if not EMAIL_RE.match(value):
        raise ValidationError(EMAIL_FORMAT_HINT, field=field)
    return value


def login_email(data, field="email"):
    value = data.get(field)
    if not isinstance(value, str) or not value.strip():
        raise ValidationError("Email is required", field=field)
    return value.strip().lower()


def student_id(data, field="student_id"):
    value = data.get(field)
    if not isinstance(value, str) or not value.strip():
        raise ValidationError("Student ID / PRN is required", field=field)
    value = value.strip().upper()
    if not STUDENT_ID_RE.match(value):
        raise ValidationError("Student ID must be 3-20 letters, digits or hyphens", field=field)
    return value


def new_password(data, field="password"):
    value = data.get(field)
    if not isinstance(value, str) or not value:
        raise ValidationError("Password is required", field=field)
    if len(value) < 8 or len(value) > 128:
        raise ValidationError("Password must be 8-128 characters", field=field)
    if not re.search(r"[A-Za-z]", value) or not re.search(r"\d", value):
        raise ValidationError("Password must contain at least one letter and one number", field=field)
    return value


def phone(data, field="contact_number"):
    value = data.get(field)
    if value is None or (isinstance(value, str) and not value.strip()):
        return ""
    if not isinstance(value, str):
        value = str(value)
    value = re.sub(r"[\s-]", "", value)
    if not PHONE_RE.match(value):
        raise ValidationError("Contact number must be 10-15 digits, optionally starting with +", field=field)
    return value


def amount(data, field="amount", label="Amount"):
    value = data.get(field)
    if value is None or value == "" or isinstance(value, bool):
        raise ValidationError(f"{label} is required", field=field)
    try:
        value = Decimal(str(value))
    except InvalidOperation:
        raise ValidationError(f"{label} must be a number", field=field)
    if not value.is_finite() or value <= 0:
        raise ValidationError(f"{label} must be greater than 0", field=field)
    if value > MAX_AMOUNT:
        raise ValidationError(f"{label} must be at most ₹{MAX_AMOUNT:,}", field=field)
    if value != value.quantize(Decimal("0.01")):
        raise ValidationError(f"{label} can have at most 2 decimal places", field=field)
    return value


def expense_date(data, field="date"):
    value = data.get(field)
    if not isinstance(value, str) or not value:
        raise ValidationError("Date is required", field=field)
    try:
        parsed = date.fromisoformat(value)
    except ValueError:
        raise ValidationError("Date must be in YYYY-MM-DD format", field=field)
    # Allow "tomorrow" in UTC so users ahead of UTC (IST) are never rejected.
    latest = datetime.now(timezone.utc).date() + timedelta(days=1)
    if parsed > latest:
        raise ValidationError("Date cannot be in the future", field=field)
    if parsed.year < 2000:
        raise ValidationError("Date is too far in the past", field=field)
    return parsed


def month(value):
    if value in (None, ""):
        return None
    if not MONTH_RE.match(value):
        raise ValidationError("month must be in YYYY-MM format", field="month")
    return value


def category_name(data, field="name"):
    return text(data, field, "Category name", min_len=1, max_len=50)
