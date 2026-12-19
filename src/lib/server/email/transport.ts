import { reportError } from "../monitoring";

/**
 * Outbound email through Resend's HTTP API — one HTTPS call, no SMTP
 * credentials, no SDK. Swapping to Postmark or SES means changing `deliver()`
 * only; everything else talks to `sendEmail()`.
 *
 * Without RESEND_API_KEY, development prints the message (including its link)
 * to the server console so the flows can be exercised locally. Production
 * never prints a message: a reset link in a log file is a credential.
 */

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Makes a retried send (e.g. a replayed webhook) deliver once. */
  idempotencyKey?: string;
}

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export function emailFrom(): string {
  return process.env.EMAIL_FROM?.trim() || "Router <onboarding@resend.dev>";
}

/**
 * New accounts must prove their address before they can spend the free
 * allowance — the main brake on someone farming free usage with throwaway
 * signups. It is only enforced when email can actually be sent, otherwise
 * nobody could ever verify.
 */
export function verificationRequired(): boolean {
  return emailConfigured() && process.env.REQUIRE_EMAIL_VERIFICATION !== "false";
}

/** Strict enough to keep header-breaking characters out of the To field. */
function safeRecipient(address: string): string {
  const trimmed = address.trim();
  if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(trimmed) || trimmed.length > 254) {
    throw new Error("Refusing to send to a malformed address.");
  }
  return trimmed;
}

async function deliver(message: OutgoingEmail): Promise<void> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${process.env.RESEND_API_KEY?.trim()}`,
    "Content-Type": "application/json",
  };
  if (message.idempotencyKey) headers["Idempotency-Key"] = message.idempotencyKey.slice(0, 256);

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers,
    body: JSON.stringify({
      from: emailFrom(),
      to: [safeRecipient(message.to)],
      subject: message.subject.replace(/[\r\n]+/g, " ").slice(0, 200),
      text: message.text,
      html: message.html,
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    // The body names the problem (bad domain, bad key) without echoing the key.
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`Email provider returned HTTP ${response.status}: ${detail}`);
  }
}

/**
 * Sends one message. Returns false instead of throwing, because no caller
 * should fail the user's action (sign-up, a webhook) on a mail outage — the
 * user can always ask for the email again.
 */
export async function sendEmail(message: OutgoingEmail): Promise<boolean> {
  if (!emailConfigured()) {
    if (process.env.NODE_ENV !== "production") {
      console.info(
        `\n[email:dev] To: ${message.to}\n[email:dev] Subject: ${message.subject}\n${message.text}\n`,
      );
      return true;
    }
    return false;
  }

  try {
    await deliver(message);
    return true;
  } catch (error) {
    reportError(error, { where: "email", tags: { subject: message.subject } });
    return false;
  }
}
