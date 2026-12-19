import logging

from flask import Flask, jsonify
from werkzeug.exceptions import HTTPException

from . import config, db
from .errors import ApiError
from .routes import auth, budgets, categories, coach, expenses, profile, reports, savings

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")


def create_app():
    app = Flask(__name__, static_folder=None)
    app.config["MAX_CONTENT_LENGTH"] = 64 * 1024
    app.json.sort_keys = False

    for module in (auth, profile, categories, expenses, budgets, savings, coach, reports):
        app.register_blueprint(module.bp)

    @app.get("/api/health")
    def health():
        try:
            with db.transaction() as cur:
                cur.execute("SELECT 1")
            database = "ok"
        except Exception:
            config.log.exception("health check: database unavailable")
            database = "unavailable"
        status = 200 if database == "ok" else 503
        return jsonify({"status": "ok" if status == 200 else "degraded", "database": database}), status

    @app.errorhandler(ApiError)
    def handle_api_error(err):
        return jsonify(err.to_dict()), err.status

    @app.errorhandler(HTTPException)
    def handle_http_error(err):
        messages = {404: "Endpoint not found", 405: "Method not allowed",
                    413: "Request is too large"}
        return jsonify({"error": messages.get(err.code, err.description)}), err.code

    @app.errorhandler(Exception)
    def handle_unexpected(err):
        config.log.exception("unhandled error")
        return jsonify({"error": "Something went wrong on our side. Please try again."}), 500

    @app.after_request
    def security_headers(response):
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response

    return app
