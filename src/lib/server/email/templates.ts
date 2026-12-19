import { appUrl } from "../billing/stripe";

/**
 * Transactional email bodies. Every value that came from a user (their name)
 * is escaped before it touches HTML, and every link is built from APP_URL —
 * never from the request's Host header, which an attacker can set to make a
 * reset link point at their own server.
 */

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface Rendered {
  subject: string;
  text: string;
  html: string;
}

function layout(heading: string, paragraphs: string[], action?: { label: string; url: string }): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px">${p}</p>`).join("");
  const button = action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;background:#6366f1;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">${escapeHtml(action.label)}</a></p>
       <p style="margin:0 0 16px;font-size:13px;color:#6b7280">Or paste this link into your browser:<br><span style="word-break:break-all">${escapeHtml(action.url)}</span></p>`
    : "";
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#111827">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px">
<h1 style="margin:0 0 20px;font-size:20px">${escapeHtml(heading)}</h1>${body}${button}
<p style="margin:24px 0 0;font-size:12px;color:#9ca3af">Router · You are receiving this because of activity on your account.</p>
</div></body></html>`;
}

function greeting(name?: string | null): string {
  return name ? `Hi ${name.trim().slice(0, 80)},` : "Hi,";
}

/**
 * Tokens travel in the URL *fragment* (after #). Browsers never send the
 * fragment to a server, so it stays out of access logs, proxies and analytics;
 * the page reads it with JavaScript and posts it back.
 */
export function tokenLink(path: string, token: string): string {
  return `${appUrl(path)}#token=${encodeURIComponent(token)}`;
}

export function verificationEmail(name: string | null | undefined, token: string): Rendered {
  const url = tokenLink("/verify-email", token);
  const hello = greeting(name);
  return {
    subject: "Confirm your email for Router",
    text: `${hello}\n\nConfirm your email address to start using Router:\n${url}\n\nThe link works once and expires in 48 hours. If you did not create an account, ignore this email.`,
    html: layout(
      "Confirm your email",
      [
        escapeHtml(hello),
        "Confirm your email address to start using Router.",
        "The link works once and expires in 48 hours. If you did not create an account, you can ignore this email.",
      ],
      { label: "Confirm email", url },
    ),
  };
}

export function passwordResetEmail(name: string | null | undefined, token: string): Rendered {
  const url = tokenLink("/reset-password", token);
  const hello = greeting(name);
  return {
    subject: "Reset your Router password",
    text: `${hello}\n\nSomeone asked to reset the password for this account. If it was you, choose a new one here:\n${url}\n\nThe link works once and expires in 30 minutes. If it was not you, ignore this email — your password has not changed.`,
    html: layout(
      "Reset your password",
      [
        escapeHtml(hello),
        "Someone asked to reset the password for this account. If it was you, choose a new one below.",
        "The link works once and expires in 30 minutes. If it was not you, ignore this email — your password has not changed.",
      ],
      { label: "Choose a new password", url },
    ),
  };
}

export function passwordChangedEmail(name: string | null | undefined): Rendered {
  const url = appUrl("/forgot-password");
  const hello = greeting(name);
  return {
    subject: "Your Router password was changed",
    text: `${hello}\n\nThe password for your Router account was just changed and every device was signed out.\n\nIf this was not you, reset your password now: ${url}`,
    html: layout(
      "Your password was changed",
      [
        escapeHtml(hello),
        "The password for your Router account was just changed, and every device was signed out.",
        "If this was not you, reset your password straight away.",
      ],
      { label: "Reset password", url },
    ),
  };
}

export function paymentFailedEmail(
  name: string | null | undefined,
  planName: string,
  graceDays: number,
): Rendered {
  const url = appUrl("/account");
  const hello = greeting(name);
  const grace =
    graceDays > 0
      ? `Your ${planName} plan stays active for ${graceDays} more day${graceDays === 1 ? "" : "s"} while we retry.`
      : `Your account has moved to the Free plan until the payment goes through.`;
  return {
    subject: "Your Router payment did not go through",
    text: `${hello}\n\nWe could not take the payment for your ${planName} plan. ${grace}\n\nUpdate your card from your account page: ${url}`,
    html: layout(
      "Your payment did not go through",
      [
        escapeHtml(hello),
        `We could not take the payment for your ${escapeHtml(planName)} plan. ${escapeHtml(grace)}`,
        "Update your payment method to keep your plan.",
      ],
      { label: "Update payment method", url },
    ),
  };
}

export function subscriptionEndedEmail(name: string | null | undefined, planName: string): Rendered {
  const url = appUrl("/pricing");
  const hello = greeting(name);
  return {
    subject: "Your Router subscription has ended",
    text: `${hello}\n\nYour ${planName} subscription has ended and your account is now on the Free plan. Your chats and any top-up balance are still there.\n\nResubscribe any time: ${url}`,
    html: layout(
      "Your subscription has ended",
      [
        escapeHtml(hello),
        `Your ${escapeHtml(planName)} subscription has ended and your account is now on the Free plan. Your chats and any top-up balance are still there.`,
      ],
      { label: "See plans", url },
    ),
  };
}
