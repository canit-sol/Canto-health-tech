"""
CANTO Health Tech — Email Service (SMTP / Zoho ZeptoMail + Sandbox Mode + email_log)
Provides `send_email(to, template, context)` behind an `EmailProvider` interface.
- Uses SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM.
- Sandbox mode: logs to `email_log` with status='sandbox' when SMTP is unset.
- Retries transient SMTP failures with bounded exponential backoff.
- Never logs secrets, tokens, or password setup/reset links in plaintext.
"""

import html
import os
import secrets
import smtplib
import time
from abc import ABC, abstractmethod
from datetime import datetime, timezone
from email.message import EmailMessage
from typing import Any, Dict, Optional, Tuple

from catalyst_store import catalyst_store
from config import IS_TEST_MODE


def _smtp_config() -> Dict[str, str]:
    return {
        "host": os.environ.get("SMTP_HOST", "").strip(),
        "port": os.environ.get("SMTP_PORT", "587").strip() or "587",
        "user": os.environ.get("SMTP_USER", "").strip(),
        "password": os.environ.get("SMTP_PASSWORD", "").strip(),
        "from_addr": (
            os.environ.get("SMTP_FROM", "").strip()
            or os.environ.get("CANTO_ZOHO_MAIL_FROM", "").strip()
            or "noreply@cantohealth.in"
        ),
    }


def _branded_html(title: str, body_html: str, frontend_url: str = "") -> str:
    safe_title = html.escape(title)
    base_url = (frontend_url or os.environ.get("CANTO_FRONTEND_URL", "")).strip().rstrip("/")
    logo_html = (
        f'<img src="{html.escape(base_url)}/canto-logo.png" alt="CANTO Health Tech" height="32" style="height:32px;width:auto;display:block;border:0;" />'
        if base_url
        else '<span style="color:#FFFFFF;font-size:20px;font-weight:700;letter-spacing:-0.01em;">CANTO Health Tech</span>'
    )
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{safe_title}</title>
</head>
<body style="margin:0;padding:0;background-color:#F7F9FC;font-family:'DM Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0B1220;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F7F9FC;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#FFFFFF;border:1px solid #E3E8EF;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background-color:#021245;padding:24px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    {logo_html}
                  </td>
                  <td align="right" style="color:#CBD3DF;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.06em;">
                    CANTO Health Tech
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;font-size:15px;line-height:1.6;color:#334155;">
              <h1 style="margin:0 0 16px 0;font-size:22px;font-weight:600;color:#0B1220;line-height:1.3;">{safe_title}</h1>
              {body_html}
            </td>
          </tr>
          <tr>
            <td style="background-color:#F7F9FC;border-top:1px solid #E3E8EF;padding:18px 28px;font-size:12px;color:#556274;line-height:1.5;">
              Sent by CANTO Health Tech. If you did not expect this email, you can safely ignore it.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def _render_template(template: str, context: Dict[str, Any]) -> Tuple[str, str, str]:
    """Returns (subject, text_body, html_body) for supported email templates."""
    raw_name = str(context.get("name") or context.get("recipient_name") or "there").strip() or "there"
    raw_hospital = str(context.get("hospital_name") or "CANTO Health").strip() or "CANTO Health"
    raw_username = str(context.get("username") or context.get("email") or "").strip()
    raw_role = str(context.get("role") or context.get("role_label") or "Account").strip() or "Account"
    frontend_base = os.environ.get("CANTO_FRONTEND_URL", "").strip().rstrip("/")
    login_url = str(context.get("login_url") or (f"{frontend_base}/login" if frontend_base else "/login"))
    dashboard_url = str(context.get("dashboard_url") or login_url)
    action_url = str(context.get("action_url") or context.get("set_password_url") or "")
    raw_support_email = (
        str(context.get("support_email") or "").strip()
        or os.environ.get("SUPPORT_EMAIL", "").strip()
        or "support@cantohealth.in"
    )

    name = html.escape(raw_name)
    hospital_name = html.escape(raw_hospital)
    username = html.escape(raw_username)
    role_label = html.escape(raw_role)
    support_email = html.escape(raw_support_email)

    if template == "account_invite":
        subject = f"Welcome to CANTO Health Tech, {raw_name}"
        text = (
            f"Hello {raw_name},\n\n"
            f"Your {raw_role} account for {raw_hospital} on CANTO is ready.\n\n"
            f"Dashboard URL: {dashboard_url}\n"
            f"Username (Email): {raw_username}\n\n"
            f"Set your password using this single-use link (expires in 48 hours):\n"
            f"{action_url}\n\n"
            "For your security, passwords are never sent by email.\n"
            f"Need help? Contact us at {raw_support_email}.\n"
        )
        body_html = f"""
          <p style="margin:0 0 14px 0;">Hello {name},</p>
          <p style="margin:0 0 16px 0;">Your <strong>{role_label}</strong> account for <strong>{hospital_name}</strong> on CANTO is ready.</p>
          <div style="background-color:#F7F9FC;border:1px solid #E3E8EF;border-radius:12px;padding:14px 16px;margin:0 0 20px 0;">
            <div style="font-size:13px;color:#556274;">Dashboard URL</div>
            <div style="font-size:14px;color:#021245;word-break:break-all;margin-bottom:10px;">
              <a href="{html.escape(dashboard_url)}" style="color:#021245;text-decoration:underline;">{html.escape(dashboard_url)}</a>
            </div>
            <div style="font-size:13px;color:#556274;">Username (Email)</div>
            <div style="font-size:15px;font-weight:600;color:#0B1220;">{username}</div>
          </div>
          <p style="margin:0 0 18px 0;">Click the button below to set your password. This single-use link expires in 48 hours.</p>
          <p style="margin:0 0 20px 0;">
            <a href="{html.escape(action_url)}" style="display:inline-block;background-color:#021245;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;">
              Set your password
            </a>
          </p>
          <p style="margin:0 0 10px 0;font-size:13px;color:#556274;">For your security, passwords are never sent by email.</p>
          <p style="margin:0;font-size:13px;color:#556274;">Need help? Contact us at <a href="mailto:{support_email}" style="color:#021245;text-decoration:underline;">{support_email}</a>.</p>
        """
        return subject, text, _branded_html(f"Welcome to CANTO Health Tech, {raw_name}", body_html, frontend_base)

    if template == "password_reset":
        subject = "Reset your CANTO Health password"
        text = (
            f"Hello {context.get('name') or 'there'},\n\n"
            "We received a request to reset your password.\n"
            "Use this single-use link to choose a new password:\n"
            f"{action_url}\n"
        )
        body_html = f"""
          <p style="margin:0 0 14px 0;">Hello {name},</p>
          <p style="margin:0 0 18px 0;">We received a request to reset the password for your CANTO Health account.</p>
          <p style="margin:0 0 20px 0;">
            <a href="{html.escape(action_url)}" style="display:inline-block;background-color:#021245;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;">
              Reset Password
            </a>
          </p>
          <p style="margin:0;font-size:13px;color:#556274;">If you did not request this, you can safely ignore this email.</p>
        """
        return subject, text, _branded_html("Password Reset Request", body_html)

    if template == "admin_account_created":
        subject = f"Hospital Admin account created for {context.get('hospital_name') or 'CANTO Health'}"
        text = (
            f"Hello {context.get('name') or 'there'},\n\n"
            f"A Hospital Administrator account has been created for {context.get('hospital_name') or 'your hospital'}.\n"
            f"Username: {context.get('username') or context.get('email') or ''}\n"
            f"Login URL: {login_url}\n"
        )
        body_html = f"""
          <p style="margin:0 0 14px 0;">Hello {name},</p>
          <p style="margin:0 0 14px 0;">A Hospital Administrator account has been provisioned for <strong>{hospital_name}</strong>.</p>
          <p style="margin:0;font-size:14px;color:#334155;">Username: <strong>{username}</strong><br/>Portal: {html.escape(login_url)}</p>
        """
        return subject, text, _branded_html("Hospital Admin Account Created", body_html)

    if template == "license_updated":
        plan_name = html.escape(str(context.get("plan_name") or "Standard"))
        lic_status = html.escape(str(context.get("status") or "active"))
        max_doctors = html.escape(str(context.get("max_doctors") or "0"))
        valid_until = html.escape(str(context.get("valid_until") or "N/A"))
        warning_msg = str(context.get("warning_message") or "").strip()
        subject = (
            str(context.get("subject_override") or "")
            or f"License update for {context.get('hospital_name') or 'your hospital'}"
        )
        text = (
            f"Hello,\n\n"
            f"License details for {context.get('hospital_name') or 'your hospital'}:\n"
            f"{warning_msg + chr(10) if warning_msg else ''}"
            f"Plan: {context.get('plan_name') or 'Standard'}\n"
            f"Status: {context.get('status') or 'active'}\n"
            f"Doctor Seats: {context.get('max_doctors') or 0}\n"
            f"Valid Until: {context.get('valid_until') or 'N/A'}\n"
        )
        warn_block = (
            f'<div style="background-color:#FEF3C7;border:1px solid #F59E0B;border-radius:10px;padding:12px 14px;margin:0 0 16px 0;color:#92400E;font-size:14px;font-weight:600;">{html.escape(warning_msg)}</div>'
            if warning_msg
            else ""
        )
        body_html = f"""
          <p style="margin:0 0 14px 0;">Hello,</p>
          {warn_block}
          <p style="margin:0 0 14px 0;">License summary for <strong>{hospital_name}</strong>:</p>
          <div style="background-color:#F7F9FC;border:1px solid #E3E8EF;border-radius:12px;padding:14px 16px;">
            <div style="font-size:14px;margin-bottom:6px;"><strong>Plan:</strong> {plan_name}</div>
            <div style="font-size:14px;margin-bottom:6px;"><strong>Status:</strong> {lic_status}</div>
            <div style="font-size:14px;margin-bottom:6px;"><strong>Doctor Seats:</strong> {max_doctors}</div>
            <div style="font-size:14px;"><strong>Valid Until:</strong> {valid_until}</div>
          </div>
        """
        return subject, text, _branded_html("Hospital License Update", body_html)

    raise ValueError(f"Unsupported email template: {template}")


class EmailProvider(ABC):
    @abstractmethod
    def deliver(self, to: str, subject: str, text_body: str, html_body: str) -> None:
        """Deliver an email message or raise an exception on failure."""


class SMTPEmailProvider(EmailProvider):
    def __init__(self, host: str, port: int, user: str, password: str, from_addr: str):
        self.host = host
        self.port = port
        self.user = user
        self.password = password
        self.from_addr = from_addr

    def deliver(self, to: str, subject: str, text_body: str, html_body: str) -> None:
        msg = EmailMessage()
        msg["Subject"] = subject
        msg["From"] = self.from_addr
        msg["To"] = to
        msg.set_content(text_body)
        msg.add_alternative(html_body, subtype="html")

        if self.port == 465:
            with smtplib.SMTP_SSL(self.host, self.port, timeout=15) as server:
                if self.user and self.password:
                    server.login(self.user, self.password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(self.host, self.port, timeout=15) as server:
                server.ehlo()
                server.starttls()
                server.ehlo()
                if self.user and self.password:
                    server.login(self.user, self.password)
                server.send_message(msg)


def _sanitize_error(err: Exception) -> str:
    msg = str(err)
    # Never record secret tokens or passwords in logs
    if "token=" in msg:
        msg = msg.split("token=")[0] + "token=[REDACTED]"
    return msg[:500]


def _write_email_log(recipient: str, template: str, status: str, error: Optional[str], attempts: int) -> None:
    try:
        catalyst_store.insert(
            "email_log",
            {
                "id": f"eml-{secrets.token_hex(6)}",
                "recipient": recipient[:200],
                "template": template[:64],
                "status": status[:20],
                "error": error,
                "attempts": attempts,
                "sent_at": datetime.now(timezone.utc).isoformat(),
            },
        )
    except Exception:
        pass


def send_email(
    to: str,
    template: str,
    context: Optional[Dict[str, Any]] = None,
    provider: Optional[EmailProvider] = None,
    max_attempts: int = 3,
) -> Dict[str, Any]:
    """
    Sends an email using the configured EmailProvider (SMTP by default),
    falling back to sandbox logging when SMTP is unconfigured.
    Logs every attempt outcome in `email_log`.
    """
    recipient = (to or "").strip()
    if not recipient:
        raise ValueError("Recipient email is required.")

    ctx = dict(context or {})
    subject, text_body, html_body = _render_template(template, ctx)

    if provider is None:
        cfg = _smtp_config()
        if not cfg["host"] or not cfg["user"] or not cfg["password"]:
            _write_email_log(recipient, template, "sandbox", None, 1)
            return {"status": "sandbox", "recipient": recipient, "template": template}
        provider = SMTPEmailProvider(
            host=cfg["host"],
            port=int(cfg["port"]),
            user=cfg["user"],
            password=cfg["password"],
            from_addr=cfg["from_addr"],
        )

    last_err: Optional[str] = None
    attempts = max(1, max_attempts)
    for attempt in range(1, attempts + 1):
        try:
            provider.deliver(recipient, subject, text_body, html_body)
            _write_email_log(recipient, template, "sent", None, attempt)
            return {"status": "sent", "recipient": recipient, "template": template, "attempts": attempt}
        except Exception as exc:
            last_err = _sanitize_error(exc)
            if attempt < attempts and not IS_TEST_MODE:
                time.sleep(0.5 * (2 ** (attempt - 1)))

    _write_email_log(recipient, template, "failed", last_err, attempts)
    return {"status": "failed", "recipient": recipient, "template": template, "error": last_err, "attempts": attempts}
