import { getAuth } from 'firebase-admin/auth';
import { db } from './firebaseAdmin.js';
import { EmailKind, renderEmail } from './emailText.js';
import type { CreditResult } from './payments.js';

// Sends the emails players get when something is decided about them. Off
// until both RESEND_API_KEY and EMAIL_FROM are set (EMAIL_FROM is something
// like "Putt for Poverty <hello@puttforpoverty.co.uk>", on a domain verified
// with Resend). Sending never fails the action it follows: an email that
// can't go out is logged, and the player still sees the news on the site.

const RESEND_BATCH = 100;

export function emailsOn(env: Record<string, string | undefined> = process.env): boolean {
  return !!env.RESEND_API_KEY?.trim() && !!env.EMAIL_FROM?.trim();
}

function siteUrl(): string {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return process.env.APP_URL || (vercel ? `https://${vercel}` : 'http://localhost:3000');
}

async function post(path: string, body: unknown, idempotencyKey: string) {
  const res = await fetch(`https://api.resend.com${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY!.trim()}`,
      'Content-Type': 'application/json',
      // The same key within a day is sent once, whatever retries happen.
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Resend answered ${res.status}`);
}

export async function sendEmails(uids: string[], message: EmailKind, idempotencyKey: string): Promise<void> {
  if (!emailsOn() || uids.length === 0) return;
  try {
    for (let i = 0; i < uids.length; i += RESEND_BATCH) {
      const batch = uids.slice(i, i + RESEND_BATCH);
      const [{ users }, snaps] = await Promise.all([
        getAuth().getUsers(batch.map((uid) => ({ uid }))),
        db.getAll(...batch.map((uid) => db.doc(`users/${uid}`))),
      ]);
      const names = new Map(snaps.map((s) => [s.id, String(s.get('name') || 'there')]));
      const emails = users.filter((u) => u.email).map((u) => ({
        from: process.env.EMAIL_FROM!.trim(),
        to: [u.email!],
        ...renderEmail(message, names.get(u.uid) ?? 'there', siteUrl()),
      }));
      if (emails.length) await post('/emails/batch', emails, `${idempotencyKey}-${i}`);
    }
  } catch (err) {
    console.error(`Email "${message.kind}" was not sent`, err instanceof Error ? err.message : err);
  }
}

export function emailPayment(sessionId: string, r: CreditResult) {
  return sendEmails([r.userId], { kind: 'payment', rounds: r.rounds, amountPence: r.amountPence, live: r.live }, `payment-${sessionId}`);
}
