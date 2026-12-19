"""Vercel entrypoint. Every /api/* request is rewritten here (see vercel.json)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _lib.app import create_app  # noqa: E402

app = create_app()
