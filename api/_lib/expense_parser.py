"""Turn a spoken or typed sentence like "spent 250 on lunch yesterday" into an expense draft.

Pure functions, no network and no database, so the parser is fast and easy to test.
The caller confirms the draft with the user before anything is saved.
"""
import re
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation

from . import validation

UNITS = {"zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
         "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15,
         "sixteen": 16, "seventeen": 17, "eighteen": 18, "nineteen": 19}
TENS = {"twenty": 20, "thirty": 30, "forty": 40, "fifty": 50, "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90}
SCALES = {"hundred": 100, "thousand": 1000, "lakh": 100000, "lakhs": 100000}
NUMBER_WORDS = set(UNITS) | set(TENS) | set(SCALES) | {"and", "a"}

LOG_VERBS = re.compile(r"\b(spent|spend|paid|pay|bought|buy|purchased|ordered|had|gave|give|got|added|add|log|logged|"
                       r"took|booked|recharged)\b")
QUESTION = re.compile(r"\?|^(can|could|should|would|will|is|are|do|does|how|what|when|why|which)\b|\b(can i|should i|"
                      r"am i|how much)\b")

CATEGORY_KEYWORDS = {
    "Food": r"chai|tea|coffee|canteen|zomato|swiggy|lunch|dinner|breakfast|food|maggi|maggie|snack|pizza|burger|"
            r"biryani|samosa|juice|mess|meal|dominos|cafe",
    "Travel": r"uber|ola|auto|cab|bus|metro|train|travel|petrol|bike|rickshaw|fuel|ticket|flight|rapido",
    "Books": r"book|books|notes|stationary|stationery|xerox|print|copy|pen|exam|notebook",
    "Entertainment": r"movie|cinema|netflix|spotify|game|party|club|event|recharge|concert|prime|hotstar",
}
DAYS = {"today": 0, "yesterday": 1, "day before yesterday": 2}
FILLER = re.compile(r"\b(i|me|my|we|just|today|yesterday|day before yesterday|spent|spend|paid|pay|bought|buy|"
                    r"purchased|ordered|had|gave|give|got|added|add|log|logged|took|booked|recharged|on|for|at|in|to|"
                    r"the|an|a|of|rupees|rupee|rs|inr|please|category|under|from|with|using|upi|cash|worth)\b")


def words_to_number(tokens):
    """['two', 'hundred', 'fifty'] -> 250. Returns None if the tokens are not a number."""
    total = current = 0
    seen = False
    for t in tokens:
        if t in ("and", "a"):
            if t == "a":
                current = current or 1
            continue
        if t in UNITS:
            current += UNITS[t]
        elif t in TENS:
            current += TENS[t]
        elif t in SCALES:
            current = (current or 1) * SCALES[t]
            if SCALES[t] >= 1000:
                total += current
                current = 0
        else:
            return None
        seen = True
    return total + current if seen else None


def find_amount(text):
    """Return (Decimal amount, matched text) or (None, None)."""
    lowered = text.lower().replace(",", "")
    # 5k, 1.5k, 2 lakh
    m = re.search(r"(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(k|thousand|lakhs?|l)\b", lowered)
    if m:
        mult = 1000 if m.group(2) in ("k", "thousand") else 100000
        return _dec(float(m.group(1)) * mult), m.group(0)
    m = re.search(r"(?:₹|rs\.?|inr)\s*(\d+(?:\.\d{1,2})?)|(\d+(?:\.\d{1,2})?)\s*(?:₹|rs\b\.?|rupees?|inr\b)", lowered)
    if not m:
        m = re.search(r"(?<![\w.])(\d+(?:\.\d{1,2})?)(?![\w.])", lowered)
    if m:
        raw = next(x for x in m.groups() if x)
        return _dec(raw), m.group(0)
    # spelled out: "two hundred fifty"
    tokens = re.findall(r"[a-z]+", lowered)
    best = None
    i = 0
    while i < len(tokens):
        if tokens[i] in NUMBER_WORDS and tokens[i] not in ("and", "a"):
            j = i
            while j < len(tokens) and tokens[j] in NUMBER_WORDS:
                j += 1
            value = words_to_number(tokens[i:j])
            if value:
                best = (_dec(value), " ".join(tokens[i:j]))
                break
            i = j
        else:
            i += 1
    return best or (None, None)


def _dec(value):
    try:
        return Decimal(str(value)).quantize(Decimal("0.01"))
    except InvalidOperation:
        return None


def find_date(text, today):
    lowered = text.lower()
    for phrase in sorted(DAYS, key=len, reverse=True):
        if re.search(rf"\b{phrase}\b", lowered):
            return today - timedelta(days=DAYS[phrase])
    m = re.search(r"\b(\d{1,2}) days? ago\b", lowered)
    if m:
        return today - timedelta(days=int(m.group(1)))
    return today


def find_category(text, category_names):
    """Prefer a category the user names outright, then keywords, then 'Other' if they have it."""
    lowered = text.lower()
    by_lower = {n.lower(): n for n in category_names}
    for lname, name in sorted(by_lower.items(), key=lambda kv: -len(kv[0])):
        if re.search(rf"\b{re.escape(lname)}\b", lowered):
            return name
    for name, pattern in CATEGORY_KEYWORDS.items():
        if name.lower() in by_lower and re.search(rf"\b(?:{pattern})(?:s|es)?\b", lowered):
            return by_lower[name.lower()]
    return by_lower.get(validation.config.FALLBACK_CATEGORY.lower())


def looks_like_log_request(text):
    lowered = text.lower().strip()
    if QUESTION.search(lowered):
        return False
    amount, _ = find_amount(lowered)
    return amount is not None and bool(LOG_VERBS.search(lowered))


def make_title(text, amount_text, category):
    cleaned = text.lower().replace(amount_text or "", " ", 1)
    cleaned = re.sub(r"[₹.,!]", " ", cleaned)
    cleaned = re.sub(r"\b\d+ days? ago\b", " ", cleaned)
    for tok in set(NUMBER_WORDS) - {"a"}:
        cleaned = re.sub(rf"\b{tok}\b", " ", cleaned)
    cleaned = FILLER.sub(" ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if category and cleaned == category.lower():
        cleaned = ""
    title = (cleaned or "Expense")[:100]
    return title[:1].upper() + title[1:]


def parse_expense(text, category_names, today=None):
    """Return a draft dict {title, amount, category, date} or None if this is not a log request."""
    today = today or date.today()
    if not looks_like_log_request(text):
        return None
    amount, amount_text = find_amount(text)
    if amount is None or amount <= 0 or amount > validation.MAX_AMOUNT:
        return None
    category = find_category(text, category_names)
    return {
        "title": make_title(text, amount_text, category),
        "amount": float(amount),
        "category": category,
        "date": find_date(text, today).isoformat(),
    }
