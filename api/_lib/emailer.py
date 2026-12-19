import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from html import escape

from . import config


def is_configured():
    return bool(config.SMTP_EMAIL and config.SMTP_PASSWORD)


def send_reset_code(to_email, name, code):
    msg = MIMEMultipart("alternative")
    msg["Subject"] = f"UniPocket password reset code: {code}"
    msg["From"] = f"UniPocket <{config.SMTP_EMAIL}>"
    msg["To"] = to_email

    plain = (f"Hi {name},\n\nYour UniPocket password reset code is {code}.\n"
             f"It expires in {config.RESET_CODE_TTL_MINUTES} minutes.\n\n"
             "If you did not request this, you can ignore this email.")
    html = f"""
    <div style="max-width:480px;margin:0 auto;font-family:Arial,sans-serif;color:#111">
      <h2 style="margin:0 0 12px">UniPocket password reset</h2>
      <p>Hi {escape(name)},</p>
      <p>Enter this code in the app to reset your password:</p>
      <p style="font-size:32px;font-weight:bold;letter-spacing:8px;font-family:monospace">{code}</p>
      <p>The code expires in {config.RESET_CODE_TTL_MINUTES} minutes.</p>
      <p style="color:#666;font-size:12px">If you did not request this, you can ignore this email.</p>
    </div>"""
    msg.attach(MIMEText(plain, "plain"))
    msg.attach(MIMEText(html, "html"))

    with smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=10) as server:
        server.starttls()
        server.login(config.SMTP_EMAIL, config.SMTP_PASSWORD.replace(" ", ""))
        server.sendmail(config.SMTP_EMAIL, [to_email], msg.as_string())
